import { z } from 'zod';
import { apiHandler, ApiError, readJson, activeBook } from '@/lib/api';
import { bookFields } from '@/lib/api-schemas';
import { deleteBook, updateBook } from '@/lib/book-service';
import { prisma } from '@/lib/prisma';
export const runtime = 'nodejs';
export const GET = apiHandler(async () => { throw new ApiError(410, 'BOOK_DETAIL_REMOVED', 'Use the book summary and section endpoints.'); });
export const PATCH = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  const input = await readJson(request, bookFields.partial().refine((value) => Object.keys(value).length > 0, 'Provide at least one setting.'));
  await activeBook(prisma, bookId);
  return Response.json(await updateBook(bookId, input));
});
export const DELETE = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  await readJson(request, z.object({ confirm: z.literal(true) }).strict());
  await deleteBook(bookId);
  return Response.json({ id: bookId, deleted: true });
});
