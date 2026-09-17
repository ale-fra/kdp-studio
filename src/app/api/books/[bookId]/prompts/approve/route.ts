import { apiHandler, readJson } from '@/lib/api';
import { approveSchema } from '@/lib/api-schemas';
import { approvePrompts } from '@/lib/prompt-service';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const input = await readJson(request, approveSchema);
  return Response.json(await approvePrompts((await params).bookId, input.revisions));
});
