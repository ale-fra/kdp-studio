import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { ApiError, activeBook } from './api';
import { finishPromptOperation } from './operation-service';
import { DEFAULT_VARIANTS, clampVariantCount } from './config';
import { createAiProvider } from './ai/openai-oauth';
import { buildDeterministicPrompts, buildPromptSourceDirections, normalizeSubjectName, subjectSlug } from './prompt-builder';
import type { ParsedSubject, PreparedPrompts, PromptPreparationContext } from './types';

const LEASE_MS = 5 * 60 * 1000;

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function nowPlus(milliseconds: number) {
  return new Date(Date.now() + milliseconds);
}

const promptBookInclude = {
  brand: true,
  subjects: {
    orderBy: { position: 'asc' as const },
    select: { rawSubject: true, constraints: true, variantNotes: true },
  },
} as const;

function promptContext(subject: {
  book: {
    title: string;
    globalDirections: string;
    brandOverride?: string | null;
    brand?: { name: string; artDirectorPrompt: string } | null;
    subjects: Array<{ rawSubject: string; constraints: string | null; variantNotes: string | null }>;
  };
  import?: { detectedDirections: string | null } | null;
}): PromptPreparationContext {
  return {
    brandName: subject.book.brand?.name,
    brandPrompt: subject.book.brand?.artDirectorPrompt,
    bookOverride: subject.book.brandOverride,
    globalDirections: subject.book.globalDirections,
    detectedDirections: subject.import?.detectedDirections,
    bookTitle: subject.book.title,
    bookSubjects: subject.book.subjects,
  };
}

type PromptQueueClient = Prisma.TransactionClient | typeof prisma;

/**
 * Queue prompt preparation without opening a nested transaction.
 *
 * Import confirmation uses this helper inside its own transaction so a new
 * subject is never committed without also entering the prompt queue. The
 * public action below keeps the same operation available for explicit
 * re-preparation from the prompt studio/API.
 */
export async function queuePromptPreparationForSubjects(
  db: PromptQueueClient,
  bookId: string,
  subjectIds: string[] | undefined,
  variantCount?: number,
) {
  const book = await db.kdpBook.findUnique({ where: { id: bookId }, select: { id: true, status: true, defaultVariantCount: true } });
  if (!book) throw new Error('Book not found.');
  if (book.status !== 'active') throw new Error('This book is not available for new prompt work.');
  const count = clampVariantCount(variantCount, book.defaultVariantCount || DEFAULT_VARIANTS);
  if (subjectIds && !subjectIds.length) throw new ApiError(400, 'EMPTY_SELECTION', 'Select at least one subject.');
  const where = { bookId, ...(subjectIds ? { id: { in: subjectIds } } : {}) };
  const subjects = await db.kdpSubject.findMany({ where, select: { id: true, status: true } });
  if (subjectIds && subjects.length !== new Set(subjectIds).size) throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'A selected subject does not belong to this book.');
  if (subjects.some((subject) => ['prompt_queued', 'prompt_running', 'generation_queued', 'generation_claimed'].includes(subject.status))) throw new ApiError(409, 'PROMPTS_IN_PROGRESS', 'Some selected subjects are already being prepared.');
  if (!subjects.length) throw new Error('No subjects were selected.');
  await db.kdpSubject.updateMany({ where, data: { status: 'prompt_queued', promptRequestedVariantCount: count, promptAvailableAt: new Date(), promptError: null, promptLockedAt: null, promptLockExpiresAt: null, promptWorkerId: null } });
  await db.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
  return { queuedCount: subjects.length, variantCount: count };
}

export async function queuePromptPreparation(bookId: string, subjectIds: string[] | undefined, variantCount?: number) {
  return prisma.$transaction((tx) => queuePromptPreparationForSubjects(tx, bookId, subjectIds, variantCount));
}

export async function claimPromptSubject() {
  const now = new Date();
  const subject = await prisma.kdpSubject.findFirst({
    where: {
      OR: [
        { status: 'prompt_queued', promptAvailableAt: { lte: now } },
        { status: 'prompt_running', promptLockExpiresAt: { lt: now } },
      ],
      book: { status: 'active' },
    },
    orderBy: { updatedAt: 'asc' },
    include: { book: { include: promptBookInclude }, import: { select: { detectedDirections: true } } },
  });
  if (!subject) return null;
  const claimed = await prisma.kdpSubject.updateMany({
    where: { id: subject.id, OR: [{ status: 'prompt_queued' }, { status: 'prompt_running', promptLockExpiresAt: { lt: now } }] },
    data: { status: 'prompt_running', promptLockedAt: now, promptLockExpiresAt: nowPlus(LEASE_MS), promptWorkerId: process.env.WORKER_ID || `kdp-worker-${process.pid}` },
  });
  return claimed.count === 1 ? subject : null;
}

async function createPromptRevision(subjectId: string, prompts: PreparedPrompts, preparationMethod: string, preparedWith?: PromptPreparationContext) {
  const subject = await prisma.kdpSubject.findUnique({ where: { id: subjectId }, include: { book: { include: promptBookInclude }, import: { select: { detectedDirections: true } }, promptRevisions: { orderBy: { revisionNumber: 'desc' }, take: 1 } } });
  if (!subject) throw new Error('Subject not found.');
  const revisionNumber = (subject.promptRevisions[0]?.revisionNumber || 0) + 1;
  return prisma.$transaction(async (tx) => {
    const revision = await tx.kdpPromptRevision.create({
      data: {
        subjectId,
        revisionNumber,
        sourceRawSubject: subject.rawSubject,
        sourceDirections: buildPromptSourceDirections(preparedWith || promptContext(subject)),
        canonicalPrompt: prompts.canonicalPrompt,
        variantCount: prompts.variants.length,
        variantFormat: prompts.variantFormat,
        preparationMethod,
        // Imported/re-prepared subjects follow the streamlined path: the
        // generated prompt is accepted as the working revision and the image
        // queue is responsible for the next step. The prompt remains fully
        // editable in Prompt studio and every revision is preserved.
        status: 'approved',
        approvedAt: new Date(),
        variants: { create: prompts.variants.map((prompt, index) => ({ variantNumber: index + 1, prompt })) },
      },
      include: { variants: { orderBy: { variantNumber: 'asc' } } },
    });
    await tx.kdpSubject.update({
      where: { id: subjectId },
      data: { currentPromptRevisionId: revision.id, status: 'generation_queued', promptError: null, promptLockedAt: null, promptLockExpiresAt: null, promptWorkerId: null },
    });
    await finishPromptOperation(tx, subject.promptOperationId);
    return revision;
  });
}

export async function processPromptSubject(subject: Awaited<ReturnType<typeof claimPromptSubject>>) {
  if (!subject) return false;
  if (subject.book.status !== 'active') return false;
  try {
    const provider = createAiProvider();
    const parsed: ParsedSubject = { rawSubject: subject.rawSubject, constraints: subject.constraints || undefined, variantNotes: subject.variantNotes || undefined, position: subject.position };
    const context = promptContext(subject);
    let prompts;
    let preparationMethod = 'deterministic';
    try {
      prompts = await provider.prepareSubjectPrompts(context, parsed, subject.promptRequestedVariantCount);
      preparationMethod = provider.name === 'mock' || process.env.KDP_PROMPT_PREPARATION_USE_LLM === 'false' ? 'deterministic' : 'llm';
    } catch (error) {
      prompts = buildDeterministicPrompts(promptContext(subject), parsed, subject.promptRequestedVariantCount);
      preparationMethod = 'deterministic_fallback';
      await prisma.kdpSubject.update({ where: { id: subject.id }, data: { warnings: jsonValue([{ code: 'prompt_fallback', message: error instanceof Error ? error.message : 'Prompt fallback used.' }]) } });
    }
    const currentBook = await prisma.kdpBook.findUnique({ where: { id: subject.bookId }, select: { status: true } });
    if (!currentBook || currentBook.status !== 'active') return false;
    await createPromptRevision(subject.id, prompts, preparationMethod, context);
  } catch (error) {
    const currentBook = await prisma.kdpBook.findUnique({ where: { id: subject.bookId }, select: { status: true } }).catch(() => null);
    if (!currentBook || currentBook.status !== 'active') return false;
    await prisma.$transaction(async (tx) => {
      await tx.kdpSubject.update({ where: { id: subject.id }, data: { status: 'needs_attention', promptError: error instanceof Error ? error.message : 'Prompt preparation failed.', promptLockedAt: null, promptLockExpiresAt: null, promptWorkerId: null } });
      await finishPromptOperation(tx, subject.promptOperationId);
    });
  }
  return true;
}

export async function processQueuedPrompts() {
  const subject = await claimPromptSubject();
  if (!subject) return 0;
  await processPromptSubject(subject);
  return 1;
}

export async function savePromptRevision(subjectId: string, input: { rawSubject?: string; constraints?: string | null; variantNotes?: string | null; canonicalPrompt: string; variants: string[]; approved?: boolean; expectedRevisionId?: string | null }) {
  const subject = await prisma.kdpSubject.findUnique({ where: { id: subjectId }, include: { book: { include: promptBookInclude }, import: { select: { detectedDirections: true } }, promptRevisions: { orderBy: { revisionNumber: 'desc' }, take: 1 } } });
  if (!subject) throw new Error('Subject not found.');
  if (!input.canonicalPrompt.trim()) throw new Error('Canonical prompt is required.');
  if (!input.variants.length || input.variants.length > 5 || input.variants.some((prompt) => !prompt.trim())) throw new Error('Provide between 1 and 5 non-empty variants.');
  const revisionNumber = (subject.promptRevisions[0]?.revisionNumber || 0) + 1;
  const rawSubject = input.rawSubject?.trim() || subject.rawSubject;
  const approved = input.approved === true;
  return prisma.$transaction(async (tx) => {
    await activeBook(tx, subject.bookId, true);
    const current = await tx.kdpSubject.findUniqueOrThrow({ where: { id: subjectId }, select: { currentPromptRevisionId: true, status: true } });
    if (['prompt_queued', 'prompt_running', 'generation_queued', 'generation_claimed'].includes(current.status) || (input.expectedRevisionId !== undefined && current.currentPromptRevisionId !== input.expectedRevisionId)) throw new ApiError(409, 'PROMPT_CHANGED', 'The prompt changed or is being prepared. Refresh before saving.');
    const revision = await tx.kdpPromptRevision.create({
      data: {
        subjectId,
        revisionNumber,
        sourceRawSubject: rawSubject,
        sourceDirections: buildPromptSourceDirections(promptContext(subject)),
        canonicalPrompt: input.canonicalPrompt.trim(),
        variantCount: input.variants.length,
        variantFormat: 'delta',
        preparationMethod: 'editor',
        status: approved ? 'approved' : 'draft',
        approvedAt: approved ? new Date() : null,
        variants: { create: input.variants.map((prompt, index) => ({ variantNumber: index + 1, prompt: prompt.trim() })) },
      },
      include: { variants: { orderBy: { variantNumber: 'asc' } } },
    });
    await tx.kdpSubject.update({
      where: { id: subjectId },
      data: {
        rawSubject,
        normalizedName: normalizeSubjectName(rawSubject),
        slug: subjectSlug(rawSubject),
        constraints: input.constraints === undefined ? subject.constraints : input.constraints?.trim() || null,
        variantNotes: input.variantNotes === undefined ? subject.variantNotes : input.variantNotes?.trim() || null,
        currentPromptRevisionId: revision.id,
        status: approved ? 'ready' : 'prompt_ready',
        promptError: null,
      },
    });
    await tx.kdpBook.update({ where: { id: subject.bookId }, data: { lastActivityAt: new Date() } });
    return revision;
  });
}

export async function approvePrompt(subjectId: string) {
  const subject = await prisma.kdpSubject.findUnique({ where: { id: subjectId }, select: { currentPromptRevisionId: true } });
  if (!subject?.currentPromptRevisionId) throw new Error('This subject has no prompt revision.');
  await prisma.$transaction([
    prisma.kdpPromptRevision.update({ where: { id: subject.currentPromptRevisionId }, data: { status: 'approved', approvedAt: new Date() } }),
    prisma.kdpSubject.update({ where: { id: subjectId }, data: { status: 'ready', promptError: null } }),
  ]);
}

export async function approvePrompts(bookId: string, revisions: Array<{ subjectId: string; revisionId: string }>) {
  return prisma.$transaction(async (tx) => {
    await activeBook(tx, bookId, true);
    if (new Set(revisions.map((item) => item.subjectId)).size !== revisions.length) throw new ApiError(400, 'DUPLICATE_SUBJECT', 'Each subject must appear once.');
    const subjects = await tx.kdpSubject.findMany({ where: { bookId, id: { in: revisions.map((item) => item.subjectId) } }, select: { id: true, status: true, currentPromptRevisionId: true } });
    if (subjects.length !== revisions.length) throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'A selected subject does not belong to this book.');
    for (const item of revisions) {
      const subject = subjects.find((subject) => subject.id === item.subjectId)!;
      if (subject.currentPromptRevisionId !== item.revisionId || ['prompt_queued', 'prompt_running'].includes(subject.status)) throw new ApiError(409, 'PROMPT_CHANGED', 'A prompt changed. Refresh before approving.');
    }
    await tx.kdpPromptRevision.updateMany({ where: { id: { in: revisions.map((item) => item.revisionId) } }, data: { status: 'approved', approvedAt: new Date() } });
    await tx.kdpSubject.updateMany({ where: { id: { in: subjects.map((item) => item.id) }, status: { in: ['prompt_ready', 'needs_prompt', 'ready'] } }, data: { status: 'ready', promptError: null } });
    await tx.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
    return { approvedCount: subjects.length };
  });
}
