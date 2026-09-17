import { z } from 'zod';
import { apiHandler, readJson, ApiError } from '@/lib/api';
import { chatForGenerateMore } from '@/lib/generate-more-service';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ candidateId: string }> }) => {
  const input = await readJson(request, z.object({ messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(4000) }).strict()).min(1).max(20).refine((messages) => messages.some((message) => message.role === 'user'), 'Include a publisher message.') }).strict());
  try { return Response.json(await chatForGenerateMore((await params).candidateId, input.messages)); }
  catch (error) {
    if (error instanceof ApiError || (error instanceof Error && /not found|not available|completed|conversation|message/i.test(error.message))) throw error;
    throw new ApiError(error instanceof Error && /timeout|timed out|abort/i.test(error.message) ? 504 : 502, 'PROVIDER_ERROR', 'The prompt provider could not complete the request.');
  }
});
