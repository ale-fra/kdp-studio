import { apiHandler, readJson, activeBook } from '@/lib/api';
import { previewSchema } from '@/lib/api-schemas';
import { previewBookImport } from '@/lib/book-service';
import { prisma } from '@/lib/prisma';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  await activeBook(prisma, bookId);
  const input = await readJson(request, previewSchema);
  return Response.json(await previewBookImport(bookId, input.sourceText, input.inputFormat));
});
