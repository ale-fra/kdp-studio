import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { DEFAULT_VARIANTS, clampVariantCount, defaultImageModels, resolveBookImageModels } from './config';
import { parseImageModels } from './image-models';
import { createAiProvider } from './ai/openai-oauth';
import { normalizeSubjectForComparison, parseSubjectInput, validateParsedSubjects } from './parser';
import { normalizeSubjectName, resolveCandidatePrompt, subjectSlug } from './prompt-builder';
import { queuePromptPreparationForSubjects } from './prompt-service';
import { bookStoragePath, bookStoragePaths, ensureStorage, removeStoragePrefix } from './storage';
import { candidateImageUrl } from './candidate-image';
import { isReadyCandidate, summarizeBookSubjects } from './book-summary';
import { buildCoverPromptContext, isCoverPromptObsolete } from './cover-prompt';
import { bookPreviewImageUrl, coverImageUrl, mapCoverSources } from './cover-service';
import type { InputFormat, ImportMode, ParseResult, ParsedSubject } from './types';

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function withoutLegacyBookFields<T extends { description?: unknown; globalDirections?: unknown }>(record: T) {
  const { description, globalDirections, ...withoutLegacyFields } = record;
  void description;
  void globalDirections;
  return withoutLegacyFields;
}

export async function parseBookImport(sourceText: string, inputFormat = 'auto'): Promise<ParseResult> {
  const parsed = validateParsedSubjects(parseSubjectInput(sourceText, inputFormat));
  if (!parsed.needsLlmFallback || process.env.AI_PROVIDER === 'mock') return parsed;

  try {
    const provider = createAiProvider();
    const draft = await provider.parseUnstructuredSubjects(sourceText);
    const llmParsed = validateParsedSubjects({
      format: 'llm',
      subjects: draft.subjects,
      detectedTitle: draft.title || parsed.detectedTitle,
      detectedDirections: draft.detectedDirections || parsed.detectedDirections,
      warnings: [],
      errors: [],
      needsLlmFallback: false,
    });
    return {
      ...llmParsed,
      detectedTitle: parsed.detectedTitle,
      detectedDirections: parsed.detectedDirections,
      warnings: [{ code: 'llm_fallback', message: 'The source was not structurally consistent enough for deterministic parsing. Review the AI interpretation before adding it to the book.' }, ...llmParsed.warnings],
      errors: llmParsed.errors,
      needsLlmFallback: false,
    };
  } catch (error) {
    return {
      ...parsed,
      errors: [...parsed.errors, { code: 'llm_fallback_failed', message: error instanceof Error ? error.message : 'LLM fallback failed.' }],
    };
  }
}

export async function previewBookImport(bookId: string, sourceText: string, inputFormat = 'auto') {
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { id: true } });
  if (!book) throw new Error('Book not found.');
  const parsed = await parseBookImport(sourceText, inputFormat);
  const existingSubjects = await prisma.kdpSubject.findMany({ where: { bookId }, select: { position: true, rawSubject: true } });
  const existingBySubject = new Map(existingSubjects.map((subject) => [normalizeSubjectForComparison(subject.rawSubject), subject]));
  const existingWarnings = parsed.subjects.flatMap((subject, index) => {
    const existing = existingBySubject.get(normalizeSubjectForComparison(subject.rawSubject));
    return existing ? [{ code: 'existing_duplicate', message: `Subject ${index + 1} is already in this book at position ${existing.position}. It will not be removed automatically.`, position: subject.position || index + 1 }] : [];
  });
  return { ...parsed, warnings: [...parsed.warnings, ...existingWarnings] };
}

export async function createBook(input: {
  title: string;
  audience?: string;
  brandId?: string | null;
  brandOverride?: string | null;
  defaultVariantCount?: number;
  imageModels?: unknown;
  outputProfile?: string;
}) {
  const title = input.title.trim();
  if (!title) throw new Error('Book title is required.');
  const imageModels = input.imageModels === undefined ? defaultImageModels() : parseImageModels(input.imageModels);
  const id = randomUUID();
  const brandId = input.brandId?.trim() || null;
  if (brandId && !(await prisma.kdpBrand.findUnique({ where: { id: brandId }, select: { id: true } }))) throw new Error('Selected brand was not found.');
  await ensureStorage();
  const book = await prisma.kdpBook.create({
    data: {
      id,
      title,
      audience: input.audience?.trim() || null,
      brandId,
      brandOverride: input.brandOverride?.trim() || null,
      globalDirections: '',
      defaultVariantCount: clampVariantCount(input.defaultVariantCount, DEFAULT_VARIANTS),
      imageModels,
      outputProfile: input.outputProfile?.trim() || 'clean_line_art',
      storagePath: bookStoragePath(id),
    },
  });
  return withoutLegacyBookFields(book);
}

export async function updateBook(bookId: string, input: {
  title?: string;
  audience?: string | null;
  brandId?: string | null;
  brandOverride?: string | null;
  defaultVariantCount?: number;
  imageModels?: unknown;
  outputProfile?: string;
}) {
  const brandId = input.brandId === undefined ? undefined : input.brandId?.trim() || null;
  if (brandId && !(await prisma.kdpBrand.findUnique({ where: { id: brandId }, select: { id: true } }))) throw new Error('Selected brand was not found.');
  const data: Prisma.KdpBookUpdateInput = {
    ...(typeof input.title === 'string' && input.title.trim() ? { title: input.title.trim() } : {}),
    ...(input.audience !== undefined ? { audience: input.audience?.trim() || null } : {}),
    ...(brandId !== undefined ? { brand: brandId ? { connect: { id: brandId } } : { disconnect: true } } : {}),
    ...(input.brandOverride !== undefined ? { brandOverride: input.brandOverride?.trim() || null } : {}),
    ...(input.defaultVariantCount !== undefined ? { defaultVariantCount: clampVariantCount(input.defaultVariantCount) } : {}),
    ...(input.imageModels !== undefined ? { imageModels: parseImageModels(input.imageModels) } : {}),
    ...(input.outputProfile !== undefined ? { outputProfile: input.outputProfile.trim() || 'clean_line_art' } : {}),
    lastActivityAt: new Date(),
  };
  const book = await prisma.kdpBook.update({ where: { id: bookId }, data });
  return withoutLegacyBookFields(book);
}

export async function archiveBook(bookId: string) {
  return prisma.kdpBook.update({ where: { id: bookId }, data: { status: 'archived', lastActivityAt: new Date() } });
}

export async function deleteBook(bookId: string) {
  const existing = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { id: true, status: true } });
  if (!existing) throw new Error('Book not found.');
  if (existing.status === 'deleting') throw new Error('Book deletion is already in progress.');

  // Quiesce the book before removing its records so workers stop claiming new
  // prompt or image work while the destructive operation is in progress.
  await prisma.kdpBook.update({ where: { id: bookId }, data: { status: 'deleting', lastActivityAt: new Date() } });

  try {
    const deleted = await prisma.$transaction(async (tx) => {
      const book = await tx.kdpBook.findUnique({ where: { id: bookId }, select: { id: true, storagePath: true } });
      if (!book) throw new Error('Book not found.');

      const [subjects, batches, exports] = await Promise.all([
        tx.kdpSubject.findMany({ where: { bookId }, select: { id: true } }),
        tx.kdpGenerationBatch.findMany({ where: { bookId }, select: { id: true } }),
        tx.kdpExport.findMany({ where: { bookId }, select: { id: true } }),
      ]);
      const subjectIds = subjects.map((subject) => subject.id);
      const batchIds = batches.map((batch) => batch.id);
      const exportIds = exports.map((record) => record.id);

      const [promptRevisions, batchSubjects, candidates] = await Promise.all([
        subjectIds.length ? tx.kdpPromptRevision.findMany({ where: { subjectId: { in: subjectIds } }, select: { id: true } }) : [],
        batchIds.length ? tx.kdpBatchSubject.findMany({ where: { batchId: { in: batchIds } }, select: { id: true } }) : [],
        subjectIds.length ? tx.kdpCandidate.findMany({ where: { subjectId: { in: subjectIds } }, select: { id: true } }) : [],
      ]);
      const promptRevisionIds = promptRevisions.map((revision) => revision.id);
      const batchSubjectIds = batchSubjects.map((batchSubject) => batchSubject.id);
      const candidateIds = candidates.map((candidate) => candidate.id);

      const exportItemFilters: Prisma.KdpExportItemWhereInput[] = [];
      if (exportIds.length) exportItemFilters.push({ exportId: { in: exportIds } });
      if (subjectIds.length) exportItemFilters.push({ subjectId: { in: subjectIds } });
      if (candidateIds.length) exportItemFilters.push({ candidateId: { in: candidateIds } });
      await tx.kdpBook.update({ where: { id: bookId }, data: { selectedCoverId: null } });
      await tx.kdpCoverAttempt.deleteMany({ where: { cover: { bookId } } });
      await tx.kdpCoverCandidate.deleteMany({ where: { bookId } });

      if (exportItemFilters.length) await tx.kdpExportItem.deleteMany({ where: { OR: exportItemFilters } });

      if (subjectIds.length || candidateIds.length) {
        const selectionFilters: Prisma.KdpFinalSelectionWhereInput[] = [];
        if (subjectIds.length) selectionFilters.push({ subjectId: { in: subjectIds } });
        if (candidateIds.length) selectionFilters.push({ candidateId: { in: candidateIds } });
        await tx.kdpFinalSelection.deleteMany({ where: { OR: selectionFilters } });
      }
      if (candidateIds.length) {
        await tx.kdpGenerationAttempt.deleteMany({ where: { candidateId: { in: candidateIds } } });
        await tx.kdpCandidate.deleteMany({ where: { id: { in: candidateIds } } });
      }
      if (batchSubjectIds.length) await tx.kdpBatchSubject.deleteMany({ where: { id: { in: batchSubjectIds } } });
      if (promptRevisionIds.length) {
        await tx.kdpPromptVariant.deleteMany({ where: { promptRevisionId: { in: promptRevisionIds } } });
        await tx.kdpPromptRevision.deleteMany({ where: { id: { in: promptRevisionIds } } });
      }
      if (subjectIds.length) await tx.kdpSubject.deleteMany({ where: { id: { in: subjectIds } } });
      await tx.kdpImport.deleteMany({ where: { bookId } });
      if (batchIds.length) await tx.kdpGenerationBatch.deleteMany({ where: { id: { in: batchIds } } });
      if (exportIds.length) await tx.kdpExport.deleteMany({ where: { id: { in: exportIds } } });
      await tx.kdpBook.delete({ where: { id: bookId } });
      return book;
    });

    const cleanupErrors: Error[] = [];
    for (const storagePath of bookStoragePaths(bookId, deleted.storagePath)) {
      try {
        await removeStoragePrefix(storagePath);
      } catch (error) {
        cleanupErrors.push(error instanceof Error ? error : new Error('Unknown storage cleanup error.'));
      }
    }
    if (cleanupErrors.length) {
      throw new Error(`Book data was deleted, but one or more asset folders could not be removed: ${cleanupErrors.map((error) => error.message).join(' ')}`);
    }
    return deleted;
  } catch (error) {
    // Record deletion rolls back on failure. Restore an active book so the
    // operator can retry instead of leaving a hidden, half-deleted book.
    await prisma.kdpBook.updateMany({ where: { id: bookId, status: 'deleting' }, data: { status: 'active', lastActivityAt: new Date() } }).catch(() => undefined);
    throw error;
  }
}

function subjectWarningMap(warnings: ParseResult['warnings']) {
  return warnings.reduce<Record<string, ParseResult['warnings']>>((map, warning) => {
    const key = String(warning.position || 'general');
    map[key] = [...(map[key] || []), warning];
    return map;
  }, {});
}

export function buildSubjectCreateData(
  subjects: ParsedSubject[],
  context: { bookId: string; importId: string; startingPosition: number; defaultVariantCount: number },
  warnings: ParseResult['warnings'] = [],
) {
  const warningMap = subjectWarningMap(warnings);
  return subjects.map((source, index) => {
    const position = context.startingPosition + index;
    return {
      bookId: context.bookId,
      importId: context.importId,
      position,
      rawSubject: source.rawSubject,
      normalizedName: normalizeSubjectName(source.rawSubject),
      slug: subjectSlug(source.rawSubject),
      constraints: source.constraints || null,
      variantNotes: source.variantNotes || null,
      warnings: warningMap[String(source.position || index + 1)] ? jsonValue(warningMap[String(source.position || index + 1)]) : undefined,
      promptRequestedVariantCount: context.defaultVariantCount,
      status: 'needs_prompt',
    };
  });
}

export async function appendBookImport(bookId: string, input: {
  sourceText: string;
  sourceFormat: InputFormat;
  mode?: ImportMode;
  detectedDirections?: string;
  subjects: ParsedSubject[];
  warnings?: ParseResult['warnings'];
  errors?: ParseResult['errors'];
}) {
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { id: true, status: true, defaultVariantCount: true } });
  if (!book) throw new Error('Book not found.');
  if (!input.subjects.length) throw new Error('At least one subject is required.');
  if (input.errors?.length) throw new Error('Resolve import errors before adding subjects.');

  const normalizedSubjects = input.subjects.map((subject) => ({
    position: typeof subject.position === 'number' ? subject.position : undefined,
    rawSubject: typeof subject.rawSubject === 'string' ? subject.rawSubject : '',
    constraints: typeof subject.constraints === 'string' ? subject.constraints : undefined,
    variantNotes: typeof subject.variantNotes === 'string' ? subject.variantNotes : undefined,
  }));
  const editedValidation = validateParsedSubjects({ format: input.sourceFormat, subjects: normalizedSubjects, warnings: [], errors: [], needsLlmFallback: false });
  if (editedValidation.errors.length) throw new Error(`Resolve import errors before adding subjects: ${editedValidation.errors.map((item) => item.message).join(' ')}`);

  const lastSubject = await prisma.kdpSubject.findFirst({ where: { bookId }, orderBy: { position: 'desc' }, select: { position: true } });
  const startingPosition = (lastSubject?.position || 0) + 1;
  const existingSubjects = await prisma.kdpSubject.findMany({ where: { bookId }, select: { position: true, rawSubject: true } });
  const existingBySubject = new Map(existingSubjects.map((subject) => [normalizeSubjectForComparison(subject.rawSubject), subject]));
  const existingWarnings = normalizedSubjects.flatMap((subject, index) => {
    const existing = existingBySubject.get(normalizeSubjectForComparison(subject.rawSubject));
    return existing ? [{ code: 'existing_duplicate', message: `Subject ${index + 1} is already in this book at position ${existing.position}. It was kept as a separate imported subject.`, position: subject.position || index + 1 }] : [];
  });
  const warnings = [...(input.warnings || []), ...existingWarnings.filter((warning) => !(input.warnings || []).some((item) => item.code === warning.code && item.position === warning.position))];

  const created = await prisma.$transaction(async (tx) => {
    const importRecord = await tx.kdpImport.create({
      data: {
        bookId,
        mode: input.mode || 'append',
        sourceFormat: input.sourceFormat,
        sourceText: input.sourceText,
        detectedDirections: input.detectedDirections || null,
        parseWarnings: warnings.length ? jsonValue(warnings) : undefined,
        parseErrors: input.errors?.length ? jsonValue(input.errors) : undefined,
      },
    });
    const subjectCreateData = buildSubjectCreateData(normalizedSubjects, { bookId, importId: importRecord.id, startingPosition, defaultVariantCount: book.defaultVariantCount }, warnings);
    await tx.kdpSubject.createMany({ data: subjectCreateData });
    const createdSubjects = await tx.kdpSubject.findMany({
      where: { importId: importRecord.id },
      orderBy: { position: 'asc' },
      select: { id: true, position: true, rawSubject: true, constraints: true, variantNotes: true },
    });
    // Keep import persistence and the first orchestration step atomic. The
    // prompt action itself remains in prompt-service; this only wires newly
    // imported subjects into that action automatically.
    await queuePromptPreparationForSubjects(tx, bookId, createdSubjects.map((subject) => subject.id), book.defaultVariantCount);
    await tx.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
    return { importRecord, subjects: createdSubjects };
  }, { timeout: 30_000 });
  return created;
}

export async function createBookWithImport(input: {
  title: string;
  audience?: string;
  brandId?: string | null;
  brandOverride?: string | null;
  globalDirections?: string;
  defaultVariantCount?: number;
  imageModels?: unknown;
  outputProfile?: string;
  sourceText: string;
  sourceFormat: InputFormat;
  detectedDirections?: string;
  subjects: ParsedSubject[];
  warnings?: ParseResult['warnings'];
  errors?: ParseResult['errors'];
}) {
  const title = input.title.trim();
  if (!title) throw new Error('Book title is required.');
  if (!input.sourceText.trim()) throw new Error('Source text is required.');
  if (!input.subjects.length) throw new Error('At least one subject is required.');
  if (input.errors?.length) throw new Error('Resolve import errors before creating the book.');
  const imageModels = input.imageModels === undefined ? defaultImageModels() : parseImageModels(input.imageModels);

  const normalizedSubjects = input.subjects.map((subject) => ({
    position: typeof subject.position === 'number' ? subject.position : undefined,
    rawSubject: typeof subject.rawSubject === 'string' ? subject.rawSubject : '',
    constraints: typeof subject.constraints === 'string' ? subject.constraints : undefined,
    variantNotes: typeof subject.variantNotes === 'string' ? subject.variantNotes : undefined,
  }));
  const editedValidation = validateParsedSubjects({ format: input.sourceFormat, subjects: normalizedSubjects, warnings: [], errors: [], needsLlmFallback: false });
  if (editedValidation.errors.length) throw new Error(`Resolve import errors before creating the book: ${editedValidation.errors.map((item) => item.message).join(' ')}`);

  const brandId = input.brandId?.trim() || null;
  if (brandId && !(await prisma.kdpBrand.findUnique({ where: { id: brandId }, select: { id: true } }))) throw new Error('Selected brand was not found.');
  await ensureStorage();

  const bookId = randomUUID();
  const defaultVariantCount = clampVariantCount(input.defaultVariantCount, DEFAULT_VARIANTS);
  const created = await prisma.$transaction(async (tx) => {
    const book = await tx.kdpBook.create({
      data: {
        id: bookId,
        title,
        audience: input.audience?.trim() || null,
        brandId,
        brandOverride: input.brandOverride?.trim() || null,
        globalDirections: input.globalDirections?.trim() || '',
        defaultVariantCount,
        imageModels,
        outputProfile: input.outputProfile?.trim() || 'clean_line_art',
        storagePath: bookStoragePath(bookId),
      },
    });
    const warnings = input.warnings || [];
    const importRecord = await tx.kdpImport.create({
      data: {
        bookId,
        mode: 'append',
        sourceFormat: input.sourceFormat,
        sourceText: input.sourceText,
        detectedDirections: input.detectedDirections?.trim() || null,
        parseWarnings: warnings.length ? jsonValue(warnings) : undefined,
      },
    });
    const subjectCreateData = buildSubjectCreateData(normalizedSubjects, { bookId, importId: importRecord.id, startingPosition: 1, defaultVariantCount }, warnings);
    await tx.kdpSubject.createMany({ data: subjectCreateData });
    const createdSubjects = await tx.kdpSubject.findMany({
      where: { importId: importRecord.id },
      orderBy: { position: 'asc' },
      select: { id: true, position: true, rawSubject: true, constraints: true, variantNotes: true },
    });
    await queuePromptPreparationForSubjects(tx, bookId, createdSubjects.map((subject) => subject.id), defaultVariantCount);
    await tx.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
    return { book, importRecord, subjects: createdSubjects };
  }, { timeout: 30_000 });

  return { ...created, book: withoutLegacyBookFields(created.book) };
}

const detailInclude = {
  brand: {
    select: {
      id: true,
      name: true,
      artDirectorPrompt: true,
      description: true,
      coverWidth: true,
      coverHeight: true,
      coverUnit: true,
      safeMarginTop: true,
      safeMarginRight: true,
      safeMarginBottom: true,
      safeMarginLeft: true,
      safeMarginUnit: true,
      coverStylePrompt: true,
      coverStyleGeneratedAt: true,
      references: {
        orderBy: { position: 'asc' as const },
        select: { id: true, originalName: true, contentType: true, width: true, height: true, bytes: true, position: true, createdAt: true, updatedAt: true },
      },
    },
  },
  subjects: {
    orderBy: { position: 'asc' as const },
    include: {
      currentPromptRevision: { include: { variants: { orderBy: { variantNumber: 'asc' as const } } } },
      promptRevisions: { orderBy: { revisionNumber: 'desc' as const }, include: { variants: { orderBy: { variantNumber: 'asc' as const } } } },
      finalSelection: { include: { candidate: { include: { batch: true } } } },
      candidates: { orderBy: { createdAt: 'desc' as const }, include: { batch: true, promptRevision: { include: { variants: { orderBy: { variantNumber: 'asc' as const } } } } } },
    },
  },
  batches: { orderBy: { createdAt: 'desc' as const }, take: 20 },
  exports: { orderBy: { version: 'desc' as const }, take: 20 },
  coverCandidates: { orderBy: { createdAt: 'desc' as const } },
} satisfies Prisma.KdpBookInclude;

export async function getBookDetail(bookId: string) {
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, include: detailInclude });
  if (!book) return null;
  const subjects = book.subjects.map((subject) => ({
    ...subject,
    candidates: subject.candidates.map((candidate) => ({
      ...candidate,
      // Keep promptUsed as the immutable historical request, while exposing
      // a compiled working prompt for legacy candidates in Improve image.
      workingPrompt: resolveCandidatePrompt(candidate),
      imageUrl: candidateImageUrl(candidate),
    })),
    finalSelection: subject.finalSelection ? {
      ...subject.finalSelection,
      candidate: {
        ...subject.finalSelection.candidate,
        imageUrl: candidateImageUrl(subject.finalSelection.candidate),
      },
    } : null,
  }));
  const selectedCount = subjects.filter((subject) => Boolean(subject.finalSelection)).length;
  const candidateCount = subjects.reduce((total, subject) => total + subject.candidates.length, 0);
  const attentionCount = subjects.filter((subject) => subject.status === 'needs_attention' || subject.candidates.some((candidate) => candidate.status === 'failed')).length;
  const { coverPromptContext, coverCandidates, selectedCover, ...publicBook } = withoutLegacyBookFields(book);
  void selectedCover;
  const coverSources = mapCoverSources(
    subjects.flatMap((subject) => subject.candidates.map((candidate) => ({
      id: candidate.id,
      subjectId: subject.id,
      subjectName: subject.normalizedName,
      imageUrl: candidate.imageUrl,
    }))),
    book.coverSourceCandidateIds,
  );
  const mappedCovers = coverCandidates.map((cover) => ({
    id: cover.id,
    status: cover.status,
    sourceCandidateId: cover.sourceCandidateId,
    sourceSubjectName: cover.sourceSubjectName,
    imageUrl: coverImageUrl(cover),
    selected: book.selectedCoverId === cover.id,
    errorMessage: cover.errorMessage,
    createdAt: cover.createdAt,
    promptUsed: cover.promptUsed,
  }));
  const coverPromptStale = isCoverPromptObsolete({
    coverPrompt: book.coverPrompt,
    savedContext: coverPromptContext,
    current: book.brand ? buildCoverPromptContext({
      brandId: book.brand.id,
      title: book.title,
      coverSubject: book.coverSubject || coverSources.map((source) => source.subjectName).join(', '),
      coverBrief: book.coverBrief,
      coverStylePrompt: book.brand.coverStylePrompt || '',
      coverWidth: book.brand.coverWidth,
      coverHeight: book.brand.coverHeight,
      coverUnit: book.brand.coverUnit,
      safeMarginTop: book.brand.safeMarginTop,
      safeMarginRight: book.brand.safeMarginRight,
      safeMarginBottom: book.brand.safeMarginBottom,
      safeMarginLeft: book.brand.safeMarginLeft,
      safeMarginUnit: book.brand.safeMarginUnit,
      bookOverride: book.brandOverride,
      sourceCandidateIds: book.coverSourceCandidateIds,
      sourceSubjectNames: coverSources.map((source) => source.subjectName),
    }) : null,
  });
  return {
    ...publicBook,
    coverSources,
    coverCandidates: mappedCovers,
    selectedCoverId: book.selectedCoverId,
    coverPromptStale,
    imageModels: resolveBookImageModels(book.imageModels),
    subjects,
    progress: { subjectCount: subjects.length, selectedCount, candidateCount, attentionCount },
  };
}

export async function listBooks() {
  const books = await prisma.kdpBook.findMany({
    where: { status: { notIn: ['archived', 'deleting'] } },
    orderBy: [{ lastActivityAt: 'desc' }, { id: 'asc' }],
    select: {
      id: true, title: true, createdAt: true, lastActivityAt: true,
      brand: { select: { id: true, name: true } },
      selectedCover: { select: { id: true, status: true, outputPath: true, updatedAt: true } },
      subjects: {
        orderBy: { position: 'asc' },
        select: {
          status: true, promptError: true,
          currentPromptRevision: { select: { status: true } },
          finalSelection: { select: { candidateId: true } },
          candidates: {
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { id: true, status: true, normalizedPath: true, updatedAt: true, batch: { select: { status: true } } },
          },
        },
      },
      exports: {
        where: { status: 'completed', archivePath: { not: '' } },
        orderBy: { version: 'desc' }, take: 1,
        select: { id: true, version: true, exportMode: true, createdAt: true, includedCount: true, missingCount: true },
      },
    },
  });
  return books.map(({ subjects, selectedCover, ...book }) => {
    const selectedPreview = subjects.flatMap((subject) => subject.candidates.filter((candidate) => candidate.id === subject.finalSelection?.candidateId && isReadyCandidate(candidate)))[0];
    const preview = selectedPreview || subjects.flatMap((subject) => subject.candidates.filter(isReadyCandidate))[0];
    return {
      ...book,
      previewImageUrl: bookPreviewImageUrl({
        selectedCover,
        interiorPreview: preview ? { ...preview, vectorizationInputPath: null } : null,
      }),
      progress: summarizeBookSubjects(subjects),
    };
  });
}
