import { NextResponse } from 'next/server';
import { setCoverSources } from '@/lib/cover-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PUT(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json() as { candidateIds?: unknown };
    return NextResponse.json(await setCoverSources(bookId, body.candidateIds));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Cover source update failed.';
    return NextResponse.json({ error: message }, { status: message === 'Book not found.' ? 404 : 400 });
  }
}
