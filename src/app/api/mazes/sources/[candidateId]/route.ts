import { z } from 'zod';
import { apiHandler, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { readStorageFile } from '@/lib/storage';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ candidateId: string }> }) => {
  const id = z.string().uuid().parse((await params).candidateId);
  const candidate = await prisma.kdpCandidate.findFirst({ where: { id, status: 'succeeded', normalizedPath: { not: null }, subject: { book: { status: 'active' } } }, select: { normalizedPath: true, subject: { select: { normalizedName: true, bookId: true } } } });
  if (!candidate) throw new ApiError(404, 'SOURCE_NOT_FOUND', 'A ready SVG source image could not be found.');
  return Response.json({ id, bookId: candidate.subject.bookId, name: candidate.subject.normalizedName, source: (await readStorageFile(candidate.normalizedPath!)).toString('utf8') }, { headers: { 'Cache-Control': 'no-store' } });
});
