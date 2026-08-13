import { NextResponse } from 'next/server';
import { createGenerationBatch } from '@/lib/generation-service';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  const batches = await prisma.kdpGenerationBatch.findMany({ where: { bookId }, orderBy: { createdAt: 'desc' }, take: 50, include: { subjects: { select: { id: true, subjectId: true, status: true, completedCount: true, failedCount: true } } } });
  return NextResponse.json(batches);
}

export async function POST(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json().catch(() => ({})) as { subjectIds?: unknown; variantCount?: unknown; name?: unknown; quality?: unknown };
    const subjectIds = Array.isArray(body.subjectIds) ? body.subjectIds.filter((id): id is string => typeof id === 'string') : undefined;
    const batch = await createGenerationBatch(bookId, { subjectIds, variantCount: typeof body.variantCount === 'number' ? body.variantCount : undefined, name: typeof body.name === 'string' ? body.name : undefined, quality: typeof body.quality === 'string' ? body.quality : undefined });
    return NextResponse.json(batch, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Generation batch could not be created.' }, { status: 400 });
  }
}
