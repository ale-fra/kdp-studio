import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { DEFAULT_VARIANTS, PROMPT_PREPARATION_CONCURRENCY, clampVariantCount } from './config';
import { createAiProvider } from './ai/openai-oauth';
import { buildDeterministicPrompts, normalizeSubjectName, subjectSlug } from './prompt-builder';
import type { ParsedSubject } from './types';

const LEASE_MS = 5 * 60 * 1000;

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function nowPlus(milliseconds: number) {
  return new Date(Date.now() + milliseconds);
}

function effectiveDirections(globalDirections: string, detectedDirections?: string | null) {
  return [globalDirections.trim(), detectedDirections?.trim() || ''].filter(Boolean).join('\n\n');
}

export async function queuePromptPreparation(bookId: string, subjectIds: string[] | undefined, variantCount?: number) {
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { id: true, defaultVariantCount: true } });
  if (!book) throw new Error('Book not found.');
  const count = clampVariantCount(variantCount, book.defaultVariantCount || DEFAULT_VARIANTS);
  const where = { bookId, ...(subjectIds?.length ? { id: { in: subjectIds } } : {}) };
  const subjects = await prisma.kdpSubject.findMany({ where, select: { id: true } });
  if (!subjects.length) throw new Error('No subjects were selected.');
  await prisma.$transaction([
    prisma.kdpSubject.updateMany({ where, data: { status: 'prompt_queued', promptRequestedVariantCount: count, promptAvailableAt: new Date(), promptError: null, promptLockedAt: null, promptLockExpiresAt: null, promptWorkerId: null } }),
    prisma.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } }),
  ]);
  return { queuedCount: subjects.length, variantCount: count };
}

export async function claimPromptSubject() {
  const now = new Date();
  const subject = await prisma.kdpSubject.findFirst({
    where: {
      OR: [
        { status: 'prompt_queued', promptAvailableAt: { lte: now } },
        { status: 'prompt_running', promptLockExpiresAt: { lt: now } },
      ],
    },
    orderBy: { updatedAt: 'asc' },
    include: { book: true, import: { select: { detectedDirections: true } } },
  });
  if (!subject) return null;
  const claimed = await prisma.kdpSubject.updateMany({
    where: { id: subject.id, OR: [{ status: 'prompt_queued' }, { status: 'prompt_running', promptLockExpiresAt: { lt: now } }] },
    data: { status: 'prompt_running', promptLockedAt: now, promptLockExpiresAt: nowPlus(LEASE_MS), promptWorkerId: process.env.WORKER_ID || `kdp-worker-${process.pid}` },
  });
  return claimed.count === 1 ? subject : null;
}

async function createPromptRevision(subjectId: string, prompts: { canonicalPrompt: string; variants: string[]; analysis?: Record<string, unknown> }, preparationMethod: string) {
  const subject = await prisma.kdpSubject.findUnique({ where: { id: subjectId }, include: { import: { select: { detectedDirections: true } }, promptRevisions: { orderBy: { revisionNumber: 'desc' }, take: 1 } } });
  if (!subject) throw new Error('Subject not found.');
  const revisionNumber = (subject.promptRevisions[0]?.revisionNumber || 0) + 1;
  return prisma.$transaction(async (tx) => {
    const revision = await tx.kdpPromptRevision.create({
      data: {
        subjectId,
        revisionNumber,
        sourceRawSubject: subject.rawSubject,
        sourceDirections: effectiveDirections((await tx.kdpBook.findUniqueOrThrow({ where: { id: subject.bookId }, select: { globalDirections: true } })).globalDirections, subject.import?.detectedDirections),
        canonicalPrompt: prompts.canonicalPrompt,
        variantCount: prompts.variants.length,
        preparationMethod,
        status: 'draft',
        variants: { create: prompts.variants.map((prompt, index) => ({ variantNumber: index + 1, prompt })) },
      },
      include: { variants: { orderBy: { variantNumber: 'asc' } } },
    });
    await tx.kdpSubject.update({
      where: { id: subjectId },
      data: { currentPromptRevisionId: revision.id, status: 'prompt_ready', promptError: null, promptLockedAt: null, promptLockExpiresAt: null, promptWorkerId: null },
    });
    return revision;
  });
}

export async function processPromptSubject(subject: Awaited<ReturnType<typeof claimPromptSubject>>) {
  if (!subject) return false;
  try {
    const provider = createAiProvider();
    const parsed: ParsedSubject = { rawSubject: subject.rawSubject, constraints: subject.constraints || undefined, variantNotes: subject.variantNotes || undefined, position: subject.position };
    let prompts;
    let preparationMethod = 'deterministic';
    try {
      const directions = effectiveDirections(subject.book.globalDirections, subject.import?.detectedDirections);
      prompts = await provider.prepareSubjectPrompts(directions, parsed, subject.promptRequestedVariantCount);
      preparationMethod = provider.name === 'mock' || process.env.KDP_PROMPT_PREPARATION_USE_LLM === 'false' ? 'deterministic' : 'llm';
    } catch (error) {
      prompts = buildDeterministicPrompts(effectiveDirections(subject.book.globalDirections, subject.import?.detectedDirections), parsed, subject.promptRequestedVariantCount);
      preparationMethod = 'deterministic_fallback';
      await prisma.kdpSubject.update({ where: { id: subject.id }, data: { warnings: jsonValue([{ code: 'prompt_fallback', message: error instanceof Error ? error.message : 'Prompt fallback used.' }]) } });
    }
    await createPromptRevision(subject.id, prompts, preparationMethod);
  } catch (error) {
    await prisma.kdpSubject.update({ where: { id: subject.id }, data: { status: 'needs_attention', promptError: error instanceof Error ? error.message : 'Prompt preparation failed.', promptLockedAt: null, promptLockExpiresAt: null, promptWorkerId: null } });
  }
  return true;
}

export async function processQueuedPrompts() {
  const subjects = [];
  for (let index = 0; index < PROMPT_PREPARATION_CONCURRENCY; index += 1) {
    const subject = await claimPromptSubject();
    if (!subject) break;
    subjects.push(subject);
  }
  await Promise.all(subjects.map((subject) => processPromptSubject(subject)));
  return subjects.length;
}

export async function savePromptRevision(subjectId: string, input: { rawSubject?: string; constraints?: string | null; variantNotes?: string | null; canonicalPrompt: string; variants: string[]; approved?: boolean }) {
  const subject = await prisma.kdpSubject.findUnique({ where: { id: subjectId }, include: { import: { select: { detectedDirections: true } }, promptRevisions: { orderBy: { revisionNumber: 'desc' }, take: 1 } } });
  if (!subject) throw new Error('Subject not found.');
  if (!input.canonicalPrompt.trim()) throw new Error('Canonical prompt is required.');
  if (!input.variants.length || input.variants.length > 5 || input.variants.some((prompt) => !prompt.trim())) throw new Error('Provide between 1 and 5 non-empty variants.');
  const revisionNumber = (subject.promptRevisions[0]?.revisionNumber || 0) + 1;
  const rawSubject = input.rawSubject?.trim() || subject.rawSubject;
  const approved = input.approved === true;
  return prisma.$transaction(async (tx) => {
    const revision = await tx.kdpPromptRevision.create({
      data: {
        subjectId,
        revisionNumber,
        sourceRawSubject: rawSubject,
        sourceDirections: effectiveDirections((await tx.kdpBook.findUniqueOrThrow({ where: { id: subject.bookId }, select: { globalDirections: true } })).globalDirections, subject.import?.detectedDirections),
        canonicalPrompt: input.canonicalPrompt.trim(),
        variantCount: input.variants.length,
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
