import sharp from 'sharp';
import { prisma } from './prisma';
import { createAiProvider } from './ai/openai-oauth';
import { GENERATION_CONCURRENCY, MAX_AUTO_ATTEMPTS, WORKER_ID } from './config';
import { coverStoragePath, readStorageObject, removeStorageObject, writeStorageFile } from './storage';

const LEASE_MS = 5 * 60 * 1000;
const COVER_CLAIM_PREFIX = 'cover:';

function coverWorkerId() {
  return `${COVER_CLAIM_PREFIX}${WORKER_ID}`;
}

function nowPlus(milliseconds: number) {
  return new Date(Date.now() + milliseconds);
}

export async function rasterizeCoverSourceSvg(svgBuffer: Buffer) {
  const normalized = await sharp(svgBuffer, { failOn: 'error' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();
  return { buffer: normalized, contentType: 'image/png' as const };
}

async function claimCover() {
  const now = new Date();
  const cover = await prisma.kdpCoverCandidate.findFirst({
    where: {
      OR: [
        { status: 'queued', availableAt: { lte: now } },
        { status: 'running', lockExpiresAt: { lt: now } },
      ],
      book: { status: 'active' },
    },
    orderBy: { createdAt: 'asc' },
    include: {
      book: { select: { id: true, status: true } },
      sourceCandidate: { select: { id: true, normalizedPath: true } },
    },
  });
  if (!cover) return null;
  const claimed = await prisma.kdpCoverCandidate.updateMany({
    where: {
      id: cover.id,
      OR: [
        { status: 'queued', availableAt: { lte: now } },
        { status: 'running', lockExpiresAt: { lt: now } },
      ],
    },
    data: {
      status: 'running',
      lockedAt: now,
      lockExpiresAt: nowPlus(LEASE_MS),
      workerId: coverWorkerId(),
    },
  });
  if (claimed.count !== 1) return null;
  return cover;
}

type ClaimedCover = NonNullable<Awaited<ReturnType<typeof claimCover>>>;

async function cancelInterruptedCover(coverId: string, attemptId?: string) {
  await prisma.$transaction([
    ...(attemptId ? [prisma.kdpCoverAttempt.update({ where: { id: attemptId }, data: { status: 'cancelled', finishedAt: new Date(), errorMessage: 'Book deletion started.' } })] : []),
    prisma.kdpCoverCandidate.update({
      where: { id: coverId },
      data: { status: 'cancelled', lockedAt: null, lockExpiresAt: null, workerId: null, errorMessage: 'Book deletion started.' },
    }),
  ]).catch(() => undefined);
}

async function processCover(cover: ClaimedCover) {
  const outputPath = coverStoragePath(cover.bookId, cover.id);
  let attemptId: string | undefined;
  let requestId: string | undefined;

  async function bookIsActive() {
    const book = await prisma.kdpBook.findUnique({ where: { id: cover.bookId }, select: { status: true } });
    return book?.status === 'active';
  }

  if (!(await bookIsActive())) {
    await cancelInterruptedCover(cover.id);
    return false;
  }

  const attemptNumber = cover.attemptCount + 1;
  const attempt = await prisma.kdpCoverAttempt.create({
    data: {
      coverId: cover.id,
      attemptNumber,
      provider: cover.provider,
      model: cover.model,
      status: 'running',
    },
  });
  attemptId = attempt.id;

  try {
    const sourcePath = cover.sourceCandidate.normalizedPath;
    if (!sourcePath) throw new Error('Source drawing is missing.');
    const source = await readStorageObject(sourcePath);
    const raster = await rasterizeCoverSourceSvg(source.buffer);
    const provider = createAiProvider({ model: cover.model });
    const generated = await provider.editImage({
      prompt: cover.promptUsed,
      image: { buffer: raster.buffer, contentType: 'image/png', filename: 'subject.png' },
    });
    requestId = generated.requestId;
    if (!(await bookIsActive())) {
      await cancelInterruptedCover(cover.id, attemptId);
      return false;
    }
    const meta = await sharp(generated.buffer).metadata();
    await writeStorageFile(outputPath, generated.buffer, generated.contentType);
    if (!(await bookIsActive())) {
      await removeStorageObject(outputPath).catch(() => undefined);
      await cancelInterruptedCover(cover.id, attemptId);
      return false;
    }
    await prisma.$transaction([
      prisma.kdpCoverAttempt.update({
        where: { id: attempt.id },
        data: {
          status: 'succeeded',
          provider: generated.provider,
          model: generated.model,
          requestId,
          outputPath,
          contentType: generated.contentType,
          width: meta.width || null,
          height: meta.height || null,
          bytes: generated.buffer.length,
          finishedAt: new Date(),
        },
      }),
      prisma.kdpCoverCandidate.update({
        where: { id: cover.id },
        data: {
          status: 'succeeded',
          outputPath,
          contentType: generated.contentType,
          width: meta.width || null,
          height: meta.height || null,
          bytes: generated.buffer.length,
          provider: generated.provider,
          model: generated.model,
          errorMessage: null,
          attemptCount: attemptNumber,
          lockedAt: null,
          lockExpiresAt: null,
          workerId: null,
        },
      }),
    ]);
  } catch (error) {
    if (!(await bookIsActive())) {
      await removeStorageObject(outputPath).catch(() => undefined);
      await cancelInterruptedCover(cover.id, attemptId);
      return false;
    }
    const message = error instanceof Error ? error.message : 'Cover generation failed.';
    const retry = attemptNumber < MAX_AUTO_ATTEMPTS;
    await prisma.$transaction([
      prisma.kdpCoverAttempt.update({
        where: { id: attempt.id },
        data: { status: 'failed', requestId, errorMessage: message, finishedAt: new Date() },
      }),
      prisma.kdpCoverCandidate.update({
        where: { id: cover.id },
        data: {
          status: retry ? 'queued' : 'failed',
          attemptCount: attemptNumber,
          errorMessage: message,
          availableAt: retry ? nowPlus(2_000 * attemptNumber) : new Date(),
          lockedAt: null,
          lockExpiresAt: null,
          workerId: null,
        },
      }),
    ]);
    console.error('KDP cover generation failed:', { coverId: cover.id, attemptNumber, requestId: requestId || null, message });
  }
  return true;
}

export async function processQueuedCovers() {
  const claimed: ClaimedCover[] = [];
  for (let index = 0; index < GENERATION_CONCURRENCY; index += 1) {
    const cover = await claimCover();
    if (!cover) break;
    claimed.push(cover);
  }
  await Promise.all(claimed.map((cover) => processCover(cover)));
  return claimed.length;
}
