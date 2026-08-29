import sharp from 'sharp';
import { zipSync } from 'fflate';
import { prisma } from './prisma';
import { KDP_HEIGHT, KDP_WIDTH } from './config';
import { exportStoragePath, joinStorageKey, readStorageFile, removeStorageObject, safeDownloadName, writeStorageFile } from './storage';

type ManifestEntry = {
  position: number;
  subject: string;
  slug: string;
  candidateId: string;
  batchId: string;
  batchName: string;
  fileName: string;
  format: 'svg';
  exportMode: ExportMode;
  isFinal: boolean;
  prompt: string;
  width: number;
  height: number;
};

export type ExportMode = 'finals' | 'all';
export const EXPORT_DOWNLOAD_DIRECTORY = 'download';

type ExportCandidateRecord = {
  id: string;
  batchId: string;
  variantNumber: number;
  promptUsed: string;
  status: string;
  normalizedPath: string | null;
  width: number | null;
  height: number | null;
  batch: { name: string };
};

type ExportSubjectRecord = {
  id: string;
  position: number;
  rawSubject: string;
  slug: string;
  candidates: ExportCandidateRecord[];
  finalSelection: { candidateId: string; candidate: ExportCandidateRecord } | null;
};

export function normalizeExportMode(value: unknown): ExportMode {
  if (value === undefined || value === null || value === 'finals') return 'finals';
  if (value === 'all') return 'all';
  throw new Error('Export mode must be either finals or all.');
}

function isExportableCandidate(candidate: ExportCandidateRecord) {
  return candidate.status === 'succeeded' && Boolean(candidate.normalizedPath);
}

export function getExportableCandidates(subject: ExportSubjectRecord, exportMode: ExportMode) {
  const candidates = exportMode === 'all'
    ? subject.candidates
    : subject.finalSelection ? [subject.finalSelection.candidate] : [];
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    if (seen.has(candidate.id) || !isExportableCandidate(candidate)) return false;
    seen.add(candidate.id);
    return true;
  });
}

export function buildExportFileName(
  sequence: number,
  subject: Pick<ExportSubjectRecord, 'position' | 'rawSubject' | 'slug'>,
  candidate: Pick<ExportCandidateRecord, 'variantNumber'>,
  exportMode: ExportMode,
) {
  const subjectName = safeDownloadName(
    subject.slug.trim() || subject.rawSubject.trim() || `subject-${subject.position}`,
    `subject-${subject.position}`,
  );
  const variantSuffix = exportMode === 'all' ? `-v${String(candidate.variantNumber).padStart(2, '0')}` : '';
  return `${String(sequence).padStart(3, '0')}-${subjectName}${variantSuffix}.svg`;
}

export function buildExportArchivePath(fileName: string) {
  return `${EXPORT_DOWNLOAD_DIRECTORY}/${fileName}`;
}

export async function createBookExport(bookId: string, profile = 'clean_line_art', requestedExportMode: unknown = 'finals') {
  const exportMode = normalizeExportMode(requestedExportMode);
  const book = await prisma.kdpBook.findUnique({
    where: { id: bookId },
    include: {
      brand: { select: { id: true, name: true, artDirectorPrompt: true } },
      subjects: {
        orderBy: { position: 'asc' },
        include: {
          finalSelection: { include: { candidate: { include: { batch: true } } } },
          candidates: { orderBy: { createdAt: 'asc' }, include: { batch: true } },
        },
      },
      imports: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!book) throw new Error('Book not found.');
  if (book.status !== 'active') throw new Error('This book is not available for export.');

  const missing = book.subjects.filter((subject) => getExportableCandidates(subject, exportMode).length === 0);
  const entries: Array<{ path: string; bytes: Buffer; manifest: ManifestEntry; subjectId: string; candidateId: string }> = [];
  let sequence = 0;

  for (const subject of book.subjects) {
    for (const candidate of getExportableCandidates(subject, exportMode)) {
      if (!candidate.normalizedPath) continue;
      sequence += 1;
      const bytes = await readStorageFile(candidate.normalizedPath);
      const metadata = await sharp(bytes).metadata();
      const fileName = buildExportFileName(sequence, subject, candidate, exportMode);
      const path = buildExportArchivePath(fileName);
      entries.push({
        path,
        bytes,
        subjectId: subject.id,
        candidateId: candidate.id,
        manifest: {
          position: subject.position,
          subject: subject.rawSubject,
          slug: subject.slug,
          candidateId: candidate.id,
          batchId: candidate.batchId,
          batchName: candidate.batch.name,
          fileName,
          format: 'svg',
          exportMode,
          isFinal: subject.finalSelection?.candidateId === candidate.id,
          prompt: candidate.promptUsed,
          width: metadata.width || candidate.width || KDP_WIDTH,
          height: metadata.height || candidate.height || KDP_HEIGHT,
        },
      });
    }
  }
  if (!entries.length) {
    throw new Error(exportMode === 'all'
      ? 'Generate at least one succeeded image before exporting all candidates.'
      : 'Choose at least one final image before exporting.');
  }

  const latest = await prisma.kdpExport.findFirst({ where: { bookId }, orderBy: { version: 'desc' }, select: { version: true } });
  const version = (latest?.version || 0) + 1;
  const missingSubjects = missing.map((subject) => ({
    position: subject.position,
    subject: subject.rawSubject,
    reason: exportMode === 'all' ? 'No succeeded candidate with a converted SVG' : subject.finalSelection ? 'Final image is not ready as an SVG' : 'No final image selected',
  }));
  const prompts = book.subjects.map((subject) => ({
    position: subject.position,
    subject: subject.rawSubject,
    selectedCandidateId: subject.finalSelection?.candidateId || null,
    selectedPrompt: subject.finalSelection?.candidate.promptUsed || null,
    candidates: subject.candidates.map((candidate) => ({
      candidateId: candidate.id,
      batchId: candidate.batchId,
      batchName: candidate.batch.name,
      variantNumber: candidate.variantNumber,
      status: candidate.status,
      prompt: candidate.promptUsed,
    })),
  }));
  const sources = book.imports.map((input) => ({
    id: input.id,
    format: input.sourceFormat,
    createdAt: input.createdAt.toISOString(),
    sourceText: input.sourceText,
    detectedDirections: input.detectedDirections,
  }));
  const manifest = {
    version,
    bookId,
    bookTitle: book.title,
    brand: book.brand ? { id: book.brand.id, name: book.brand.name } : null,
    brandOverride: book.brandOverride,
    generatedAt: new Date().toISOString(),
    exportMode,
    profile,
    includedCount: entries.length,
    missingCount: missing.length,
    subjects: entries.map((entry) => entry.manifest),
    missingSubjects,
    prompts,
    sources,
    book: {
      id: book.id,
      title: book.title,
      audience: book.audience,
      brand: book.brand,
      brandOverride: book.brandOverride,
      exportMode,
      profile,
    },
  };

  const archiveEntries: Record<string, Uint8Array> = {};
  for (const entry of entries) archiveEntries[entry.path] = entry.bytes;
  const root = safeDownloadName(book.title, 'book');
  const archive = Buffer.from(zipSync(archiveEntries, { level: 6 }));
  const archivePath = joinStorageKey(exportStoragePath(bookId), `${root}-v${version}.zip`);
  try {
    await writeStorageFile(archivePath, archive, 'application/zip');
    const currentBook = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { status: true } });
    if (!currentBook || currentBook.status !== 'active') throw new Error('Book deletion started before the export could be saved.');

    const record = await prisma.$transaction(async (tx) => {
      const created = await tx.kdpExport.create({
        data: { bookId, version, status: 'completed', exportMode, profile, archivePath, manifest, includedCount: entries.length, missingCount: missing.length, bytes: archive.length },
      });
      await tx.kdpExportItem.createMany({ data: entries.map((entry) => ({ exportId: created.id, subjectId: entry.subjectId, candidateId: entry.candidateId, position: entry.manifest.position, subjectName: entry.manifest.subject, slug: entry.manifest.slug, fileName: entry.manifest.fileName, prompt: entry.manifest.prompt, width: entry.manifest.width, height: entry.manifest.height })) });
      await tx.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
      return created;
    });
    return record;
  } catch (error) {
    const currentBook = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { status: true } }).catch(() => null);
    if (!currentBook || currentBook.status !== 'active') await removeStorageObject(archivePath).catch(() => undefined);
    throw error;
  }
}
