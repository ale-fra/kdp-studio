import { ApiError, apiHandler, boundedBody } from '@/lib/api';
import { suggestMazeNameSchema } from '@/lib/maze/settings';
import { suggestMazeObjectName } from '@/lib/maze-name-service';

export const runtime = 'nodejs';

export const POST = apiHandler(async request => {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new ApiError(400, 'INVALID_JSON', 'Send an application/json request.');
  }
  const bytes = await boundedBody(request, 16 * 1024 * 1024);
  let body: unknown;
  try { body = JSON.parse(bytes.toString('utf8')); }
  catch { throw new ApiError(400, 'INVALID_JSON', 'Request body is not valid JSON.'); }
  const input = suggestMazeNameSchema.parse(body);
  const objectName = await suggestMazeObjectName(input);
  return Response.json({ objectName }, { headers: { 'Cache-Control': 'no-store' } });
});
