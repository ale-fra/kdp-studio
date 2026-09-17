import { apiHandler, idempotent, readJson } from '@/lib/api';
import { emptySchema } from '@/lib/api-schemas';
import { retryExport } from '@/lib/exporter';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ exportId: string }> }) => {
  const { exportId } = await params;
  const input = await readJson(request, emptySchema);
  const result = await idempotent(request, exportId + ':retry', input, (tx) => retryExport(exportId, tx));
  return Response.json(result, { status: 202, headers: { Location: result.statusUrl } });
});
