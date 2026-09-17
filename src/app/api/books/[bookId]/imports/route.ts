import { apiHandler, idempotent, readJson, activeBook } from '@/lib/api';
import { importSchema } from '@/lib/api-schemas';
import { appendBookImport } from '@/lib/book-service';
import { prisma } from '@/lib/prisma';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  const input = await readJson(request, importSchema);
  await activeBook(prisma, bookId);
  if (input.mode === 'review') return Response.json({ mode: 'review', subjectCount: input.subjects.length, warnings: input.warnings || [], errors: [] });
  const result = await idempotent(request, bookId + ':import', input, async (tx) => {
    const created = await appendBookImport(bookId, input, tx);
    return { importId: created.importRecord.id, subjectIds: created.subjects.map((subject) => subject.id) };
  });
  return Response.json(result, { status: 201, headers: { Location: `/api/books/${bookId}/subjects` } });
});
