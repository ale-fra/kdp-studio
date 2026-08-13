import { NextResponse } from 'next/server';
import { cancelBatch } from '@/lib/generation-service';

export const runtime = 'nodejs';

export async function POST(_request: Request, { params }: { params: Promise<{ batchId: string }> }) {
  const { batchId } = await params;
  try { return NextResponse.json(await cancelBatch(batchId)); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Batch cancellation failed.' }, { status: 400 }); }
}
