import { MAX_VECTORIZATION_ATTEMPTS, SVG_TRACE_CONCURRENCY, WORKER_ID } from './config';
import { prisma } from './prisma';
import { candidateStoragePath, joinStorageKey, readStorageFile, removeStorageObject, writeStorageFile } from './storage';
import { createImageVectorizer } from './vectorizer';
import { refreshBatch } from './generation-service';

const LEASE_MS = 5 * 60 * 1000;
const VECTORIZE_CLAIM_PREFIX = 'vectorization:';

function vectorizationWorkerId() {
  return `${VECTORIZE_CLAIM_PREFIX}${WORKER_ID}`;
}

function nowPlus(milliseconds: number) {
  return new Date(Date.now() + milliseconds);
}

async function claimVectorizationCandidate(subjectId?: string) {
  const now = new Date();
  const candidate = await prisma.kdpCandidate.findFirst({
    where: {
      ...(subjectId ? { subjectId } : {}),
      vectorizationInputPath: { not: null },
      OR: [
        { status: 'vectorization_queued', vectorizationAvailableAt: { lte: now } },
        { status: 'vectorizing', vectorizationLockExpiresAt: { lt: now } },
      ],
      batch: { status: { in: ['queued', 'running'] }, book: { status: 'active' } },
    },
    orderBy: { createdAt: 'asc' },
    include: { subject: true, batch: true },
  });
  if (!candidate || !candidate.vectorizationInputPath) return null;

  const claimId = vectorizationWorkerId();
  const claimed = await prisma.kdpCandidate.updateMany({
    where: {
      id: candidate.id,
      vectorizationInputPath: { not: null },
      OR: [
        { status: 'vectorization_queued', vectorizationAvailableAt: { lte: now } },
        { status: 'vectorizing', vectorizationLockExpiresAt: { lt: now } },
      ],
    },
    data: {
      status: 'vectorizing',
      vectorizationLockedAt: now,
      vectorizationLockExpiresAt: nowPlus(LEASE_MS),
      vectorizationWorkerId: claimId,
    },
  });
  if (claimed.count !== 1) return null;
  const inputPath = candidate.vectorizationInputPath;
  if (!inputPath) return null;

  const attempt = await prisma.$transaction(async (tx) => {
    const running = await tx.kdpVectorizationAttempt.findFirst({ where: { candidateId: candidate.id, status: 'running' }, orderBy: { attemptNumber: 'desc' } });
    if (running) return running;
    const created = await tx.kdpVectorizationAttempt.create({
      data: {
        candidateId: candidate.id,
        attemptNumber: candidate.vectorizationAttemptCount + 1,
        service: 'svg-tracer',
        status: 'running',
        inputPath,
      },
    });
    await tx.kdpCandidate.update({ where: { id: candidate.id }, data: { vectorizationAttemptCount: created.attemptNumber } });
    return created;
  });

  return { candidate, attempt };
}

type ClaimedVectorization = NonNullable<Awaited<ReturnType<typeof claimVectorizationCandidate>>>;

async function processVectorization(claimed: ClaimedVectorization) {
  const { candidate, attempt } = claimed;
  const inputPath = candidate.vectorizationInputPath;
  if (!inputPath) return false;
  const outputPath = joinStorageKey(
    candidateStoragePath(candidate.subject.bookId, candidate.batchId, candidate.subject.position, candidate.subject.slug, candidate.id),
    `normalized-${attempt.attemptNumber}.svg`,
  );
  let outputUploaded = false;

  async function bookIsActive() {
    const book = await prisma.kdpBook.findUnique({ where: { id: candidate.subject.bookId }, select: { status: true } });
    return book?.status === 'active';
  }

  async function cancelInterruptedWork() {
    await prisma.$transaction([
      prisma.kdpVectorizationAttempt.update({ where: { id: attempt.id }, data: { status: 'cancelled', finishedAt: new Date(), errorMessage: 'Book deletion started.' } }),
      prisma.kdpCandidate.update({ where: { id: candidate.id }, data: { status: 'cancelled', vectorizationInputPath: null, vectorizationAvailableAt: null, vectorizationLockedAt: null, vectorizationLockExpiresAt: null, vectorizationWorkerId: null, vectorizationError: 'Book deletion started.' } }),
    ]).catch(() => undefined);
  }

  try {
    if (!(await bookIsActive())) {
      await removeStorageObject(inputPath).catch(() => undefined);
      await cancelInterruptedWork();
      return false;
    }

    const source = await readStorageFile(inputPath);
    const vectorized = await createImageVectorizer().vectorize({ buffer: source, contentType: 'image/png', extension: 'png', fileName: 'input.png' });
    if (!(await bookIsActive())) {
      await removeStorageObject(inputPath).catch(() => undefined);
      await cancelInterruptedWork();
      return false;
    }

    await writeStorageFile(outputPath, vectorized.buffer, vectorized.contentType);
    outputUploaded = true;
    if (!(await bookIsActive())) {
      await removeStorageObject(outputPath).catch(() => undefined);
      await removeStorageObject(inputPath).catch(() => undefined);
      await cancelInterruptedWork();
      return false;
    }

    await prisma.$transaction([
      prisma.kdpVectorizationAttempt.update({ where: { id: attempt.id }, data: { status: 'succeeded', service: vectorized.service, outputPath, contentType: vectorized.contentType, width: vectorized.width, height: vectorized.height, bytes: vectorized.bytes, requestId: vectorized.requestId, finishedAt: new Date(), errorMessage: null } }),
      prisma.kdpCandidate.update({ where: { id: candidate.id }, data: { status: 'succeeded', normalizedPath: outputPath, outputPath: null, contentType: vectorized.contentType, width: vectorized.width, height: vectorized.height, bytes: vectorized.bytes, errorMessage: null, vectorizationInputPath: null, vectorizationAvailableAt: null, vectorizationLockedAt: null, vectorizationLockExpiresAt: null, vectorizationWorkerId: null, vectorizationError: null } }),
    ]);
    await removeStorageObject(inputPath).catch((error) => console.error('SVG staging cleanup failed:', error instanceof Error ? error.message : error));
  } catch (error) {
    const currentBook = await prisma.kdpBook.findUnique({ where: { id: candidate.subject.bookId }, select: { status: true } }).catch(() => null);
    if (!currentBook || currentBook.status !== 'active') {
      if (outputUploaded) await removeStorageObject(outputPath).catch(() => undefined);
      await removeStorageObject(inputPath).catch(() => undefined);
      await cancelInterruptedWork();
      return false;
    }

    if (outputUploaded) await removeStorageObject(outputPath).catch(() => undefined);
    const message = error instanceof Error ? error.message : 'SVG vectorization failed.';
    const retry = attempt.attemptNumber < MAX_VECTORIZATION_ATTEMPTS;
    await prisma.$transaction([
      prisma.kdpVectorizationAttempt.update({ where: { id: attempt.id }, data: { status: 'failed', service: 'svg-tracer', outputPath: null, errorMessage: message, finishedAt: new Date() } }),
      prisma.kdpCandidate.update({ where: { id: candidate.id }, data: { status: retry ? 'vectorization_queued' : 'failed', vectorizationAvailableAt: retry ? nowPlus(2_000 * attempt.attemptNumber) : new Date(), vectorizationLockedAt: null, vectorizationLockExpiresAt: null, vectorizationWorkerId: null, vectorizationInputPath: retry ? inputPath : null, vectorizationError: message, errorMessage: retry ? null : message } }),
    ]);
    if (!retry) await removeStorageObject(inputPath).catch(() => undefined);
    console.error('KDP SVG vectorization failed:', { candidateId: candidate.id, attemptNumber: attempt.attemptNumber, message });
  }

  await refreshBatch(candidate.batchId);
  return true;
}

export async function processQueuedVectorizations() {
  return processQueuedVectorizationsForSubject();
}

/**
 * Process vectorization work for one subject only. This keeps the subject gate
 * intact after raster generation has completed but before the final SVG is
 * available for review.
 */
export async function processQueuedVectorizationsForSubject(subjectId?: string) {
  const claimed: ClaimedVectorization[] = [];
  for (let index = 0; index < SVG_TRACE_CONCURRENCY; index += 1) {
    const candidate = await claimVectorizationCandidate(subjectId);
    if (!candidate) break;
    claimed.push(candidate);
  }
  await Promise.all(claimed.map((candidate) => processVectorization(candidate)));
  return claimed.length;
}
