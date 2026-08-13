import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { approvePrompt } from '@/lib/prompt-service';

export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json().catch(() => ({})) as { subjectIds?: unknown };
    const subjectIds = Array.isArray(body.subjectIds) ? body.subjectIds.filter((id): id is string => typeof id === 'string') : [];
    const subjects = await prisma.kdpSubject.findMany({ where: { bookId, ...(subjectIds.length ? { id: { in: subjectIds } } : {}) }, select: { id: true, currentPromptRevisionId: true } });
    const approvable = subjects.filter((subject) => subject.currentPromptRevisionId);
    for (const subject of approvable) await approvePrompt(subject.id);
    await prisma.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
    return NextResponse.json({ approvedCount: approvable.length, skippedCount: subjects.length - approvable.length });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Prompt approval failed.' }, { status: 400 });
  }
}
