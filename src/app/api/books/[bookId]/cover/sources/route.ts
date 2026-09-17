import { z } from 'zod';
import { apiHandler, readJson, activeBook } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { id } from '@/lib/api-schemas';
import { setCoverSources } from '@/lib/cover-service';
export const runtime = 'nodejs';
export const PUT = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  const input = await readJson(request, z.object({ candidateIds: z.array(id) }).strict());
  await activeBook(prisma, bookId);
  return Response.json(await setCoverSources(bookId, input.candidateIds));
});
