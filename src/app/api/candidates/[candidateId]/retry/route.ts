import { NextResponse } from 'next/server';
import { retryCandidate } from '@/lib/generation-service';

export const runtime = 'nodejs';

export async function POST(_request: Request, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  try { return NextResponse.json(await retryCandidate(candidateId), { status: 201 }); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Candidate retry failed.' }, { status: 400 }); }
}
