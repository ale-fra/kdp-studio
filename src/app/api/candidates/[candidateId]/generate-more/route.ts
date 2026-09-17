import { apiHandler, idempotent, readJson } from '@/lib/api';
import { improveSchema } from '@/lib/api-schemas';
import { generateMoreFromCandidate } from '@/lib/generate-more-service';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ candidateId: string }> }) => {
  const { candidateId } = await params;
  const input = await readJson(request, improveSchema);
  const result = await idempotent(request, candidateId + ':improve', input, (tx) => generateMoreFromCandidate(candidateId, input.prompt, input.imageModels, tx));
  return Response.json(result, { status: 201, headers: { Location: '/api/batches/' + result.batchId } });
});
