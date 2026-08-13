import path from 'node:path';
import sharp from 'sharp';
import { prisma } from './prisma';
import { KDP_HEIGHT, KDP_WIDTH, MAX_AUTO_ATTEMPTS, GENERATION_CONCURRENCY, WORKER_ID, clampVariantCount } from './config';
import { createAiProvider } from './ai/openai-oauth';
import { candidateStoragePath, removeStoragePath, writeStorageFile } from './storage';

const LEASE_MS = 5 * 60 * 1000;
const GENERATION_CLAIM_PREFIX = 'generation:';

function generationClaimWorkerId() {
  return `${GENERATION_CLAIM_PREFIX}${WORKER_ID}`;
}

function nowPlus(milliseconds: number) {
  return new Date(Date.now() + milliseconds);
}

function extensionFor(contentType: string, fallback: string) {
  if (contentType === 'image/jpeg') return 'jpg';
  if (contentType === 'image/webp') return 'webp';
  if (contentType === 'image/svg+xml') return 'svg';
  return fallback;
}

async function normalizeImage(buffer: Buffer) {
  const normalized = await sharp(buffer)
    .flatten({ background: '#ffffff' })
    .resize({ width: KDP_WIDTH, height: KDP_HEIGHT, fit: 'contain', background: '#ffffff' })
    .toColourspace('srgb')
    .removeAlpha()
    .withMetadata({ density: 300 })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { buffer: normalized.data, width: normalized.info.width, height: normalized.info.height, bytes: normalized.info.size };
}

export async function createGenerationBatch(bookId: string, input: { subjectIds?: string[]; variantCount?: number; name?: string; quality?: string; claimId?: string }) {
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { id: true, title: true, status: true, defaultVariantCount: true } });
  if (!book) throw new Error('Book not found.');
  if (book.status !== 'active') throw new Error('This book is not available for new image generation.');
  const variantCount = clampVariantCount(input.variantCount, book.defaultVariantCount);
  const where = {
    bookId,
    ...(input.subjectIds?.length ? { id: { in: input.subjectIds } } : {}),
    ...(input.claimId ? { status: 'generation_claimed', promptWorkerId: input.claimId } : {}),
  };
  const subjects = await prisma.kdpSubject.findMany({
    where,
    orderBy: { position: 'asc' },
    include: { currentPromptRevision: { include: { variants: { orderBy: { variantNumber: 'asc' } } } } },
  });
  if (!subjects.length) throw new Error('No subjects were selected.');
  const missingPrompts = subjects.filter((subject) => !subject.currentPromptRevision || subject.currentPromptRevision.status !== 'approved' || subject.currentPromptRevision.variants.length < variantCount);
  if (missingPrompts.length) throw new Error(`Approve a prompt with ${variantCount} variants for: ${missingPrompts.map((subject) => subject.normalizedName).join(', ')}`);

  const provider = createAiProvider();
  const batch = await prisma.$transaction(async (tx) => {
    const created = await tx.kdpGenerationBatch.create({
      data: {
        bookId,
        name: input.name?.trim() || `Generation · ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
        variantCount,
        provider: provider.name,
        model: provider.model,
        quality: input.quality || process.env.OPENAI_OAUTH_IMAGE_QUALITY || 'low',
        subjectCount: subjects.length,
        candidateCount: subjects.length * variantCount,
      },
    });
    for (const subject of subjects) {
      const promptRevision = subject.currentPromptRevision as NonNullable<typeof subject.currentPromptRevision>;
      const batchSubject = await tx.kdpBatchSubject.create({ data: { batchId: created.id, subjectId: subject.id, promptRevisionId: promptRevision.id, variantCount } });
      await tx.kdpCandidate.createMany({
        data: promptRevision.variants.slice(0, variantCount).map((variant) => ({
          subjectId: subject.id,
          batchId: created.id,
          batchSubjectId: batchSubject.id,
          promptRevisionId: promptRevision.id,
          variantNumber: variant.variantNumber,
          promptUsed: variant.prompt,
          status: 'queued',
          availableAt: new Date(),
        })),
      });
      const updatedSubject = input.claimId
        ? await tx.kdpSubject.updateMany({ where: { id: subject.id, status: 'generation_claimed', promptWorkerId: input.claimId }, data: { status: 'generating', promptLockedAt: null, promptLockExpiresAt: null, promptWorkerId: null } })
        : await tx.kdpSubject.updateMany({ where: { id: subject.id }, data: { status: 'generating', promptLockedAt: null, promptLockExpiresAt: null, promptWorkerId: null } });
      if (updatedSubject.count !== 1) throw new Error('Automatic generation claim is no longer available.');
    }
    await tx.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
    return created;
  });
  return batch;
}

type AutomaticGenerationSubject = {
  id: string;
  bookId: string;
  variantCount: number;
};

/**
 * Group automatic work by the same inputs required by a generation batch.
 * This keeps the batch action independent while allowing a single import (or
 * a small group of newly prepared subjects) to become one visible history
 * item instead of one batch per candidate.
 */
export function groupAutomaticGenerationSubjects(subjects: AutomaticGenerationSubject[]) {
  const groups = new Map<string, AutomaticGenerationSubject[]>();
  for (const subject of subjects) {
    const key = `${subject.bookId}:${subject.variantCount}`;
    groups.set(key, [...(groups.get(key) || []), subject]);
  }
  return [...groups.values()];
}

async function claimAutomaticGenerationSubjects() {
  const now = new Date();
  const queued = await prisma.kdpSubject.findMany({
    where: {
      OR: [
        { status: 'generation_queued' },
        { status: 'generation_claimed', promptLockExpiresAt: { lt: now } },
      ],
      book: { status: 'active' },
    },
    orderBy: [{ bookId: 'asc' }, { position: 'asc' }],
    select: { id: true, bookId: true, promptRequestedVariantCount: true },
  });
  const claimId = generationClaimWorkerId();
  const claimed: AutomaticGenerationSubject[] = [];
  for (const subject of queued) {
    const result = await prisma.kdpSubject.updateMany({
      where: {
        id: subject.id,
        OR: [
          { status: 'generation_queued' },
          { status: 'generation_claimed', promptLockExpiresAt: { lt: now } },
        ],
      },
      data: {
        status: 'generation_claimed',
        promptLockedAt: now,
        promptLockExpiresAt: nowPlus(LEASE_MS),
        promptWorkerId: claimId,
      },
    });
    if (result.count === 1) claimed.push({ id: subject.id, bookId: subject.bookId, variantCount: subject.promptRequestedVariantCount });
  }
  return { claimId, subjects: claimed };
}

/**
 * Move prepared prompts into the existing generation-batch action. Claims are
 * short-lived and recoverable, so a worker restart cannot strand a new subject
 * between prompt preparation and image generation.
 */
export async function processQueuedAutomaticGenerations() {
  const { claimId, subjects } = await claimAutomaticGenerationSubjects();
  const groups = groupAutomaticGenerationSubjects(subjects);
  let batchCount = 0;
  let queuedSubjectCount = 0;
  for (const group of groups) {
    const [first] = group;
    if (!first) continue;
    try {
      await createGenerationBatch(first.bookId, {
        subjectIds: group.map((subject) => subject.id),
        variantCount: first.variantCount,
        claimId,
        name: `Automatic generation · ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
      });
      batchCount += 1;
      queuedSubjectCount += group.length;
    } catch (error) {
      await prisma.kdpSubject.updateMany({
        where: { id: { in: group.map((subject) => subject.id) }, status: 'generation_claimed', promptWorkerId: claimId },
        data: { status: 'generation_queued', promptLockedAt: null, promptLockExpiresAt: null, promptWorkerId: null },
      });
      console.error('Automatic generation queue failed:', error instanceof Error ? error.message : error);
    }
  }
  return { batchCount, queuedSubjectCount };
}

export async function claimCandidate() {
  const now = new Date();
  const candidate = await prisma.kdpCandidate.findFirst({
    where: {
      OR: [
        { status: 'queued', availableAt: { lte: now } },
        { status: 'running', lockExpiresAt: { lt: now } },
      ],
      batch: { status: { in: ['queued', 'running'] }, book: { status: 'active' } },
    },
    orderBy: { createdAt: 'asc' },
    include: { subject: true, batch: true, batchSubject: true, attempts: { orderBy: { attemptNumber: 'desc' }, take: 1 } },
  });
  if (!candidate) return null;
  const claimed = await prisma.kdpCandidate.updateMany({
    where: { id: candidate.id, OR: [{ status: 'queued' }, { status: 'running', lockExpiresAt: { lt: now } }] },
    data: { status: 'running', lockedAt: now, lockExpiresAt: nowPlus(LEASE_MS), workerId: process.env.WORKER_ID || `kdp-worker-${process.pid}` },
  });
  if (claimed.count !== 1) return null;
  await prisma.kdpGenerationBatch.updateMany({ where: { id: candidate.batchId, status: 'queued' }, data: { status: 'running', startedAt: now } });
  return candidate;
}

async function refreshBatch(batchId: string) {
  const batch = await prisma.kdpGenerationBatch.findUnique({
    where: { id: batchId },
    include: { subjects: { include: { subject: { include: { finalSelection: { select: { id: true } } } }, candidates: { select: { status: true } } } } },
  });
  if (!batch) return;
  const candidates = batch.subjects.flatMap((subject) => subject.candidates);
  const pending = candidates.some((candidate) => ['queued', 'running'].includes(candidate.status));
  const successful = candidates.filter((candidate) => candidate.status === 'succeeded').length;
  const failed = candidates.filter((candidate) => candidate.status === 'failed').length;
  const batchStatus = batch.status === 'paused' || batch.status === 'cancelled'
    ? batch.status
    : pending ? 'running' : failed === 0 ? 'completed' : successful > 0 ? 'partial' : 'failed';

  await prisma.$transaction(async (tx) => {
    await tx.kdpGenerationBatch.update({ where: { id: batchId }, data: { status: batchStatus, completedCount: successful, failedCount: failed, completedAt: pending ? null : new Date() } });
    for (const batchSubject of batch.subjects) {
      const subjectSuccessful = batchSubject.candidates.filter((candidate) => candidate.status === 'succeeded').length;
      const subjectFailed = batchSubject.candidates.filter((candidate) => candidate.status === 'failed').length;
      const subjectPending = batchSubject.candidates.some((candidate) => ['queued', 'running'].includes(candidate.status));
      await tx.kdpBatchSubject.update({ where: { id: batchSubject.id }, data: { status: subjectPending ? 'running' : subjectFailed > 0 && subjectSuccessful === 0 ? 'failed' : subjectFailed > 0 ? 'partial' : 'completed', completedCount: subjectSuccessful, failedCount: subjectFailed } });
      await tx.kdpSubject.update({ where: { id: batchSubject.subjectId }, data: { status: subjectPending ? 'generating' : batchSubject.subject.finalSelection ? 'selected' : subjectSuccessful > 0 ? 'review' : 'needs_attention' } });
    }
    await tx.kdpBook.update({ where: { id: batch.bookId }, data: { lastActivityAt: new Date() } });
  });
}

export async function processCandidate(candidate: Awaited<ReturnType<typeof claimCandidate>>) {
  if (!candidate) return false;
  const candidateId = candidate.id;
  const candidateBookId = candidate.subject.bookId;
  const provider = createAiProvider();
  const attemptNumber = (candidate.attempts[0]?.attemptNumber || 0) + 1;
  const outputDirectory = candidateStoragePath(candidate.subject.bookId, candidate.batchId, candidate.subject.position, candidate.subject.slug, candidate.id);
  const outputPath = path.join(outputDirectory, `original-${attemptNumber}`);
  let attempt: { id: string } | null = null;

  async function cancelInterruptedWork() {
    await prisma.$transaction([
      ...(attempt ? [prisma.kdpGenerationAttempt.update({ where: { id: attempt.id }, data: { status: 'cancelled', finishedAt: new Date(), errorMessage: 'Book deletion started.' } })] : []),
      prisma.kdpCandidate.update({ where: { id: candidateId }, data: { status: 'cancelled', lockedAt: null, lockExpiresAt: null, workerId: null, errorMessage: 'Book deletion started.' } }),
    ]).catch(() => undefined);
  }

  async function bookIsActive() {
    const book = await prisma.kdpBook.findUnique({ where: { id: candidateBookId }, select: { status: true } });
    return book?.status === 'active';
  }

  try {
    attempt = await prisma.kdpGenerationAttempt.create({ data: { candidateId: candidate.id, attemptNumber, provider: provider.name, model: provider.model, status: 'running' } });
    const generated = await provider.generateImage(candidate.promptUsed);
    if (!(await bookIsActive())) {
      await removeStoragePath(outputDirectory).catch(() => undefined);
      await cancelInterruptedWork();
      return false;
    }
    const originalPath = `${outputPath}.${extensionFor(generated.contentType, generated.extension)}`;
    await writeStorageFile(originalPath, generated.buffer);
    const normalized = await normalizeImage(generated.buffer);
    const normalizedPath = path.join(outputDirectory, `normalized-${attemptNumber}.png`);
    await writeStorageFile(normalizedPath, normalized.buffer);
    if (!(await bookIsActive())) {
      await removeStoragePath(outputDirectory).catch(() => undefined);
      await cancelInterruptedWork();
      return false;
    }
    await prisma.$transaction([
      prisma.kdpGenerationAttempt.update({ where: { id: attempt.id }, data: { status: 'succeeded', provider: generated.provider, model: generated.model, requestId: generated.requestId, outputPath: originalPath, contentType: generated.contentType, width: normalized.width, height: normalized.height, bytes: generated.buffer.length, finishedAt: new Date() } }),
      prisma.kdpCandidate.update({ where: { id: candidate.id }, data: { status: 'succeeded', outputPath: originalPath, normalizedPath, contentType: generated.contentType, width: normalized.width, height: normalized.height, bytes: normalized.bytes, provider: generated.provider, model: generated.model, errorMessage: null, lockedAt: null, lockExpiresAt: null, workerId: null } }),
    ]);
  } catch (error) {
    const currentBook = await prisma.kdpBook.findUnique({ where: { id: candidate.subject.bookId }, select: { status: true } }).catch(() => null);
    if (!currentBook || currentBook.status !== 'active') {
      await removeStoragePath(outputDirectory).catch(() => undefined);
      await cancelInterruptedWork();
      return false;
    }
    const message = error instanceof Error ? error.message : 'Image generation failed.';
    const cycleAttempt = candidate.attemptCount + 1;
    const retry = cycleAttempt < MAX_AUTO_ATTEMPTS;
    await prisma.$transaction([
      ...(attempt ? [prisma.kdpGenerationAttempt.update({ where: { id: attempt.id }, data: { status: 'failed', errorMessage: message, finishedAt: new Date() } })] : []),
      prisma.kdpCandidate.update({ where: { id: candidate.id }, data: { status: retry ? 'queued' : 'failed', attemptCount: cycleAttempt, errorMessage: message, availableAt: retry ? nowPlus(2_000 * cycleAttempt) : new Date(), lockedAt: null, lockExpiresAt: null, workerId: null } }),
    ]);
  }
  await refreshBatch(candidate.batchId);
  return true;
}

export async function processQueuedCandidates() {
  const candidates = [];
  for (let index = 0; index < GENERATION_CONCURRENCY; index += 1) {
    const candidate = await claimCandidate();
    if (!candidate) break;
    candidates.push(candidate);
  }
  await Promise.all(candidates.map((candidate) => processCandidate(candidate)));
  return candidates.length;
}

export async function pauseBatch(batchId: string) {
  const batch = await prisma.kdpGenerationBatch.update({ where: { id: batchId }, data: { status: 'paused', pausedAt: new Date() } });
  return batch;
}

export async function resumeBatch(batchId: string) {
  const batch = await prisma.kdpGenerationBatch.update({ where: { id: batchId }, data: { status: 'running', pausedAt: null, startedAt: new Date() } });
  return batch;
}

export async function cancelBatch(batchId: string) {
  const batch = await prisma.$transaction(async (tx) => {
    const updated = await tx.kdpGenerationBatch.update({ where: { id: batchId }, data: { status: 'cancelled', completedAt: new Date(), errorMessage: 'Batch cancelled by user.' } });
    await tx.kdpCandidate.updateMany({ where: { batchId, status: { in: ['queued', 'running'] } }, data: { status: 'cancelled', lockedAt: null, lockExpiresAt: null, workerId: null } });
    return updated;
  });
  await refreshBatch(batchId);
  return batch;
}

export async function retryCandidate(candidateId: string) {
  const original = await prisma.kdpCandidate.findUnique({ where: { id: candidateId }, include: { subject: true, promptRevision: true } });
  if (!original) throw new Error('Candidate not found.');
  if (!['failed', 'succeeded'].includes(original.status)) throw new Error('Only failed or completed candidates can be retried.');
  const provider = createAiProvider();
  const batch = await prisma.$transaction(async (tx) => {
    const createdBatch = await tx.kdpGenerationBatch.create({ data: { bookId: original.subject.bookId, name: `Retry · ${original.subject.normalizedName}`, status: 'queued', variantCount: 1, provider: provider.name, model: provider.model, quality: process.env.OPENAI_OAUTH_IMAGE_QUALITY || 'low', subjectCount: 1, candidateCount: 1 } });
    const batchSubject = await tx.kdpBatchSubject.create({ data: { batchId: createdBatch.id, subjectId: original.subjectId, promptRevisionId: original.promptRevisionId, variantCount: 1 } });
    await tx.kdpCandidate.create({ data: { subjectId: original.subjectId, batchId: createdBatch.id, batchSubjectId: batchSubject.id, promptRevisionId: original.promptRevisionId, variantNumber: original.variantNumber, promptUsed: original.promptUsed, status: 'queued', availableAt: new Date() } });
    await tx.kdpSubject.update({ where: { id: original.subjectId }, data: { status: 'generating' } });
    return createdBatch;
  });
  return batch;
}

export async function getBatchDetail(batchId: string) {
  return prisma.kdpGenerationBatch.findUnique({ where: { id: batchId }, include: { subjects: { include: { subject: true, promptRevision: { include: { variants: { orderBy: { variantNumber: 'asc' } } } }, candidates: { orderBy: { variantNumber: 'asc' } } } } } });
}
