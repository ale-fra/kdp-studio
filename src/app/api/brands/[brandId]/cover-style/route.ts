import { apiHandler, idempotent, readJson } from '@/lib/api';
import { emptySchema } from '@/lib/api-schemas';
import { queueCoverStyle } from '@/lib/operation-service';
import { prisma } from '@/lib/prisma';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ brandId: string }> }) => Response.json(await prisma.kdpOperation.findFirst({ where: { entityId: (await params).brandId, kind: 'cover_style' }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, errorMessage: true } })));
export const POST = apiHandler(async (request, { params }: { params: Promise<{ brandId: string }> }) => {
  const { brandId } = await params;
  const input = await readJson(request, emptySchema);
  const result = await idempotent(request, brandId + ':cover-style', input, (tx) => queueCoverStyle(tx, brandId));
  return Response.json(result, { status: 202, headers: { Location: result.statusUrl } });
});
