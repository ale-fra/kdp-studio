import { apiHandler, idempotent, readJson } from '@/lib/api';
import { batchSchema } from '@/lib/api-schemas';
import { getBatches, resolveTargets } from '@/lib/book-queries';
import { createGenerationBatch } from '@/lib/generation-service';
export const runtime = 'nodejs';
export const GET = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => Response.json(await getBatches((await params).bookId, new URL(request.url))));
export const POST = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  const input = await readJson(request, batchSchema);
  const batch = await idempotent(request, bookId + ':batch', input, async (tx) => createGenerationBatch(bookId, { ...input, subjectIds: await resolveTargets(tx, bookId, input.target) }, tx));
  return Response.json(batch, { status: 201, headers: { Location: '/api/batches/' + batch.id } });
});
