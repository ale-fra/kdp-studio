import { NextResponse } from 'next/server';
import { queuePromptPreparation } from '@/lib/prompt-service';

export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json().catch(() => ({})) as { subjectIds?: unknown; variantCount?: unknown };
    const subjectIds = Array.isArray(body.subjectIds) ? body.subjectIds.filter((id): id is string => typeof id === 'string') : undefined;
    const result = await queuePromptPreparation(bookId, subjectIds, typeof body.variantCount === 'number' ? body.variantCount : undefined);
    return NextResponse.json(result, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Prompt preparation could not be queued.' }, { status: 400 });
  }
}
