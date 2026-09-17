import { apiHandler, readJson } from '@/lib/api';
import { previewSchema } from '@/lib/api-schemas';
import { parseBookImport } from '@/lib/book-service';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request) => {
  const input = await readJson(request, previewSchema);
  return Response.json(await parseBookImport(input.sourceText, input.inputFormat));
});
