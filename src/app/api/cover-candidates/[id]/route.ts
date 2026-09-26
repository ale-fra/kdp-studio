import { z } from 'zod';
import { apiHandler, readJson } from '@/lib/api';
import { deleteCoverCandidate } from '@/lib/cover-service';
import { prisma } from '@/lib/prisma';
import { ApiError } from '@/lib/api';
import type { CoverSnapshot } from '@/lib/cover-design';

export const runtime = 'nodejs';

export const GET = apiHandler(async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const cover = await prisma.kdpCoverCandidate.findUnique({ where: { id: (await params).id }, include: { attempts: { orderBy: { attemptNumber: 'asc' }, select: { attemptNumber: true, status: true, requestId: true, errorMessage: true, startedAt: true, finishedAt: true } } } });
  if (!cover) throw new ApiError(404, 'COVER_NOT_FOUND', 'Cover not found.');
  const snapshot = cover.inputSnapshot as unknown as CoverSnapshot | null;
  return Response.json({ id: cover.id, promptUsed: cover.promptUsed, model: cover.model, provider: cover.provider, variantNumber: cover.variantNumber, outputMetadata: cover.outputMetadata, attempts: cover.attempts,
    snapshot: snapshot ? { ...snapshot, inputs: snapshot.inputs.map(({ id, label, sha256, contentType, role }) => ({ id, label, sha256, contentType, role })) } : null,
  });
});

export const DELETE = apiHandler(async (request, { params }: { params: Promise<{ id: string }> }) => {
  await readJson(request, z.object({ confirm: z.literal(true) }).strict());
  return Response.json(await deleteCoverCandidate((await params).id));
});
