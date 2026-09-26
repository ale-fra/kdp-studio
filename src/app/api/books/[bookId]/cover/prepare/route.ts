import { apiHandler, idempotent, readJson } from '@/lib/api';
import { coverPreparationSchema } from '@/lib/api-schemas';
import { queueCoverPreparation } from '@/lib/cover-workflow';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  const input = await readJson(request, coverPreparationSchema);
  return Response.json(await idempotent(request, bookId + ':cover-prepare', input, (tx) => queueCoverPreparation(bookId, input, tx)), { status: 202 });
});
