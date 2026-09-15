import { NextResponse } from 'next/server';
import { selectBookCover } from '@/lib/cover-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PUT(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json() as { coverCandidateId?: unknown };
    const coverCandidateId = body.coverCandidateId === null || typeof body.coverCandidateId === 'string' ? body.coverCandidateId : undefined;
    if (coverCandidateId === undefined) throw new Error('Select a generated cover that is ready.');
    return NextResponse.json(await selectBookCover(bookId, coverCandidateId));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Cover selection failed.';
    return NextResponse.json({ error: message }, { status: message === 'Book not found.' ? 404 : 400 });
  }
}
