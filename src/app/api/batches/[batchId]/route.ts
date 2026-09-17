import { apiHandler, ApiError, activeBook } from '@/lib/api';
import { prisma } from '@/lib/prisma';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ batchId: string }> }) => {
  const batch = await prisma.kdpGenerationBatch.findUnique({ where: { id: (await params).batchId } });
  if (!batch) throw new ApiError(404, 'BATCH_NOT_FOUND', 'Batch not found.');
  await activeBook(prisma, batch.bookId);
  return Response.json(batch);
});
