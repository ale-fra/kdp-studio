import { apiHandler, idempotent, readJson } from '@/lib/api';
import { emptySchema } from '@/lib/api-schemas';
import { retryCandidate } from '@/lib/generation-service';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ candidateId: string }> }) => {
  const { candidateId } = await params;
  const input = await readJson(request, emptySchema);
  const result = await idempotent(request, candidateId + ':retry', input, (tx) => retryCandidate(candidateId, tx));
  return Response.json(result, { status: 201, headers: { Location: '/api/candidates/' + result.candidateId } });
});
