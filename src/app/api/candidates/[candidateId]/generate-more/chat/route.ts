import { NextResponse } from 'next/server';
import { chatForGenerateMore } from '@/lib/generate-more-service';

export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  try {
    const body = await request.json().catch(() => ({})) as { messages?: unknown };
    return NextResponse.json(await chatForGenerateMore(candidateId, body.messages));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Prompt chat failed.' }, { status: 400 });
  }
}
