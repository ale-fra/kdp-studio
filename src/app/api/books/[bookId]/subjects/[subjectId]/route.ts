import { z } from 'zod';
import { apiHandler, readJson, ApiError, activeBook } from '@/lib/api';
import { id } from '@/lib/api-schemas';
import { prisma } from '@/lib/prisma';
import { savePromptRevision } from '@/lib/prompt-service';
import { moveSubject } from '@/lib/subject-service';
export const runtime = 'nodejs';
const schema = z.union([
  z.object({ action: z.literal('move'), direction: z.union([z.literal(-1), z.literal(1)]) }).strict(),
  z.object({ rawSubject: z.string().trim().min(1).max(10000), constraints: z.string().max(10000).nullable(), variantNotes: z.string().max(10000).nullable(), canonicalPrompt: z.string().trim().min(1).max(200000), variants: z.array(z.string().trim().min(1).max(200000)).min(1).max(5), approved: z.boolean(), expectedRevisionId: id.nullable() }).strict(),
]);
export const PATCH = apiHandler(async (request, { params }: { params: Promise<{ bookId: string; subjectId: string }> }) => {
  const { bookId, subjectId } = await params;
  const input = await readJson(request, schema);
  await activeBook(prisma, bookId);
  if (!(await prisma.kdpSubject.count({ where: { id: subjectId, bookId } }))) throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
  if ('action' in input) return Response.json(await moveSubject(bookId, subjectId, input.direction));
  return Response.json(await savePromptRevision(subjectId, input));
});
