import { prisma } from './prisma';

export async function setFinalSelection(subjectId: string, candidateId: string | null) {
  const subject = await prisma.kdpSubject.findUnique({ where: { id: subjectId }, select: { id: true, bookId: true } });
  if (!subject) throw new Error('Subject not found.');

  if (candidateId) {
    const candidate = await prisma.kdpCandidate.findUnique({ where: { id: candidateId }, select: { id: true, subjectId: true, status: true } });
    if (!candidate || candidate.subjectId !== subjectId) throw new Error('Candidate does not belong to this subject.');
    if (candidate.status !== 'succeeded') throw new Error('Only successful candidates can be selected.');
  }

  return prisma.$transaction(async (tx) => {
    await tx.kdpFinalSelection.deleteMany({ where: { subjectId } });
    if (candidateId) await tx.kdpFinalSelection.create({ data: { subjectId, candidateId } });
    await tx.kdpSubject.update({ where: { id: subjectId }, data: { status: candidateId ? 'selected' : 'review' } });
    await tx.kdpBook.update({ where: { id: subject.bookId }, data: { lastActivityAt: new Date() } });
    return { subjectId, candidateId };
  });
}
