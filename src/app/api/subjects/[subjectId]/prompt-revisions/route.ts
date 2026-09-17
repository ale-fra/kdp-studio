import { apiHandler } from '@/lib/api';
import { getPromptRevisions } from '@/lib/book-queries';
export const runtime = 'nodejs';
export const GET = apiHandler(async (request, { params }: { params: Promise<{ subjectId: string }> }) => Response.json(await getPromptRevisions((await params).subjectId, new URL(request.url))));
