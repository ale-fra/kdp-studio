import { apiHandler } from '@/lib/api';
import { getBookSummary } from '@/lib/book-queries';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ bookId: string }> }) => Response.json(await getBookSummary((await params).bookId)));
