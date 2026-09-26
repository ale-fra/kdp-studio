import { apiHandler, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { readStorageObject, safeDownloadName } from '@/lib/storage';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const cover = await prisma.kdpCoverCandidate.findUnique({ where: { id: (await params).id }, select: { status: true, renderedSvgPath: true, book: { select: { title: true } } } });
  if (!cover?.renderedSvgPath || cover.status !== 'succeeded') throw new ApiError(404, 'LAYOUT_NOT_FOUND', 'A ready series layout was not found.');
  const file = await readStorageObject(cover.renderedSvgPath);
  return new Response(new Uint8Array(file.buffer), { headers: { 'Content-Type': 'image/svg+xml', 'Content-Disposition': `attachment; filename="${safeDownloadName(cover.book.title, 'book')}-cover-layout.svg"`, 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:" } });
});
