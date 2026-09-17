import { apiHandler, ApiError, activeBook, readJson } from '@/lib/api';
import { emptySchema } from '@/lib/api-schemas';
import { prisma } from '@/lib/prisma';
import { resumeBatch } from '@/lib/generation-service';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ batchId: string }> }) => {
  await readJson(request, emptySchema);
  const { batchId } = await params;
  const batch = await prisma.kdpGenerationBatch.findUnique({ where: { id: batchId }, select: { bookId: true } });
  if (!batch) throw new ApiError(404, 'BATCH_NOT_FOUND', 'Batch not found.');
  await activeBook(prisma, batch.bookId);
  return Response.json(await resumeBatch(batchId));
});
