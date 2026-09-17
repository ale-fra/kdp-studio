import { z } from 'zod';
import { apiHandler, readJson, activeBook } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { id } from '@/lib/api-schemas';
import { selectBookCover } from '@/lib/cover-service';
export const runtime = 'nodejs';
export const PUT = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  const input = await readJson(request, z.object({ coverCandidateId: id.nullable() }).strict());
  await activeBook(prisma, bookId);
  return Response.json(await selectBookCover(bookId, input.coverCandidateId));
});
