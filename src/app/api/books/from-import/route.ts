import { apiHandler, idempotent, readJson } from '@/lib/api';
import { bookImportSchema } from '@/lib/api-schemas';
import { createBookWithImport } from '@/lib/book-service';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request) => {
  const input = await readJson(request, bookImportSchema);
  const result = await idempotent(request, 'books:from-import', input, async (tx) => {
    const created = await createBookWithImport(input, tx);
    return { book: { id: created.book.id }, importId: created.importRecord.id, subjectIds: created.subjects.map((subject) => subject.id) };
  });
  return Response.json(result, { status: 201, headers: { Location: '/api/books/' + result.book.id + '/summary' } });
});
