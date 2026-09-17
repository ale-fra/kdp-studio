import { apiHandler, idempotent, readJson } from '@/lib/api';
import { bookFields } from '@/lib/api-schemas';
import { createBook, listBooks } from '@/lib/book-service';
export const runtime = 'nodejs';
export const GET = apiHandler(async () => Response.json(await listBooks()));
export const POST = apiHandler(async (request) => {
  const input = await readJson(request, bookFields);
  const book = await idempotent(request, 'books:create', input, (tx) => createBook(input, tx));
  return Response.json(book, { status: 201, headers: { Location: '/api/books/' + book.id + '/summary' } });
});
