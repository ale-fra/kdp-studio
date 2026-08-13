import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { savePromptRevision } from '@/lib/prompt-service';
import { moveSubject } from '@/lib/subject-service';
import { normalizeSubjectName, subjectSlug } from '@/lib/prompt-builder';

export const runtime = 'nodejs';

export async function PATCH(request: Request, { params }: { params: Promise<{ bookId: string; subjectId: string }> }) {
  const { bookId, subjectId } = await params;
  try {
    const subject = await prisma.kdpSubject.findFirst({ where: { id: subjectId, bookId }, select: { id: true, rawSubject: true, constraints: true, variantNotes: true, currentPromptRevisionId: true } });
    if (!subject) return NextResponse.json({ error: 'Subject not found.' }, { status: 404 });
    const body = await request.json() as Record<string, unknown>;
    if (body.action === 'move' && (body.direction === -1 || body.direction === 1)) {
      return NextResponse.json(await moveSubject(bookId, subjectId, body.direction));
    }
    const variants = Array.isArray(body.variants) ? body.variants.filter((value): value is string => typeof value === 'string') : [];
    if (typeof body.canonicalPrompt === 'string' && variants.length > 0) {
      const revision = await savePromptRevision(subjectId, {
        rawSubject: typeof body.rawSubject === 'string' ? body.rawSubject : undefined,
        constraints: body.constraints === null || typeof body.constraints === 'string' ? body.constraints : undefined,
        variantNotes: body.variantNotes === null || typeof body.variantNotes === 'string' ? body.variantNotes : undefined,
        canonicalPrompt: body.canonicalPrompt,
        variants,
        approved: body.approved === true,
      });
      await prisma.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
      return NextResponse.json(revision);
    }

    const updated = await prisma.kdpSubject.update({
      where: { id: subjectId },
      data: {
        ...(typeof body.rawSubject === 'string' ? { rawSubject: body.rawSubject.trim(), normalizedName: normalizeSubjectName(body.rawSubject), slug: subjectSlug(body.rawSubject) } : {}),
        ...(body.constraints === null || typeof body.constraints === 'string' ? { constraints: typeof body.constraints === 'string' ? body.constraints.trim() || null : null } : {}),
        ...(body.variantNotes === null || typeof body.variantNotes === 'string' ? { variantNotes: typeof body.variantNotes === 'string' ? body.variantNotes.trim() || null : null } : {}),
        status: 'needs_prompt',
      },
    });
    await prisma.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
    return NextResponse.json(updated);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Subject update failed.' }, { status: 400 });
  }
}
