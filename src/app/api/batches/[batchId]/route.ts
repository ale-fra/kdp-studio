import { NextResponse } from 'next/server';
import { getBatchDetail } from '@/lib/generation-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ batchId: string }> }) {
  const { batchId } = await params;
  const batch = await getBatchDetail(batchId);
  return batch ? NextResponse.json(batch) : NextResponse.json({ error: 'Batch not found.' }, { status: 404 });
}
