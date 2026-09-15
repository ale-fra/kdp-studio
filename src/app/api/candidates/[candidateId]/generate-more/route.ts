import { NextResponse } from 'next/server';
import { generateMoreFromCandidate } from '@/lib/generate-more-service';

export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  try {
    const body = await request.json().catch(() => ({})) as { prompt?: unknown; imageModels?: unknown };
    if (typeof body.prompt !== 'string') throw new Error('A revised prompt is required before generating the image.');
    return NextResponse.json(await generateMoreFromCandidate(candidateId, body.prompt, body.imageModels), { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Image improvement failed.' }, { status: 400 });
  }
}
