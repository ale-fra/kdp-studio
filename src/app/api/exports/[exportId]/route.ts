import { apiHandler, ApiError, activeBook } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { exportSelect } from '@/lib/book-queries';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ exportId: string }> }) => {
  const record = await prisma.kdpExport.findUnique({ where: { id: (await params).exportId }, select: { ...exportSelect, bookId: true, manifest: true } });
  if (!record) throw new ApiError(404, 'EXPORT_NOT_FOUND', 'Export not found.');
  await activeBook(prisma, record.bookId);
  return Response.json({ ...record, downloadUrl: record.status === 'completed' ? '/api/exports/' + record.id + '/download' : null });
});
