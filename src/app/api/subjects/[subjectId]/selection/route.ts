import { NextResponse } from 'next/server';
import { setFinalSelection } from '@/lib/selection-service';

export const runtime = 'nodejs';

export async function PUT(request: Request, { params }: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await params;
  try {
    const body = await request.json() as { candidateId?: unknown | null };
    const candidateId = typeof body.candidateId === 'string' ? body.candidateId : null;
    return NextResponse.json(await setFinalSelection(subjectId, candidateId));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Final selection failed.' }, { status: 400 });
  }
}
