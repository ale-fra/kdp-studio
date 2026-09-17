import { apiHandler, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { readStorageFile } from '@/lib/storage';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ exportId: string }> }) => {
  const record = await prisma.kdpExport.findUnique({ where: { id: (await params).exportId }, select: { status: true, archivePath: true, version: true } });
  if (!record) throw new ApiError(404, 'EXPORT_NOT_FOUND', 'Export not found.');
  if (record.status !== 'completed' || !record.archivePath) throw new ApiError(409, 'EXPORT_NOT_READY', 'This export is not ready to download.');
  const buffer = await readStorageFile(record.archivePath);
  return new Response(new Uint8Array(buffer), { headers: { 'Content-Type': 'application/zip', 'Content-Length': String(buffer.byteLength), 'Content-Disposition': 'attachment; filename="book-export-v' + record.version + '.zip"', 'Cache-Control': 'private, max-age=31536000, immutable' } });
});
