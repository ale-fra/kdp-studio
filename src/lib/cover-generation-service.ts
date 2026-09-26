import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { prisma } from './prisma';
import { createAiProvider } from './ai/openai-oauth';
import { GENERATION_CONCURRENCY, MAX_AUTO_ATTEMPTS, WORKER_ID } from './config';
import { coverStoragePath, readStorageObject, removeStorageObject, writeStorageFile } from './storage';
import { jsonValue } from './api';
import { digest } from './cover-workflow';
import { coverCanvas, type CoverSnapshot } from './cover-design';
import { renderSeriesCover } from './cover-renderer';
import type { GeneratedImage } from './ai/types';

const LEASE_MS = 5 * 60 * 1000;
const COVER_CLAIM_PREFIX = 'cover:';

function coverWorkerId() {
  return `${COVER_CLAIM_PREFIX}${WORKER_ID}:${randomUUID()}`;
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

async function claimCover(bookId?: string) {
  const now = new Date();
  const cover = await prisma.kdpCoverCandidate.findFirst({
    where: {
      ...(bookId ? { bookId } : {}),
      OR: [
        { status: { in: ['queued', 'queued_v2'] }, availableAt: { lte: now } },
        { status: { in: ['running', 'running_v2'] }, lockExpiresAt: { lt: now } },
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
  const owner = coverWorkerId();
  const claimed = await prisma.kdpCoverCandidate.updateMany({
    where: {
      id: cover.id,
      book: { status: 'active' },
      OR: [
        { status: { in: ['queued', 'queued_v2'] }, availableAt: { lte: now } },
        { status: { in: ['running', 'running_v2'] }, lockExpiresAt: { lt: now } },
      ],
    },
    data: {
      status: cover.inputSnapshot ? 'running_v2' : 'running',
      lockedAt: now,
      lockExpiresAt: nowPlus(LEASE_MS),
      workerId: owner,
    },
  });
  if (claimed.count !== 1) return null;
  return { ...cover, status: cover.inputSnapshot ? 'running_v2' : 'running', workerId: owner };
}

type ClaimedCover = NonNullable<Awaited<ReturnType<typeof claimCover>>>;

async function cancelInterruptedCover(cover: ClaimedCover, attemptId?: string) {
  await prisma.$transaction(async (tx) => {
    const cancelled = await tx.kdpCoverCandidate.updateMany({
      where: { id: cover.id, status: cover.status, workerId: cover.workerId },
      data: { status: 'cancelled', lockedAt: null, lockExpiresAt: null, workerId: null, errorMessage: 'Book deletion started.' },
    });
    if (cancelled.count && attemptId) await tx.kdpCoverAttempt.updateMany({ where: { id: attemptId }, data: { status: 'cancelled', finishedAt: new Date(), errorMessage: 'Book deletion started.' } });
  }).catch(() => undefined);
}

async function processCover(cover: ClaimedCover) {
  const rootPath = coverStoragePath(cover.bookId, cover.id).replace(/\.png$/, '');
  const outputPath = `${rootPath}/${randomUUID()}.png`;
  const ownership = { id: cover.id, status: cover.status, workerId: cover.workerId };
  let artworkPath = cover.artworkPath;
  let renderedSvgPath: string | null = null;
  let requestId: string | undefined;
  const removeRender = () => Promise.all([outputPath, renderedSvgPath].filter((key): key is string => Boolean(key)).map((key) => removeStorageObject(key).catch(() => undefined)));

  async function bookIsActive() {
    const book = await prisma.kdpBook.findUnique({ where: { id: cover.bookId }, select: { status: true } });
    return book?.status === 'active';
  }

  if (!(await bookIsActive())) {
    await cancelInterruptedCover(cover);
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
  const heartbeat = setInterval(() => { void prisma.kdpCoverCandidate.updateMany({ where: ownership, data: { lockExpiresAt: nowPlus(LEASE_MS) } }).catch(() => undefined); }, 30_000);
  try {
    const snapshot = cover.inputSnapshot as unknown as CoverSnapshot | null;
    const provider = createAiProvider({ model: cover.model, quality: snapshot?.design.settings.quality });
    const priorMetadata = (cover.outputMetadata || {}) as Record<string, unknown>;
    const generated: GeneratedImage = cover.artworkPath ? { ...(await readStorageObject(cover.artworkPath)), extension: 'png', contentType: 'image/png', provider: cover.provider || provider.name, model: cover.model || provider.model || '', requestId: priorMetadata.requestId as string | undefined, reportedModel: priorMetadata.reportedModel as string | undefined, reportedQuality: priorMetadata.reportedQuality as string | undefined } : await (async () => {
      if (snapshot) {
        if (snapshot.version !== 1 || !snapshot.inputs.some((a) => a.role === 'reference')) throw new Error('Cover reference snapshot is missing. Prepare a new cover.');
        const images = await Promise.all(snapshot.inputs.map(async (asset) => {
          const stored = await readStorageObject(asset.path);
          if (digest(stored.buffer) !== asset.sha256) throw new Error('A saved cover input changed. Restore the original snapshot before retrying.');
          return { ...asset, buffer: stored.buffer, filename: `${asset.role}-${asset.id}.png` };
        }));
        const source = images.find((a) => a.role === 'subject');
        if (!source) throw new Error('Source drawing snapshot is missing.');
        return provider.editImage({ prompt: cover.promptUsed, image: source, references: images.filter((a) => a.role === 'reference'), size: snapshot.requestedSize, quality: snapshot.design.settings.quality });
      }
      // Historical queued covers retain their original subject-only request.
      const sourcePath = cover.sourceCandidate.normalizedPath;
      if (!sourcePath) throw new Error('Source drawing is missing.');
      const source = await readStorageObject(sourcePath);
      const raster = await rasterizeCoverSourceSvg(source.buffer);
      return provider.editImage({ prompt: cover.promptUsed, image: { buffer: raster.buffer, contentType: 'image/png', filename: 'subject.png' } });
    })();
    requestId = generated.requestId;
    if (!(await bookIsActive())) {
      await cancelInterruptedCover(cover, attempt.id);
      return false;
    }
    const returned = await sharp(generated.buffer).metadata();
    artworkPath ||= `${rootPath}/${randomUUID()}-artwork.png`;
    const providerMetadata = { requestId, requestedModel: cover.model, requestedQuality: snapshot?.design.settings.quality, reportedModel: generated.reportedModel, reportedQuality: generated.reportedQuality };
    if (!cover.artworkPath) {
      await writeStorageFile(artworkPath, await sharp(generated.buffer).png().toBuffer(), 'image/png');
      const pinned = await prisma.kdpCoverCandidate.updateMany({ where: { ...ownership, book: { status: 'active' } }, data: { artworkPath, outputMetadata: jsonValue(providerMetadata) } });
      if (!pinned.count) { await removeStorageObject(artworkPath); return false; }
    }
    const canvas = snapshot ? coverCanvas(snapshot.geometry) : null;
    const series = snapshot?.design.settings.mode === 'series' ? await renderSeriesCover(generated.buffer, snapshot.geometry, snapshot.design) : null;
    const output = series ? series.png : canvas ? await sharp(generated.buffer).resize(canvas.width, canvas.height, { fit: 'contain', background: snapshot!.design.layout.background }).withMetadata({ density: 300 }).png().toBuffer() : await sharp(generated.buffer).png().toBuffer();
    const meta = await sharp(output).metadata();
    const warnings: string[] = [];
    if (snapshot && `${returned.width}x${returned.height}` !== snapshot.requestedSize) warnings.push(`Requested ${snapshot.requestedSize}; provider returned ${returned.width}x${returned.height}. The export fits it proportionally without cropping.`);
    const owned = await prisma.kdpCoverCandidate.count({ where: ownership });
    if (!owned) return false;
    renderedSvgPath = series ? outputPath.replace(/\.png$/, '.svg') : null;
    if (series && renderedSvgPath) await writeStorageFile(renderedSvgPath, series.svg, 'image/svg+xml');
    await writeStorageFile(outputPath, output, 'image/png');
    if (!(await bookIsActive())) {
      await removeRender();
      if (artworkPath) await removeStorageObject(artworkPath).catch(() => undefined);
      await cancelInterruptedCover(cover, attempt.id);
      return false;
    }
    const saved = await prisma.$transaction(async (tx) => {
      const completed = await tx.kdpCoverCandidate.updateMany({
        where: { ...ownership, book: { status: 'active' } },
        data: {
          status: 'succeeded',
          outputPath,
          contentType: 'image/png',
          width: meta.width || null,
          height: meta.height || null,
          bytes: output.length,
          renderedSvgPath,
          outputMetadata: jsonValue({ ...providerMetadata, returnedWidth: returned.width, returnedHeight: returned.height, exportedWidth: meta.width, exportedHeight: meta.height, warnings, safeArea: 'Requires visual review', printReady: false, ...(series?.metadata || {}) }),
          provider: generated.provider,
          model: generated.model,
          errorMessage: null,
          attemptCount: attemptNumber,
          lockedAt: null,
          lockExpiresAt: null,
          workerId: null,
        },
      });
      if (!completed.count) return false;
      await tx.kdpCoverAttempt.updateMany({
        where: { id: attempt.id },
        data: { status: 'succeeded', provider: generated.provider, model: generated.model, requestId, outputPath, contentType: 'image/png', width: meta.width || null, height: meta.height || null, bytes: output.length, finishedAt: new Date() },
      });
      return true;
    });
    if (!saved) { await removeRender(); return false; }
  } catch (error) {
    await removeRender();
    if (!(await prisma.kdpCoverCandidate.count({ where: ownership }))) return false;
    if (!(await bookIsActive())) {
      if (artworkPath) await removeStorageObject(artworkPath).catch(() => undefined);
      await cancelInterruptedCover(cover, attempt.id);
      return false;
    }
    const message = error instanceof Error ? error.message : 'Cover generation failed.';
    const retry = attemptNumber < MAX_AUTO_ATTEMPTS;
    await prisma.$transaction(async (tx) => {
      const failed = await tx.kdpCoverCandidate.updateMany({
        where: ownership,
        data: {
          status: retry ? (cover.inputSnapshot ? 'queued_v2' : 'queued') : 'failed',
          attemptCount: attemptNumber,
          errorMessage: message,
          availableAt: retry ? nowPlus(2_000 * attemptNumber) : new Date(),
          lockedAt: null,
          lockExpiresAt: null,
          workerId: null,
        },
      });
      if (failed.count) await tx.kdpCoverAttempt.updateMany({ where: { id: attempt.id }, data: { status: 'failed', requestId, errorMessage: message, finishedAt: new Date() } });
    });
    console.error('KDP cover generation failed:', { coverId: cover.id, attemptNumber, requestId: requestId || null, message });
  } finally { clearInterval(heartbeat); }
  return true;
}

export async function processQueuedCovers(bookId?: string) {
  const claimed: ClaimedCover[] = [];
  for (let index = 0; index < GENERATION_CONCURRENCY; index += 1) {
    const cover = await claimCover(bookId);
    if (!cover) break;
    claimed.push(cover);
  }
  await Promise.all(claimed.map((cover) => processCover(cover)));
  return claimed.length;
}
