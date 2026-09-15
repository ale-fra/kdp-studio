import { NextResponse } from 'next/server';
import { retryCoverCandidate } from '@/lib/cover-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    return NextResponse.json(await retryCoverCandidate(id), { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Cover retry failed.';
    return NextResponse.json({ error: message }, { status: message === 'Cover not found.' ? 404 : 400 });
  }
}
