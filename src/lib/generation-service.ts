import sharp from 'sharp';
import { prisma } from './prisma';
import { ApiError, activeBook, transaction, type Database } from './api';
import { MAX_AUTO_ATTEMPTS, GENERATION_CONCURRENCY, SVG_TRACE_INPUT_HEIGHT, SVG_TRACE_INPUT_WIDTH, WORKER_ID, clampVariantCount, resolveBookImageModels } from './config';
import { createAiProvider } from './ai/openai-oauth';
import { compileVariantPrompt, resolveCandidatePrompt } from './prompt-builder';
import { candidateStoragePath, joinStorageKey, removeStorageObject, removeStoragePrefix, stagingStoragePath, writeStorageFile } from './storage';
import { validateSvg } from './vectorizer';

const LEASE_MS = 5 * 60 * 1000;
const GENERATION_CLAIM_PREFIX = 'generation:';
const COLOR_CHANNEL_DELTA_THRESHOLD = 12;
const COLOR_PIXEL_RATIO_THRESHOLD = 0.01;
export const PENDING_CANDIDATE_STATUSES = ['queued', 'running', 'vectorization_queued', 'vectorizing'];
export const IMAGE_GENERATION_PENDING_STATUSES = ['queued', 'running'];

export function isImageGenerationPendingStatus(status: string) {
  return IMAGE_GENERATION_PENDING_STATUSES.includes(status);
}

function generationClaimWorkerId() {
  return `${GENERATION_CLAIM_PREFIX}${WORKER_ID}`;
}

function nowPlus(milliseconds: number) {
  return new Date(Date.now() + milliseconds);
}

export function buildCandidatePrompt(promptRevision: { canonicalPrompt: string; variantFormat: string }, variant: { prompt: string }) {
  return compileVariantPrompt(
    promptRevision.canonicalPrompt,
    variant.prompt,
    promptRevision.variantFormat === 'full' ? 'full' : 'delta',
  );
}

/**
 * Detect meaningful chroma in raw RGB/RGBA-like pixels. Anti-aliased
 * black-and-white line art may contain gray pixels, but should not contain a
 * material number of pixels whose RGB channels differ.
 */
export function hasSignificantColor(data: Uint8Array, channels: number, deltaThreshold = COLOR_CHANNEL_DELTA_THRESHOLD, ratioThreshold = COLOR_PIXEL_RATIO_THRESHOLD) {
  if (channels < 3 || data.length < channels) return false;
  const pixelCount = Math.floor(data.length / channels);
  let coloredPixels = 0;
  for (let offset = 0; offset < pixelCount * channels; offset += channels) {
    const red = data[offset] || 0;
    const green = data[offset + 1] || 0;
    const blue = data[offset + 2] || 0;
    if (Math.max(red, green, blue) - Math.min(red, green, blue) >= deltaThreshold) coloredPixels += 1;
  }
  return coloredPixels / pixelCount >= ratioThreshold;
}

async function generatedImageHasSignificantColor(buffer: Buffer) {
  const raw = await sharp(buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return hasSignificantColor(raw.data, raw.info.channels);
}

export async function normalizeImageForTracing(buffer: Buffer) {
  const normalized = await sharp(buffer)
    .flatten({ background: '#ffffff' })
    .resize({ width: SVG_TRACE_INPUT_WIDTH, height: SVG_TRACE_INPUT_HEIGHT, fit: 'contain', background: '#ffffff', withoutEnlargement: true })
    .toColourspace('srgb')
    .removeAlpha()
    .withMetadata({ density: 300 })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { buffer: normalized.data, width: normalized.info.width, height: normalized.info.height, bytes: normalized.info.size };
}

export async function createGenerationBatch(bookId: string, input: { subjectIds?: string[]; variantCount?: number; name?: string; quality?: string; claimId?: string }, db: Database = prisma) {
  const book = await db.kdpBook.findUnique({ where: { id: bookId }, select: { id: true, title: true, status: true, defaultVariantCount: true, imageModels: true } });
  if (!book) throw new Error('Book not found.');
  if (book.status !== 'active') throw new Error('This book is not available for new image generation.');
  const variantCount = clampVariantCount(input.variantCount, book.defaultVariantCount);
  const imageModels = resolveBookImageModels(book.imageModels);
  const where = {
    bookId,
    ...(input.subjectIds?.length ? { id: { in: input.subjectIds } } : {}),
    ...(input.claimId ? { status: 'generation_claimed', promptWorkerId: input.claimId } : {}),
  };
  const subjects = await db.kdpSubject.findMany({
    where,
    orderBy: { position: 'asc' },
    include: { currentPromptRevision: { include: { variants: { orderBy: { variantNumber: 'asc' } } } } },
  });
  if (!subjects.length) throw new Error('No subjects were selected.');
  if (!input.claimId && subjects.some((subject) => ['prompt_queued', 'prompt_running', 'generation_queued', 'generation_claimed'].includes(subject.status))) throw new ApiError(409, 'SUBJECT_IN_PROGRESS', 'Some selected subjects are still preparing their first images. Wait for them to finish.');
  const missingPrompts = subjects.filter((subject) => !subject.currentPromptRevision || subject.currentPromptRevision.status !== 'approved' || subject.currentPromptRevision.variants.length < variantCount);
  if (missingPrompts.length) throw new Error(`Approve a prompt with ${variantCount} variants for: ${missingPrompts.map((subject) => subject.normalizedName).join(', ')}`);

  const provider = createAiProvider();
  const batch = await transaction(db, async (tx) => {
    const created = await tx.kdpGenerationBatch.create({
      data: {
        bookId,
        name: input.name?.trim() || `Generation · ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
        variantCount,
        provider: provider.name,
        model: imageModels.length === 1 ? imageModels[0] : null,
        imageModels,
        quality: input.quality || process.env.OPENAI_OAUTH_IMAGE_QUALITY || 'low',
        subjectCount: subjects.length,
        candidateCount: subjects.length * variantCount * imageModels.length,
      },
    });
    for (const subject of subjects) {
      const promptRevision = subject.currentPromptRevision as NonNullable<typeof subject.currentPromptRevision>;
      const batchSubject = await tx.kdpBatchSubject.create({ data: { batchId: created.id, subjectId: subject.id, promptRevisionId: promptRevision.id, variantCount } });
      await tx.kdpCandidate.createMany({
        data: imageModels.flatMap((model) => promptRevision.variants.slice(0, variantCount).map((variant) => ({
          subjectId: subject.id,
          batchId: created.id,
          batchSubjectId: batchSubject.id,
          promptRevisionId: promptRevision.id,
          variantNumber: variant.variantNumber,
          provider: provider.name,
          model,
          promptUsed: buildCandidatePrompt(promptRevision, variant),
          status: 'queued',
          availableAt: new Date(),
        }))),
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
 * Keep automatic generation batches subject-scoped. A batch may contain the
 * variants for one subject, but automatic work must not combine subjects
 * before the current subject's image work has finished.
 */
export function groupAutomaticGenerationSubjects(subjects: AutomaticGenerationSubject[]) {
  return subjects.map((subject) => [subject]);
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
    take: 1,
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
  const attemptedSubjectCount = subjects.length;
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
  return { batchCount, queuedSubjectCount, attemptedSubjectCount };
}

/**
 * Return the oldest subject that still has generation or vectorization work.
 * The worker uses this as a subject-level gate: a newer subject must not enter
 * prompt preparation while this subject still has pending candidates.
 */
export async function getOldestPendingSubject() {
  const candidate = await prisma.kdpCandidate.findFirst({
    where: {
      status: { in: IMAGE_GENERATION_PENDING_STATUSES },
      batch: { status: { in: ['queued', 'running'] }, book: { status: 'active' } },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { subjectId: true },
  });
  return candidate?.subjectId || null;
}

export async function claimCandidate(subjectId?: string) {
  const now = new Date();
  const candidate = await prisma.kdpCandidate.findFirst({
    where: {
      ...(subjectId ? { subjectId } : {}),
      OR: [
        { status: 'queued', availableAt: { lte: now } },
        { status: 'running', lockExpiresAt: { lt: now } },
      ],
      batch: { status: { in: ['queued', 'running'] }, book: { status: 'active' } },
    },
    orderBy: { createdAt: 'asc' },
    include: {
      subject: true,
      batch: true,
      batchSubject: true,
      promptRevision: { include: { variants: { orderBy: { variantNumber: 'asc' } } } },
      attempts: { orderBy: { attemptNumber: 'desc' }, take: 1 },
    },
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

export async function refreshBatch(batchId: string) {
  const batch = await prisma.kdpGenerationBatch.findUnique({
    where: { id: batchId },
    include: { subjects: { include: { subject: { include: { finalSelection: { select: { id: true } } } }, candidates: { select: { status: true } } } } },
  });
  if (!batch) return;
  const candidates = batch.subjects.flatMap((subject) => subject.candidates);
  const pending = candidates.some((candidate) => PENDING_CANDIDATE_STATUSES.includes(candidate.status));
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
      const subjectPending = batchSubject.candidates.some((candidate) => PENDING_CANDIDATE_STATUSES.includes(candidate.status));
      const subjectVectorizing = batchSubject.candidates.some((candidate) => ['vectorization_queued', 'vectorizing'].includes(candidate.status));
      await tx.kdpBatchSubject.update({ where: { id: batchSubject.id }, data: { status: subjectPending ? 'running' : subjectFailed > 0 && subjectSuccessful === 0 ? 'failed' : subjectFailed > 0 ? 'partial' : 'completed', completedCount: subjectSuccessful, failedCount: subjectFailed } });
      await tx.kdpSubject.update({ where: { id: batchSubject.subjectId }, data: { status: subjectVectorizing ? 'vectorizing' : subjectPending ? 'generating' : batchSubject.subject.finalSelection ? 'selected' : subjectSuccessful > 0 ? 'review' : 'needs_attention' } });
    }
    await tx.kdpBook.update({ where: { id: batch.bookId }, data: { lastActivityAt: new Date() } });
  });
}

export async function processCandidate(candidate: Awaited<ReturnType<typeof claimCandidate>>) {
  if (!candidate) return false;
  const candidateId = candidate.id;
  const candidateBookId = candidate.subject.bookId;
  const provider = createAiProvider({ model: candidate.model || candidate.batch.model, quality: candidate.batch.quality });
  const effectivePrompt = resolveCandidatePrompt(candidate);
  const attemptNumber = (candidate.attempts[0]?.attemptNumber || 0) + 1;
  const outputDirectory = candidateStoragePath(candidate.subject.bookId, candidate.batchId, candidate.subject.position, candidate.subject.slug, candidate.id);
  let attempt: { id: string } | null = null;
  let requestId: string | undefined;
  let stagingPath: string | null = null;

  async function cancelInterruptedWork() {
    await prisma.$transaction([
      ...(attempt ? [prisma.kdpGenerationAttempt.update({ where: { id: attempt.id }, data: { status: 'cancelled', finishedAt: new Date(), errorMessage: 'Book deletion started.' } })] : []),
      prisma.kdpCandidate.update({ where: { id: candidateId }, data: { status: 'cancelled', lockedAt: null, lockExpiresAt: null, workerId: null, vectorizationInputPath: null, vectorizationAvailableAt: null, vectorizationLockedAt: null, vectorizationLockExpiresAt: null, vectorizationWorkerId: null, errorMessage: 'Book deletion started.' } }),
    ]).catch(() => undefined);
  }

  async function bookIsActive() {
    const book = await prisma.kdpBook.findUnique({ where: { id: candidateBookId }, select: { status: true } });
    return book?.status === 'active';
  }

  try {
    attempt = await prisma.kdpGenerationAttempt.create({ data: { candidateId: candidate.id, attemptNumber, provider: provider.name, model: provider.model, status: 'running' } });
    // Pin legacy queued candidates before the first attempt as well, including failures.
    if (!candidate.model) {
      await prisma.kdpCandidate.update({ where: { id: candidate.id }, data: { provider: provider.name, model: provider.model } });
    }
    // Queued candidates created before the compiler may still contain only a
    // variant delta. Upgrade that not-yet-generated record before sending so
    // promptUsed remains the exact audit snapshot of the actual request.
    if (effectivePrompt !== candidate.promptUsed.trim()) {
      await prisma.kdpCandidate.update({ where: { id: candidate.id }, data: { promptUsed: effectivePrompt } });
    }
    const generated = await provider.generateImage(effectivePrompt);
    requestId = generated.requestId;
    if (await generatedImageHasSignificantColor(generated.buffer)) {
      throw new Error('Generated image failed the black-and-white line-art check: significant color detected.');
    }
    if (!(await bookIsActive())) {
      await removeStoragePrefix(outputDirectory).catch(() => undefined);
      await cancelInterruptedWork();
      return false;
    }

    if (generated.contentType === 'image/svg+xml' || generated.extension === 'svg') {
      const vectorized = await validateSvg(generated.buffer);
      const normalizedPath = joinStorageKey(outputDirectory, `normalized-${attemptNumber}.svg`);
      await writeStorageFile(normalizedPath, vectorized.buffer, vectorized.contentType);
      if (!(await bookIsActive())) {
        await removeStoragePrefix(outputDirectory).catch(() => undefined);
        await cancelInterruptedWork();
        return false;
      }
      await prisma.$transaction([
        prisma.kdpGenerationAttempt.update({ where: { id: attempt.id }, data: { status: 'succeeded', provider: generated.provider, model: generated.model, requestId: generated.requestId, outputPath: null, contentType: vectorized.contentType, width: vectorized.width, height: vectorized.height, bytes: vectorized.bytes, finishedAt: new Date() } }),
        prisma.kdpCandidate.update({ where: { id: candidate.id }, data: { status: 'succeeded', outputPath: null, normalizedPath, contentType: vectorized.contentType, width: vectorized.width, height: vectorized.height, bytes: vectorized.bytes, provider: generated.provider, model: generated.model, errorMessage: null, lockedAt: null, lockExpiresAt: null, workerId: null, vectorizationInputPath: null, vectorizationAvailableAt: null, vectorizationLockedAt: null, vectorizationLockExpiresAt: null, vectorizationWorkerId: null, vectorizationError: null } }),
      ]);
    } else {
      const normalized = await normalizeImageForTracing(generated.buffer);
      stagingPath = stagingStoragePath(candidate.subject.bookId, candidate.batchId, candidate.id, 'png');
      await writeStorageFile(stagingPath, normalized.buffer, 'image/png');
      if (!(await bookIsActive())) {
        await removeStorageObject(stagingPath).catch(() => undefined);
        await cancelInterruptedWork();
        return false;
      }
      await prisma.$transaction([
        prisma.kdpGenerationAttempt.update({ where: { id: attempt.id }, data: { status: 'succeeded', provider: generated.provider, model: generated.model, requestId: generated.requestId, outputPath: null, contentType: generated.contentType, width: normalized.width, height: normalized.height, bytes: generated.buffer.length, finishedAt: new Date() } }),
        prisma.kdpCandidate.update({ where: { id: candidate.id }, data: { status: 'vectorization_queued', outputPath: null, normalizedPath: null, contentType: null, width: null, height: null, bytes: null, provider: generated.provider, model: generated.model, errorMessage: null, lockedAt: null, lockExpiresAt: null, workerId: null, vectorizationInputPath: stagingPath, vectorizationAttemptCount: 0, vectorizationAvailableAt: new Date(), vectorizationLockedAt: null, vectorizationLockExpiresAt: null, vectorizationWorkerId: null, vectorizationError: null } }),
      ]);
    }
  } catch (error) {
    const currentBook = await prisma.kdpBook.findUnique({ where: { id: candidate.subject.bookId }, select: { status: true } }).catch(() => null);
    if (!currentBook || currentBook.status !== 'active') {
      if (stagingPath) await removeStorageObject(stagingPath).catch(() => undefined);
      await removeStoragePrefix(outputDirectory).catch(() => undefined);
      await cancelInterruptedWork();
      return false;
    }
    const message = error instanceof Error ? error.message : 'Image generation failed.';
    const cycleAttempt = candidate.attemptCount + 1;
    const retry = cycleAttempt < MAX_AUTO_ATTEMPTS;
    await prisma.$transaction([
      ...(attempt ? [prisma.kdpGenerationAttempt.update({ where: { id: attempt.id }, data: { status: 'failed', requestId, errorMessage: message, finishedAt: new Date() } })] : []),
      prisma.kdpCandidate.update({ where: { id: candidate.id }, data: { status: retry ? 'queued' : 'failed', attemptCount: cycleAttempt, errorMessage: message, availableAt: retry ? nowPlus(2_000 * cycleAttempt) : new Date(), lockedAt: null, lockExpiresAt: null, workerId: null, vectorizationInputPath: null, vectorizationAvailableAt: null, vectorizationLockedAt: null, vectorizationLockExpiresAt: null, vectorizationWorkerId: null } }),
    ]);
    if (stagingPath) await removeStorageObject(stagingPath).catch(() => undefined);
    console.error('KDP image generation failed:', { candidateId, attemptNumber, requestId: requestId || null, message });
  }
  await refreshBatch(candidate.batchId);
  return true;
}

export async function processQueuedCandidates() {
  const subjectId = await getOldestPendingSubject();
  if (!subjectId) return 0;
  return processQueuedCandidatesForSubject(subjectId);
}

/**
 * Process only one subject per worker iteration. Variants and other pending
 * candidates for that subject may still use the configured generation
 * concurrency, but no candidate from another subject can be claimed until
 * this subject is done.
 */
export async function processQueuedCandidatesForSubject(subjectId: string) {
  const candidates = [];
  for (let index = 0; index < GENERATION_CONCURRENCY; index += 1) {
    const candidate = await claimCandidate(subjectId);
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
  const pendingCandidates = await prisma.kdpCandidate.findMany({
    where: { batchId, status: { in: PENDING_CANDIDATE_STATUSES } },
    select: { id: true, vectorizationInputPath: true },
  });
  const batch = await prisma.$transaction(async (tx) => {
    const updated = await tx.kdpGenerationBatch.update({ where: { id: batchId }, data: { status: 'cancelled', completedAt: new Date(), errorMessage: 'Batch cancelled by user.' } });
    await tx.kdpCandidate.updateMany({ where: { batchId, status: { in: PENDING_CANDIDATE_STATUSES } }, data: { status: 'cancelled', lockedAt: null, lockExpiresAt: null, workerId: null, vectorizationInputPath: null, vectorizationAvailableAt: null, vectorizationLockedAt: null, vectorizationLockExpiresAt: null, vectorizationWorkerId: null, vectorizationError: 'Batch cancelled by user.' } });
    const candidateIds = pendingCandidates.map((candidate) => candidate.id);
    if (candidateIds.length) await tx.kdpVectorizationAttempt.updateMany({ where: { candidateId: { in: candidateIds }, status: 'running' }, data: { status: 'cancelled', finishedAt: new Date(), errorMessage: 'Batch cancelled by user.' } });
    return updated;
  });
  await Promise.all(pendingCandidates.flatMap((candidate) => candidate.vectorizationInputPath ? [removeStorageObject(candidate.vectorizationInputPath).catch(() => undefined)] : []));
  await refreshBatch(batchId);
  return batch;
}

export async function retryCandidate(candidateId: string, db: Database = prisma) {
  const original = await db.kdpCandidate.findUnique({ where: { id: candidateId }, include: { subject: true, batch: true, promptRevision: { include: { variants: { orderBy: { variantNumber: 'asc' } } } } } });
  if (!original) throw new Error('Candidate not found.');
  if (!['failed', 'succeeded'].includes(original.status)) throw new Error('Only failed or completed candidates can be retried.');
  await activeBook(db, original.subject.bookId, true);
  const provider = createAiProvider({ model: original.model || original.batch.model, quality: original.batch.quality });
  const batch = await transaction(db, async (tx) => {
    const createdBatch = await tx.kdpGenerationBatch.create({ data: { bookId: original.subject.bookId, name: `Retry · ${original.subject.normalizedName}`, status: 'queued', variantCount: 1, provider: provider.name, model: provider.model, imageModels: provider.model ? [provider.model] : [], quality: original.batch.quality || process.env.OPENAI_OAUTH_IMAGE_QUALITY || 'low', subjectCount: 1, candidateCount: 1 } });
    const batchSubject = await tx.kdpBatchSubject.create({ data: { batchId: createdBatch.id, subjectId: original.subjectId, promptRevisionId: original.promptRevisionId, variantCount: 1 } });
    const candidate = await tx.kdpCandidate.create({ data: { subjectId: original.subjectId, batchId: createdBatch.id, batchSubjectId: batchSubject.id, promptRevisionId: original.promptRevisionId, variantNumber: original.variantNumber, promptUsed: resolveCandidatePrompt(original), provider: provider.name, model: provider.model, status: 'queued', availableAt: new Date() } });
    await tx.kdpSubject.update({ where: { id: original.subjectId }, data: { status: 'generating' } });
    return { sourceCandidateId: candidateId, batchId: createdBatch.id, candidateId: candidate.id };
  });
  return batch;
}

export async function getBatchDetail(batchId: string) {
  return prisma.kdpGenerationBatch.findUnique({ where: { id: batchId }, include: { subjects: { include: { subject: true, promptRevision: { include: { variants: { orderBy: { variantNumber: 'asc' } } } }, candidates: { orderBy: { variantNumber: 'asc' } } } } } });
}
