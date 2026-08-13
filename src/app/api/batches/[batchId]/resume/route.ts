import { NextResponse } from 'next/server';
import { resumeBatch } from '@/lib/generation-service';

export const runtime = 'nodejs';

export async function POST(_request: Request, { params }: { params: Promise<{ batchId: string }> }) {
  const { batchId } = await params;
  try { return NextResponse.json(await resumeBatch(batchId)); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Batch resume failed.' }, { status: 400 }); }
}
