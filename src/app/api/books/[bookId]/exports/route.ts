import { apiHandler, idempotent, readJson } from '@/lib/api';
import { exportSchema } from '@/lib/api-schemas';
import { getExports } from '@/lib/book-queries';
import { queueBookExport } from '@/lib/exporter';
export const runtime = 'nodejs';
export const GET = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => Response.json(await getExports((await params).bookId, new URL(request.url))));
export const POST = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { bookId } = await params;
  const input = await readJson(request, exportSchema);
  const result = await idempotent(request, bookId + ':export', input, (tx) => queueBookExport(bookId, input.profile, input.exportMode, input.pageSize, tx));
  return Response.json(result, { status: 202, headers: { Location: result.statusUrl } });
});
