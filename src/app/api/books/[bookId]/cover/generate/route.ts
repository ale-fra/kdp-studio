import { NextResponse } from 'next/server';
import { queueCoverGeneration } from '@/lib/cover-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json().catch(() => ({})) as { coverBrief?: unknown };
    return NextResponse.json(await queueCoverGeneration(bookId, {
      coverBrief: body.coverBrief === null || typeof body.coverBrief === 'string' ? body.coverBrief : undefined,
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Cover generation failed.';
    return NextResponse.json({ error: message }, { status: message === 'Book not found.' ? 404 : 400 });
  }
}
