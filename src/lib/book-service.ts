import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { DEFAULT_VARIANTS, clampVariantCount } from './config';
import { createAiProvider } from './ai/openai-oauth';
import { normalizeSubjectForComparison, parseSubjectInput, validateParsedSubjects } from './parser';
import { normalizeSubjectName, subjectSlug } from './prompt-builder';
import { bookStoragePath, ensureStorage, removeStoragePath } from './storage';
import type { InputFormat, ImportMode, ParseResult, ParsedSubject } from './types';

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function parseBookImport(sourceText: string, inputFormat = 'auto'): Promise<ParseResult> {
  const parsed = validateParsedSubjects(parseSubjectInput(sourceText, inputFormat));
  if (!parsed.needsLlmFallback || process.env.AI_PROVIDER === 'mock') return parsed;

  try {
    const provider = createAiProvider();
    const subjects = await provider.parseUnstructuredSubjects(sourceText);
    const llmParsed = validateParsedSubjects({ format: 'llm', subjects, warnings: [], errors: [], needsLlmFallback: false });
    return {
      ...llmParsed,
      detectedDirections: parsed.detectedDirections,
      warnings: [{ code: 'llm_fallback', message: 'The deterministic parser could not validate this input. Review the LLM interpretation before adding it to the book.' }, ...llmParsed.warnings],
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
  description?: string;
  audience?: string;
  globalDirections?: string;
  defaultVariantCount?: number;
  outputProfile?: string;
}) {
  const title = input.title.trim();
  if (!title) throw new Error('Book title is required.');
  const id = randomUUID();
  await ensureStorage();
  return prisma.kdpBook.create({
    data: {
      id,
      title,
      description: input.description?.trim() || null,
      audience: input.audience?.trim() || null,
      globalDirections: input.globalDirections?.trim() || '',
      defaultVariantCount: clampVariantCount(input.defaultVariantCount, DEFAULT_VARIANTS),
      outputProfile: input.outputProfile?.trim() || 'clean_line_art',
      storagePath: bookStoragePath(id),
    },
  });
}

export async function updateBook(bookId: string, input: {
  title?: string;
  description?: string | null;
  audience?: string | null;
  globalDirections?: string;
  defaultVariantCount?: number;
  outputProfile?: string;
}) {
  const data: Prisma.KdpBookUpdateInput = {
    ...(typeof input.title === 'string' && input.title.trim() ? { title: input.title.trim() } : {}),
    ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
    ...(input.audience !== undefined ? { audience: input.audience?.trim() || null } : {}),
    ...(input.globalDirections !== undefined ? { globalDirections: input.globalDirections.trim() } : {}),
    ...(input.defaultVariantCount !== undefined ? { defaultVariantCount: clampVariantCount(input.defaultVariantCount) } : {}),
    ...(input.outputProfile !== undefined ? { outputProfile: input.outputProfile.trim() || 'clean_line_art' } : {}),
    lastActivityAt: new Date(),
  };
  return prisma.kdpBook.update({ where: { id: bookId }, data });
}

export async function archiveBook(bookId: string) {
  return prisma.kdpBook.update({ where: { id: bookId }, data: { status: 'archived', lastActivityAt: new Date() } });
}

export async function deleteBook(bookId: string) {
  const deleted = await prisma.kdpBook.delete({ where: { id: bookId } });
  try {
    await removeStoragePath(deleted.storagePath);
  } catch {
    // The database record is already gone; orphaned storage can be cleaned by the server operator.
  }
  return deleted;
}

function subjectWarningMap(warnings: ParseResult['warnings']) {
  return warnings.reduce<Record<string, ParseResult['warnings']>>((map, warning) => {
    const key = String(warning.position || 'general');
    map[key] = [...(map[key] || []), warning];
    return map;
  }, {});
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
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { id: true, defaultVariantCount: true } });
  if (!book) throw new Error('Book not found.');
  if (!input.subjects.length) throw new Error('At least one subject is required.');
  if (input.errors?.length) throw new Error('Resolve import errors before adding subjects.');

  const subjects = input.subjects.map((subject) => ({
    position: typeof subject.position === 'number' ? subject.position : undefined,
    rawSubject: typeof subject.rawSubject === 'string' ? subject.rawSubject : '',
    constraints: typeof subject.constraints === 'string' ? subject.constraints : undefined,
    variantNotes: typeof subject.variantNotes === 'string' ? subject.variantNotes : undefined,
  }));
  const editedValidation = validateParsedSubjects({ format: input.sourceFormat, subjects, warnings: [], errors: [], needsLlmFallback: false });
  if (editedValidation.errors.length) throw new Error(`Resolve import errors before adding subjects: ${editedValidation.errors.map((item) => item.message).join(' ')}`);

  const lastSubject = await prisma.kdpSubject.findFirst({ where: { bookId }, orderBy: { position: 'desc' }, select: { position: true } });
  const startingPosition = (lastSubject?.position || 0) + 1;
  const existingSubjects = await prisma.kdpSubject.findMany({ where: { bookId }, select: { position: true, rawSubject: true } });
  const existingBySubject = new Map(existingSubjects.map((subject) => [normalizeSubjectForComparison(subject.rawSubject), subject]));
  const existingWarnings = subjects.flatMap((subject, index) => {
    const existing = existingBySubject.get(normalizeSubjectForComparison(subject.rawSubject));
    return existing ? [{ code: 'existing_duplicate', message: `Subject ${index + 1} is already in this book at position ${existing.position}. It was kept as a separate imported subject.`, position: subject.position || index + 1 }] : [];
  });
  const warnings = [...(input.warnings || []), ...existingWarnings.filter((warning) => !(input.warnings || []).some((item) => item.code === warning.code && item.position === warning.position))];
  const warningMap = subjectWarningMap(warnings);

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
    const subjects: Array<{ id: string; position: number; rawSubject: string; constraints: string | null; variantNotes: string | null }> = [];
    for (const [index, source] of subjects.entries()) {
      const position = startingPosition + index;
      subjects.push(await tx.kdpSubject.create({
        data: {
          bookId,
          importId: importRecord.id,
          position,
          rawSubject: source.rawSubject,
          normalizedName: normalizeSubjectName(source.rawSubject),
          slug: subjectSlug(source.rawSubject),
          constraints: source.constraints || null,
          variantNotes: source.variantNotes || null,
          warnings: warningMap[String(source.position || index + 1)] ? jsonValue(warningMap[String(source.position || index + 1)]) : undefined,
          promptRequestedVariantCount: book.defaultVariantCount,
          status: 'needs_prompt',
        },
      }));
    }
    await tx.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
    return { importRecord, subjects };
  });
  return created;
}

const detailInclude = {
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
} satisfies Prisma.KdpBookInclude;

export async function getBookDetail(bookId: string) {
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, include: detailInclude });
  if (!book) return null;
  const subjects = book.subjects.map((subject) => ({
    ...subject,
    candidates: subject.candidates.map((candidate) => ({
      ...candidate,
      imageUrl: candidate.normalizedPath ? `/api/candidates/${candidate.id}/image` : null,
    })),
    finalSelection: subject.finalSelection ? {
      ...subject.finalSelection,
      candidate: {
        ...subject.finalSelection.candidate,
        imageUrl: subject.finalSelection.candidate.normalizedPath ? `/api/candidates/${subject.finalSelection.candidate.id}/image` : null,
      },
    } : null,
  }));
  const selectedCount = subjects.filter((subject) => Boolean(subject.finalSelection)).length;
  const candidateCount = subjects.reduce((total, subject) => total + subject.candidates.length, 0);
  const attentionCount = subjects.filter((subject) => subject.status === 'needs_attention' || subject.candidates.some((candidate) => candidate.status === 'failed')).length;
  return { ...book, subjects, progress: { subjectCount: subjects.length, selectedCount, candidateCount, attentionCount } };
}

export async function listBooks() {
  const books = await prisma.kdpBook.findMany({
    where: { status: { not: 'archived' } },
    orderBy: { lastActivityAt: 'desc' },
    include: { subjects: { select: { id: true, status: true, finalSelection: { select: { id: true } }, candidates: { select: { id: true, status: true } } } }, exports: { orderBy: { version: 'desc' }, take: 1, select: { id: true, version: true, createdAt: true, includedCount: true, missingCount: true } } },
  });
  return books.map((book) => ({
    ...book,
    progress: {
      subjectCount: book.subjects.length,
      selectedCount: book.subjects.filter((subject) => Boolean(subject.finalSelection)).length,
      candidateCount: book.subjects.reduce((count, subject) => count + subject.candidates.length, 0),
      attentionCount: book.subjects.filter((subject) => subject.status === 'needs_attention' || subject.candidates.some((candidate) => candidate.status === 'failed')).length,
    },
  }));
}
