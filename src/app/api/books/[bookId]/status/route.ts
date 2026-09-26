import { apiHandler, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const GET = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { readVersion: true, status: true } });
  if (!book || book.status === 'deleting') throw new ApiError(404, 'BOOK_NOT_FOUND', 'Book not found.');
  const version = book.readVersion.toString();
  const etag = '"' + bookId + ':' + version + '"';
  const headers = { ETag: etag, 'Cache-Control': 'private, no-cache' };
  if (request.headers.get('if-none-match')?.split(',').some((value) => value.trim().replace(/^W\//, '') === etag || value.trim() === '*')) return new Response(null, { status: 304, headers });
  const [subjects, candidates, covers, exports, preparations] = await Promise.all([
    prisma.kdpSubject.count({ where: { bookId, status: { in: ['prompt_queued','prompt_running','generation_queued','generation_claimed'] } } }),
    prisma.kdpCandidate.count({ where: { subject: { bookId }, OR: [{ status: { in: ['running','vectorization_queued','vectorizing'] } }, { status: 'queued', batch: { status: { notIn: ['paused','cancelled'] } } }] } }),
    prisma.kdpCoverCandidate.count({ where: { bookId, status: { in: ['queued','queued_v2','running','running_v2'] } } }),
    prisma.kdpExport.count({ where: { bookId, status: { in: ['queued','running'] } } }),
    prisma.kdpOperation.count({ where: { entityId: bookId, kind: 'cover_preparation', status: { in: ['queued','running'] } } }),
  ]);
  return Response.json({ version, active: subjects + candidates + covers + exports + preparations > 0 }, { headers });
});
