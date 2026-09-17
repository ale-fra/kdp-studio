import { apiHandler } from '@/lib/api';
import { getCandidate } from '@/lib/book-queries';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ candidateId: string }> }) => Response.json(await getCandidate((await params).candidateId)));
