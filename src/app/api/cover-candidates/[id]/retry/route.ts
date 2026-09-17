import { apiHandler, idempotent, readJson } from '@/lib/api';
import { emptySchema } from '@/lib/api-schemas';
import { retryCoverCandidate } from '@/lib/cover-service';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const input = await readJson(request, emptySchema);
  return Response.json(await idempotent(request, id + ':cover-retry', input, (tx) => retryCoverCandidate(id, tx)), { status: 202 });
});
