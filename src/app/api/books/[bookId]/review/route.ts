import { apiHandler } from '@/lib/api';
import { getSubjects } from '@/lib/book-queries';
export const runtime = 'nodejs';
export const GET = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => Response.json(await getSubjects((await params).bookId, new URL(request.url), true)));
