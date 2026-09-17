import { apiHandler } from '@/lib/api';
import { getSubjectCandidates } from '@/lib/book-queries';
export const runtime = 'nodejs';
export const GET = apiHandler(async (request, { params }: { params: Promise<{ subjectId: string }> }) => Response.json(await getSubjectCandidates((await params).subjectId, new URL(request.url))));
