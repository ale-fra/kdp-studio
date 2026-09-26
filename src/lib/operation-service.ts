import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { ApiError, activeBook, jsonValue } from './api';
import { queuePromptPreparationForSubjects } from './prompt-service';
import { analyzeBrandCoverStyle } from './cover-service';
import { publicCoverPreparation } from './cover-workflow';
import type { CoverPreparation } from './cover-design';

export async function queuePromptOperation(tx: Prisma.TransactionClient, bookId: string, subjectIds: string[], variantCount?: number) {
  await activeBook(tx, bookId, true);
  const queued = await queuePromptPreparationForSubjects(tx, bookId, subjectIds, variantCount);
  const operation = await tx.kdpOperation.create({ data: { kind: 'prompt_preparation', entityId: bookId, input: { subjectIds } } });
  await tx.kdpSubject.updateMany({ where: { id: { in: subjectIds }, bookId }, data: { promptOperationId: operation.id } });
  return { ...queued, operationId: operation.id, status: 'queued', statusUrl: `/api/operations/${operation.id}` };
}

export async function finishPromptOperation(tx: Prisma.TransactionClient, operationId: string | null) {
  if (!operationId) return;
  const pending = await tx.kdpSubject.count({ where: { promptOperationId: operationId, status: { in: ['prompt_queued', 'prompt_running'] } } });
  if (pending) return;
  const failed = await tx.kdpSubject.count({ where: { promptOperationId: operationId, promptError: { not: null } } });
  const total = await tx.kdpSubject.count({ where: { promptOperationId: operationId } });
  await tx.kdpOperation.updateMany({ where: { id: operationId, status: { in: ['queued', 'running'] } }, data: { status: failed ? 'failed' : 'completed', result: { completedCount: total - failed, failedCount: failed }, errorMessage: failed ? 'Some prompts could not be prepared.' : null } });
}

export async function getOperation(operationId: string) {
  const operation = await prisma.kdpOperation.findUnique({ where: { id: operationId } });
  if (!operation) throw new ApiError(404, 'OPERATION_NOT_FOUND', 'Operation not found.');
  let result: unknown = operation.result;
  let status = operation.status;
  if (operation.kind === 'prompt_preparation') {
    await activeBook(prisma, operation.entityId);
    if (['queued', 'running'].includes(status)) {
      const [pending, running, total, failed] = await Promise.all([
        prisma.kdpSubject.count({ where: { promptOperationId: operationId, status: { in: ['prompt_queued', 'prompt_running'] } } }),
        prisma.kdpSubject.count({ where: { promptOperationId: operationId, status: 'prompt_running' } }),
        prisma.kdpSubject.count({ where: { promptOperationId: operationId } }),
        prisma.kdpSubject.count({ where: { promptOperationId: operationId, promptError: { not: null } } }),
      ]);
      status = running || pending < total ? 'running' : 'queued';
      result = { completedCount: total - pending - failed, failedCount: failed, pendingCount: pending };
    }
  } else if (operation.kind === 'cover_preparation') {
    await activeBook(prisma, operation.entityId);
    if (result) result = jsonValue(publicCoverPreparation(result as unknown as CoverPreparation));
  } else if (!(await prisma.kdpBrand.count({ where: { id: operation.entityId } }))) throw new ApiError(404, 'BRAND_NOT_FOUND', 'Brand not found.');
  return { id: operation.id, kind: operation.kind, status, result, error: operation.errorMessage ? { code: 'OPERATION_FAILED', message: operation.errorMessage } : null, createdAt: operation.createdAt };
}

export async function queueCoverStyle(tx: Prisma.TransactionClient, brandId: string) {
  await tx.$queryRaw`SELECT id FROM "kdp_image_studio"."KdpBrand" WHERE id = ${brandId} FOR UPDATE`;
  const brand = await tx.kdpBrand.findUnique({ where: { id: brandId }, select: { updatedAt: true, _count: { select: { references: true } } } });
  if (!brand) throw new ApiError(404, 'BRAND_NOT_FOUND', 'Brand not found.');
  if (!brand._count.references) throw new ApiError(409, 'REFERENCES_REQUIRED', 'Add at least one reference cover first.');
  if (await tx.kdpOperation.count({ where: { entityId: brandId, kind: 'cover_style', status: { in: ['queued', 'running'] } } })) throw new ApiError(409, 'STYLE_IN_PROGRESS', 'Cover style is already being prepared.');
  const operation = await tx.kdpOperation.create({ data: { kind: 'cover_style', entityId: brandId, input: { brandVersion: brand.updatedAt.toISOString() } } });
  return { operationId: operation.id, status: 'queued', statusUrl: `/api/operations/${operation.id}` };
}

export async function processQueuedStyles(brandId?: string) {
  const now = new Date();
  const eligible = { ...(brandId ? { entityId: brandId } : {}), kind: 'cover_style', OR: [{ status: 'queued' }, { status: 'running', leaseExpiresAt: { lt: now } }] };
  const operation = await prisma.kdpOperation.findFirst({ where: eligible, orderBy: { createdAt: 'asc' } });
  if (!operation) return 0;
  const leaseToken = randomUUID();
  const lease = () => new Date(Date.now() + 5 * 60_000);
  const claimed = await prisma.kdpOperation.updateMany({ where: { id: operation.id, ...eligible }, data: { status: 'running', leaseToken, leaseExpiresAt: lease() } });
  if (!claimed.count) return 0;
  const heartbeat = setInterval(() => { void prisma.kdpOperation.updateMany({ where: { id: operation.id, leaseToken }, data: { leaseExpiresAt: lease() } }).catch(() => undefined); }, 30_000);
  try {
    const input = operation.input as { brandVersion: string };
    const brand = await prisma.kdpBrand.findUnique({ where: { id: operation.entityId }, select: { updatedAt: true } });
    if (!brand || brand.updatedAt.toISOString() !== input.brandVersion) throw new Error('The brand changed. Request a new style analysis.');
    const stylePrompt = await analyzeBrandCoverStyle(operation.entityId);
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "kdp_image_studio"."KdpBrand" WHERE id = ${operation.entityId} FOR UPDATE`;
      const owned = await tx.kdpOperation.updateMany({ where: { id: operation.id, status: 'running', leaseToken }, data: { status: 'completed', result: jsonValue({ coverStylePrompt: stylePrompt }), leaseToken: null, leaseExpiresAt: null } });
      if (!owned.count) return;
      const saved = await tx.kdpBrand.updateMany({ where: { id: operation.entityId, updatedAt: new Date(input.brandVersion) }, data: { coverStylePrompt: stylePrompt, coverStyleGeneratedAt: new Date() } });
      if (!saved.count) throw new Error('The brand changed during analysis. Request a new style analysis.');
    });
  } catch (error) {
    await prisma.kdpOperation.updateMany({ where: { id: operation.id, leaseToken }, data: { status: 'failed', errorMessage: error instanceof Error ? error.message : 'Cover style analysis failed.', leaseToken: null, leaseExpiresAt: null } });
  } finally { clearInterval(heartbeat); }
  return 1;
}
