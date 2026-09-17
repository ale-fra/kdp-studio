import { apiHandler, idempotent, readJson } from '@/lib/api';
import { prepareSchema } from '@/lib/api-schemas';
import { resolveTargets } from '@/lib/book-queries';
import { queuePromptOperation } from '@/lib/operation-service';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  const input = await readJson(request, prepareSchema);
  const operation = await idempotent(request, bookId + ':prepare', input, async (tx) => queuePromptOperation(tx, bookId, await resolveTargets(tx, bookId, input.target), input.variantCount));
  return Response.json(operation, { status: 202, headers: { Location: operation.statusUrl } });
});
