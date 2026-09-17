import { apiHandler, idempotent, readJson } from '@/lib/api';
import { coverSchema } from '@/lib/api-schemas';
import { queueCoverGeneration } from '@/lib/cover-service';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  const input = await readJson(request, coverSchema);
  const result = await idempotent(request, bookId + ':cover', input, (tx) => queueCoverGeneration(bookId, input, tx));
  const statusUrl = '/api/books/' + bookId + '/cover';
  return Response.json({ ...result, status: 'queued', statusUrl }, { status: 202, headers: { Location: statusUrl } });
});
