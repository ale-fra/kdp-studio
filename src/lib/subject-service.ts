import { prisma } from './prisma';

export async function moveSubject(bookId: string, subjectId: string, direction: -1 | 1) {
  const subject = await prisma.kdpSubject.findFirst({ where: { id: subjectId, bookId }, select: { id: true, position: true } });
  if (!subject) throw new Error('Subject not found.');
  const target = await prisma.kdpSubject.findFirst({
    where: { bookId, position: subject.position + direction },
    select: { id: true, position: true },
  });
  if (!target) return subject;

  return prisma.$transaction(async (tx) => {
    await tx.kdpSubject.update({ where: { id: subject.id }, data: { position: 0 } });
    await tx.kdpSubject.update({ where: { id: target.id }, data: { position: subject.position } });
    const moved = await tx.kdpSubject.update({ where: { id: subject.id }, data: { position: target.position } });
    await tx.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
    return moved;
  });
}
