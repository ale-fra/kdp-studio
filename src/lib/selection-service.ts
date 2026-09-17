import { prisma } from './prisma';
import { activeBook, ApiError } from './api';

export async function setFinalSelection(subjectId: string, candidateId: string | null) {
  const subject = await prisma.kdpSubject.findUnique({ where: { id: subjectId }, select: { id: true, bookId: true } });
  if (!subject) throw new Error('Subject not found.');

  if (candidateId) {
    const candidate = await prisma.kdpCandidate.findUnique({ where: { id: candidateId }, select: { id: true, subjectId: true, status: true } });
    if (!candidate || candidate.subjectId !== subjectId) throw new ApiError(404, 'CANDIDATE_NOT_FOUND', 'Candidate does not belong to this subject.');
    if (candidate.status !== 'succeeded') throw new Error('Only successful candidates can be selected.');
  }

  return prisma.$transaction(async (tx) => {
    await activeBook(tx, subject.bookId, true);
    await tx.kdpFinalSelection.deleteMany({ where: { subjectId } });
    if (candidateId) await tx.kdpFinalSelection.create({ data: { subjectId, candidateId } });
    await tx.kdpSubject.updateMany({ where: { id: subjectId, status: { notIn: ['prompt_queued', 'prompt_running', 'generation_queued', 'generation_claimed', 'generating'] } }, data: { status: candidateId ? 'selected' : 'review' } });
    await tx.kdpBook.update({ where: { id: subject.bookId }, data: { lastActivityAt: new Date() } });
    return { subjectId, candidateId };
  });
}
