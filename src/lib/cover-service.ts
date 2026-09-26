import sharp from 'sharp';
import { prisma } from './prisma';
import { ApiError, activeBook, transaction, type Database } from './api';
import { createAiProvider } from './ai/openai-oauth';
import { Prisma } from '@prisma/client';
import { buildCoverPromptContext, buildDeterministicCoverPrompt, type CoverPromptInput, type CoverReferenceImage } from './cover-prompt';
import { coverStoragePath, readStorageObject, removeStorageObject } from './storage';
import { candidateImageUrl } from './candidate-image';
import { slugify } from './config';

export const MAX_COVER_STYLE_REFERENCES = 6;

export function isReadyCoverSource(candidate: { status: string; normalizedPath: string | null; subjectBookId: string }, bookId: string) {
  return candidate.subjectBookId === bookId && candidate.status === 'succeeded' && Boolean(candidate.normalizedPath);
}

export function normalizeCoverSourceCandidateIds(requestedIds: unknown, readyIdsInBookOrder: string[]) {
  if (!Array.isArray(requestedIds) || requestedIds.some((id) => typeof id !== 'string')) {
    throw new Error('Cover sources must be an array of candidate ids.');
  }
  const ready = new Set(readyIdsInBookOrder);
  const ordered: string[] = [];
  for (const id of requestedIds) {
    if (ordered.includes(id)) continue;
    if (!ready.has(id)) throw new Error(`Candidate ${id} is not a ready image in this book.`);
    ordered.push(id);
  }
  return ordered;
}

type CoverImageRecord = { id: string; status: string; outputPath: string | null; updatedAt?: Date | string | null };

export function coverImageUrl(cover: CoverImageRecord) {
  if (!cover.outputPath || cover.status !== 'succeeded') return null;
  const updatedAt = cover.updatedAt instanceof Date
    ? cover.updatedAt.getTime()
    : cover.updatedAt
      ? Date.parse(cover.updatedAt)
      : Number.NaN;
  const version = Number.isFinite(updatedAt) ? String(updatedAt) : cover.status;
  return `/api/cover-candidates/${cover.id}/image?v=${encodeURIComponent(version)}`;
}

export function coverDownloadFilename(input: { bookTitle: string; coverId: string; selected: boolean }) {
  const base = `${slugify(input.bookTitle)}-cover`;
  return input.selected ? `${base}.png` : `${base}-${input.coverId.slice(0, 8)}.png`;
}

export function bookPreviewImageUrl(input: {
  selectedCover: CoverImageRecord | null;
  interiorPreview: { id: string; status: string; normalizedPath: string | null; vectorizationInputPath: string | null; updatedAt?: Date | string | null } | null;
}) {
  const coverUrl = input.selectedCover ? coverImageUrl(input.selectedCover) : null;
  if (coverUrl) return coverUrl;
  return input.interiorPreview ? candidateImageUrl(input.interiorPreview) : null;
}

export function mapCoverSources(
  input: Array<{ id: string; subjectId: string; subjectName: string; imageUrl: string | null }>,
  orderedIds: string[],
) {
  const byId = new Map(input.map((row) => [row.id, row]));
  return orderedIds.flatMap((id) => {
    const row = byId.get(id);
    if (!row || !row.imageUrl) return [];
    return [{ candidateId: row.id, subjectId: row.subjectId, subjectName: row.subjectName, imageUrl: row.imageUrl }];
  });
}

const brandForStyleSelect = {
  id: true,
  name: true,
  description: true,
  references: {
    orderBy: { position: 'asc' as const },
    take: MAX_COVER_STYLE_REFERENCES,
    select: { id: true, brandId: true, originalName: true, storagePath: true, contentType: true, position: true },
  },
} as const;

function nonEmpty(value: string | null | undefined, label: string) {
  const result = value?.trim() || '';
  if (!result) throw new Error(`${label} is required.`);
  return result;
}

async function loadReferenceImage(reference: {
  originalName: string;
  storagePath: string;
}): Promise<CoverReferenceImage> {
  let source: Buffer;
  try {
    source = (await readStorageObject(reference.storagePath)).buffer;
  } catch {
    throw new Error(`Reference cover ${reference.originalName} could not be read from storage.`);
  }

  try {
    const normalized = await sharp(source, { failOn: 'error' })
      .rotate()
      .flatten({ background: '#ffffff' })
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 84, mozjpeg: true })
      .toBuffer();
    return {
      dataUrl: `data:image/jpeg;base64,${normalized.toString('base64')}`,
      label: reference.originalName,
    };
  } catch {
    throw new Error(`Reference cover ${reference.originalName} is not a readable image.`);
  }
}

export async function analyzeBrandCoverStyle(brandId: string) {
  const brand = await prisma.kdpBrand.findUnique({ where: { id: brandId }, select: brandForStyleSelect });
  if (!brand) throw new Error('Brand not found.');
  if (!brand.references.length) throw new Error('Add at least one reference cover before generating the cover style.');

  const references = await Promise.all(brand.references.map((reference) => loadReferenceImage(reference)));
  const stylePrompt = (await createAiProvider().analyzeCoverStyle({
    brandName: brand.name,
    brandDescription: brand.description,
    references,
  })).trim();
  if (!stylePrompt) throw new Error('Cover style analysis returned an empty style.');

  return stylePrompt;
}

export type GenerateBookCoverPromptInput = {
  coverSubject: string;
  coverBrief?: string | null;
};

export async function generateBookCoverPrompt(bookId: string, input: GenerateBookCoverPromptInput) {
  const coverSubject = nonEmpty(input.coverSubject, 'Cover subject');
  const book = await prisma.kdpBook.findUnique({
    where: { id: bookId },
    select: {
      id: true,
      title: true,
      brandOverride: true,
      brand: {
        select: {
          id: true,
          name: true,
          description: true,
          coverStylePrompt: true,
          coverWidth: true,
          coverHeight: true,
          coverUnit: true,
          safeMarginTop: true,
          safeMarginRight: true,
          safeMarginBottom: true,
          safeMarginLeft: true,
          safeMarginUnit: true,
        },
      },
    },
  });
  if (!book) throw new Error('Book not found.');
  if (!book.brand) throw new Error('Select a Brand before generating the cover prompt.');
  if (!book.brand.coverStylePrompt?.trim()) throw new Error('Generate the Brand cover style from its reference covers first.');

  const promptInput: CoverPromptInput = {
    brandName: book.brand.name,
    brandDescription: book.brand.description,
    bookOverride: book.brandOverride,
    coverStylePrompt: book.brand.coverStylePrompt,
    bookTitle: book.title,
    coverSubject,
    coverBrief: input.coverBrief,
    coverWidth: book.brand.coverWidth,
    coverHeight: book.brand.coverHeight,
    coverUnit: book.brand.coverUnit,
    safeMarginTop: book.brand.safeMarginTop,
    safeMarginRight: book.brand.safeMarginRight,
    safeMarginBottom: book.brand.safeMarginBottom,
    safeMarginLeft: book.brand.safeMarginLeft,
    safeMarginUnit: book.brand.safeMarginUnit,
  };

  let prompt: string;
  try {
    prompt = (await createAiProvider().prepareCoverPrompt(promptInput)).trim();
  } catch {
    prompt = buildDeterministicCoverPrompt(promptInput);
  }
  if (!prompt) throw new Error('Cover prompt preparation returned an empty prompt.');

  const coverBrief = input.coverBrief?.trim() || null;
  const coverPromptContext = buildCoverPromptContext({
    brandId: book.brand.id,
    title: book.title,
    coverSubject,
    coverBrief,
    coverStylePrompt: book.brand.coverStylePrompt,
    coverWidth: book.brand.coverWidth,
    coverHeight: book.brand.coverHeight,
    coverUnit: book.brand.coverUnit,
    safeMarginTop: book.brand.safeMarginTop,
    safeMarginRight: book.brand.safeMarginRight,
    safeMarginBottom: book.brand.safeMarginBottom,
    safeMarginLeft: book.brand.safeMarginLeft,
    safeMarginUnit: book.brand.safeMarginUnit,
    bookOverride: book.brandOverride,
    sourceCandidateIds: [],
    sourceSubjectNames: [coverSubject],
  });

  const saved = await prisma.kdpBook.update({
    where: { id: book.id },
    data: {
      coverSubject,
      coverBrief,
      coverPrompt: prompt,
      coverPromptGeneratedAt: new Date(),
      coverPromptContext: coverPromptContext as Prisma.InputJsonValue,
      lastActivityAt: new Date(),
    },
    select: { coverSubject: true, coverBrief: true, coverPrompt: true, coverPromptGeneratedAt: true },
  });

  return { ...saved, coverPromptStale: false, brandName: book.brand.name, stylePrompt: book.brand.coverStylePrompt };
}



export async function setCoverSources(bookId: string, candidateIds: unknown) {
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { id: true } });
  if (!book) throw new Error('Book not found.');
  const requested = Array.isArray(candidateIds) ? candidateIds : [];
  const ready = requested.length ? await prisma.kdpCandidate.findMany({
    where: {
      id: { in: requested.filter((id): id is string => typeof id === 'string') },
      status: 'succeeded',
      normalizedPath: { not: null },
      subject: { bookId },
    },
    select: { id: true, status: true, normalizedPath: true, subject: { select: { bookId: true } } },
  }) : [];
  const readyIds = ready.filter((candidate) => isReadyCoverSource({
    status: candidate.status,
    normalizedPath: candidate.normalizedPath,
    subjectBookId: candidate.subject.bookId,
  }, bookId)).map((candidate) => candidate.id);
  const coverSourceCandidateIds = normalizeCoverSourceCandidateIds(candidateIds, readyIds);
  await prisma.kdpBook.update({
    where: { id: bookId },
    data: { coverSourceCandidateIds, lastActivityAt: new Date() },
  });
  return { coverSourceCandidateIds };
}

export { queueApprovedCovers as queueCoverGeneration } from './cover-workflow';

export async function selectBookCover(bookId: string, coverCandidateId: string | null) {
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { id: true } });
  if (!book) throw new Error('Book not found.');
  if (coverCandidateId === null) {
    await prisma.kdpBook.update({ where: { id: bookId }, data: { selectedCoverId: null, lastActivityAt: new Date() } });
    return { selectedCoverId: null };
  }
  const cover = await prisma.kdpCoverCandidate.findUnique({
    where: { id: coverCandidateId },
    select: { id: true, bookId: true, status: true, outputPath: true },
  });
  if (!cover || cover.bookId !== bookId || cover.status !== 'succeeded' || !cover.outputPath) {
    throw new Error('Select a generated cover that is ready.');
  }
  await prisma.kdpBook.update({ where: { id: bookId }, data: { selectedCoverId: cover.id, lastActivityAt: new Date() } });
  return { selectedCoverId: cover.id };
}

export async function retryCoverCandidate(coverId: string, db: Database = prisma) {
  const cover = await db.kdpCoverCandidate.findUnique({ where: { id: coverId }, select: { id: true, bookId: true, status: true, promptUsed: true, model: true, inputSnapshot: true } });
  if (!cover) throw new Error('Cover not found.');
  await activeBook(db, cover.bookId, true);
  if (cover.status !== 'failed') throw new Error('Only a failed cover can be retried.');
  await db.kdpCoverCandidate.update({
    where: { id: coverId },
    data: {
      status: cover.inputSnapshot ? 'queued_v2' : 'queued',
      errorMessage: null,
      availableAt: new Date(),
      lockedAt: null,
      lockExpiresAt: null,
      workerId: null,
    },
  });
  return { id: coverId, status: cover.inputSnapshot ? 'queued_v2' : 'queued' };
}

export async function deleteCoverCandidate(coverId: string, db: Database = prisma) {
  return transaction(db, async (tx) => {
    const owner = await tx.kdpCoverCandidate.findUnique({ where: { id: coverId }, select: { bookId: true } });
    if (!owner) throw new ApiError(404, 'COVER_NOT_FOUND', 'Cover not found.');
    await activeBook(tx, owner.bookId, true);
    // Serialize deletion with a worker claim or retry before inspecting the status.
    await tx.$queryRaw`SELECT id FROM "kdp_image_studio"."KdpCoverCandidate" WHERE id = ${coverId} FOR UPDATE`;
    const cover = await tx.kdpCoverCandidate.findUnique({ where: { id: coverId }, select: { bookId: true, status: true, outputPath: true, artworkPath: true, renderedSvgPath: true } });
    if (!cover) throw new ApiError(404, 'COVER_NOT_FOUND', 'Cover not found.');
    if (!['queued', 'queued_v2', 'succeeded', 'failed', 'cancelled'].includes(cover.status)) {
      throw new ApiError(409, 'COVER_IN_PROGRESS', 'Wait for this cover to finish generating before deleting it.');
    }
    // Keep the record and selection available for retry if object storage is unavailable.
    try {
      if (cover.artworkPath) await removeStorageObject(cover.artworkPath);
      if (cover.renderedSvgPath) await removeStorageObject(cover.renderedSvgPath);
      await removeStorageObject(cover.outputPath || coverStoragePath(cover.bookId, coverId));
    } catch {
      throw new ApiError(502, 'COVER_DELETE_FAILED', 'The cover image could not be deleted. Please try again.');
    }
    // Foreign keys clear a selected cover and remove only this cover's attempts.
    await tx.kdpCoverCandidate.delete({ where: { id: coverId } });
    await tx.kdpBook.update({ where: { id: cover.bookId }, data: { lastActivityAt: new Date() } });
    return { id: coverId, deleted: true };
  });
}
