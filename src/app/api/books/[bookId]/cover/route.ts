import { apiHandler } from '@/lib/api';
import { getCover } from '@/lib/book-queries';
export const runtime = 'nodejs';
export const GET = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => Response.json(await getCover((await params).bookId, new URL(request.url))));
