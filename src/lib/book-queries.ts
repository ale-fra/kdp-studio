import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from './prisma';
import { ApiError, activeBook, type Database } from './api';
import { candidateImageUrl } from './candidate-image';
import { coverImageUrl } from './cover-service';
import { initialCoverDesign, coverDesignSchema, type CoverPreparation } from './cover-design';
import { coverState, publicCoverPreparation } from './cover-workflow';
import { resolveBookImageModels } from './config';
import { resolveCandidatePrompt } from './prompt-builder';
import type { BookProgress } from './book-summary';

const promptStatuses = ['prompt_queued', 'prompt_running', 'generation_queued', 'generation_claimed'];
const ready: Prisma.KdpCandidateWhereInput = { status: 'succeeded', normalizedPath: { not: null } };
const active: Prisma.KdpCandidateWhereInput = { OR: [{ status: { in: ['running', 'vectorization_queued', 'vectorizing'] } }, { status: 'queued', batch: { status: { notIn: ['paused', 'cancelled'] } } }] };
export const attentionWhere: Prisma.KdpSubjectWhereInput = { OR: [
  { status: 'needs_attention', promptError: { not: null } },
  { finalSelection: null, status: { notIn: promptStatuses }, candidates: { none: { OR: [ready, active, { status: 'queued', batch: { status: 'paused' } }] } }, OR: [{ status: 'needs_attention' }, { candidates: { some: { status: 'failed' } } }] },
] };

export function reviewWhere(filter: string): Prisma.KdpSubjectWhereInput {
  switch (filter) {
    case 'ready': return { finalSelection: null, candidates: { some: ready } };
    case 'missing': return { finalSelection: null };
    case 'selected': return { finalSelection: { isNot: null } };
    case 'failed': return { candidates: { some: { status: 'failed' } } };
    case 'attention': return attentionWhere;
    default: return {};
  }
}

export async function resolveTargets(db: Database, bookId: string, target: { scope: string; subjectIds?: string[] }) {
  await activeBook(db, bookId, true);
  const ids = target.subjectIds ? [...new Set(target.subjectIds)] : undefined;
  if (target.scope === 'selected' && !ids?.length) throw new ApiError(400, 'EMPTY_SELECTION', 'Select at least one subject.');
  const subjects = await db.kdpSubject.findMany({ where: { bookId, ...(target.scope === 'selected' ? { id: { in: ids } } : reviewWhere(target.scope === 'missing' ? 'missing' : target.scope === 'attention' ? 'attention' : 'all')) }, select: { id: true } });
  if (ids && subjects.length !== ids.length) throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'A selected subject does not belong to this book.');
  if (!subjects.length) throw new ApiError(409, 'EMPTY_SELECTION', 'No subjects match this selection.');
  return subjects.map((subject) => subject.id);
}

export async function bookProgress(bookIds: string[]): Promise<Map<string, BookProgress>> {
  if (!bookIds.length) return new Map();
  const rows = await prisma.$queryRaw<Array<BookProgress & { bookId: string }>>(Prisma.sql`
    WITH c AS (
      SELECT c."subjectId", count(*)::int AS total,
        count(*) FILTER (WHERE c.status = 'succeeded' AND c."normalizedPath" IS NOT NULL)::int AS ready,
        bool_or(c.status = 'failed') AS failed,
        bool_or(c.status IN ('running','vectorization_queued','vectorizing') OR (c.status = 'queued' AND b.status NOT IN ('paused','cancelled'))) AS active,
        bool_or(c.status = 'queued' AND b.status = 'paused') AS paused
      FROM "kdp_image_studio"."KdpCandidate" c
      JOIN "kdp_image_studio"."KdpSubject" s ON s.id = c."subjectId"
      JOIN "kdp_image_studio"."KdpGenerationBatch" b ON b.id = c."batchId"
      WHERE s."bookId" IN (${Prisma.join(bookIds)}) GROUP BY c."subjectId"
    ), s AS (
      SELECT s."bookId", s.status, s."promptError", f.id IS NOT NULL AS selected,
        p.status = 'approved' AS approved, coalesce(c.total,0) AS total, coalesce(c.ready,0) AS ready,
        coalesce(c.failed,false) AS failed, coalesce(c.active,false) AS active, coalesce(c.paused,false) AS paused,
        s.status IN ('prompt_queued','prompt_running','generation_queued','generation_claimed') AS prompt_work
      FROM "kdp_image_studio"."KdpSubject" s LEFT JOIN c ON c."subjectId" = s.id
      LEFT JOIN "kdp_image_studio"."KdpFinalSelection" f ON f."subjectId" = s.id
      LEFT JOIN "kdp_image_studio"."KdpPromptRevision" p ON p.id = s."currentPromptRevisionId"
      WHERE s."bookId" IN (${Prisma.join(bookIds)})
    ) SELECT "bookId", count(*)::int AS "subjectCount",
      count(*) FILTER (WHERE selected)::int AS "selectedCount", sum(total)::int AS "candidateCount",
      sum(ready)::int AS "readyCandidateCount", count(*) FILTER (WHERE NOT selected AND ready > 0)::int AS "reviewSubjectCount",
      count(*) FILTER (WHERE prompt_work OR active)::int AS "activeSubjectCount",
      count(*) FILTER (WHERE prompt_work)::int AS "promptWorkCount", count(*) FILTER (WHERE active)::int AS "imageWorkCount",
      count(*) FILTER (WHERE paused)::int AS "pausedSubjectCount",
      count(*) FILTER (WHERE (status = 'needs_attention' AND "promptError" IS NOT NULL) OR (NOT selected AND ready = 0 AND NOT prompt_work AND NOT active AND NOT paused AND (status = 'needs_attention' OR failed)))::int AS "attentionCount",
      count(*) FILTER (WHERE status = 'needs_attention' AND "promptError" IS NOT NULL)::int AS "promptErrorCount",
      count(*) FILTER (WHERE total = 0 AND approved)::int AS "readyPromptCount"
    FROM s GROUP BY "bookId"`);
  const empty: BookProgress = { subjectCount: 0, selectedCount: 0, candidateCount: 0, readyCandidateCount: 0, reviewSubjectCount: 0, activeSubjectCount: 0, promptWorkCount: 0, imageWorkCount: 0, pausedSubjectCount: 0, attentionCount: 0, promptErrorCount: 0, readyPromptCount: 0 };
  return new Map(bookIds.map((id) => [id, rows.find((row) => row.bookId === id) || { ...empty }]));
}

export const exportSelect = { id: true, version: true, status: true, exportMode: true, profile: true, includedCount: true, missingCount: true, bytes: true, errorMessage: true, createdAt: true, updatedAt: true } as const;
const batchSelect = { id: true, name: true, status: true, imageModels: true, model: true, variantCount: true, subjectCount: true, candidateCount: true, completedCount: true, failedCount: true, createdAt: true, startedAt: true, completedAt: true } as const;
export const candidateSelect = { id: true, subjectId: true, batchId: true, variantNumber: true, status: true, model: true, createdAt: true, updatedAt: true, normalizedPath: true, vectorizationInputPath: true, errorMessage: true, batch: { select: { id: true, name: true, status: true, createdAt: true } } } satisfies Prisma.KdpCandidateSelect;
export function candidateCard(candidate: Prisma.KdpCandidateGetPayload<{ select: typeof candidateSelect }>) {
  const { id, subjectId, batchId, variantNumber, status, model, createdAt, updatedAt, errorMessage, batch } = candidate;
  return { id, subjectId, batchId, variantNumber, status, model, createdAt, updatedAt, errorMessage, batch, imageUrl: candidateImageUrl(candidate) };
}

export async function getBookSummary(bookId: string) {
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { id: true, title: true, audience: true, brandId: true, brandOverride: true, defaultVariantCount: true, imageModels: true, outputProfile: true, status: true, lastActivityAt: true, createdAt: true, coverSourceCandidateIds: true, brand: { select: { id: true, name: true } } } });
  if (!book || book.status === 'deleting') throw new ApiError(404, 'BOOK_NOT_FOUND', 'Book not found.');
  const [progress, approvedSubjects, missingPrompts, exportableFinals, exportableSubjects] = await Promise.all([
    bookProgress([bookId]),
    prisma.kdpSubject.count({ where: { bookId, currentPromptRevision: { status: 'approved' } } }),
    prisma.kdpSubject.count({ where: { bookId, OR: [{ currentPromptRevision: null }, { status: 'needs_prompt' }] } }),
    prisma.kdpSubject.count({ where: { bookId, finalSelection: { candidate: ready } } }),
    prisma.kdpSubject.count({ where: { bookId, candidates: { some: ready } } }),
  ]);
  return { ...book, imageModels: resolveBookImageModels(book.imageModels), progress: progress.get(bookId)!, counts: { approvedSubjects, missingPrompts, exportableFinals, exportableSubjects } };
}

export async function getBooks() {
  const books = await prisma.kdpBook.findMany({ where: { status: 'active' }, orderBy: [{ lastActivityAt: 'desc' }, { id: 'asc' }], select: {
    id: true, title: true, createdAt: true, lastActivityAt: true, brand: { select: { id: true, name: true } },
    selectedCover: { select: { id: true, status: true, outputPath: true, updatedAt: true } },
    exports: { where: { status: 'completed', archivePath: { not: '' } }, orderBy: { version: 'desc' }, take: 1, select: exportSelect },
  } });
  const progress = await bookProgress(books.map((book) => book.id));
  // One thumbnail per book is fetched in SQL, never the full candidate history.
  const previews = books.length ? await prisma.$queryRaw<Array<{ bookId: string; id: string; status: string; normalizedPath: string; updatedAt: Date }>>(Prisma.sql`
    SELECT b.id AS "bookId", c.* FROM "kdp_image_studio"."KdpBook" b
    CROSS JOIN LATERAL (
      SELECT c.id, c.status, c."normalizedPath", c."updatedAt"
      FROM "kdp_image_studio"."KdpCandidate" c JOIN "kdp_image_studio"."KdpSubject" s ON s.id = c."subjectId"
      LEFT JOIN "kdp_image_studio"."KdpFinalSelection" f ON f."candidateId" = c.id
      WHERE s."bookId" = b.id AND c.status = 'succeeded' AND c."normalizedPath" IS NOT NULL
      ORDER BY (f.id IS NOT NULL) DESC, s.position, c."createdAt", c.id LIMIT 1
    ) c WHERE b.id IN (${Prisma.join(books.map((book) => book.id))})`) : [];
  return books.map(({ selectedCover, ...book }) => {
    const preview = previews.find((candidate) => candidate.bookId === book.id);
    return { ...book, progress: progress.get(book.id), previewImageUrl: (selectedCover && coverImageUrl(selectedCover)) || (preview ? candidateImageUrl({ ...preview, vectorizationInputPath: null }) : null) };
  });
}

const cursorSchema = z.object({ scope: z.string(), id: z.string(), position: z.number().optional(), createdAt: z.string().datetime().optional(), updatedAt: z.string().datetime().optional(), status: z.string().optional(), revisionNumber: z.number().optional() });
type Cursor = z.infer<typeof cursorSchema>;
export function pagination(url: URL, scope: string, fallback = 12, maximum = 50) {
  const limit = z.coerce.number().int().min(1).max(maximum).parse(url.searchParams.get('limit') ?? fallback);
  let cursor: Cursor | null = null;
  const encoded = url.searchParams.get('cursor');
  if (encoded) {
    try { cursor = cursorSchema.parse(JSON.parse(Buffer.from(encoded, 'base64url').toString())); }
    catch { throw new ApiError(400, 'INVALID_CURSOR', 'The page cursor is invalid.'); }
    if (cursor.scope !== scope) throw new ApiError(400, 'INVALID_CURSOR', 'The page cursor belongs to a different list.');
  }
  return { limit, cursor, scope };
}
function nextCursor(scope: string, row: Omit<Cursor, 'scope'>) { return Buffer.from(JSON.stringify({ scope, ...row })).toString('base64url'); }
function dateAfter(cursor: Cursor | null) {
  if (!cursor) return {};
  if (!cursor.createdAt) throw new ApiError(400, 'INVALID_CURSOR', 'Missing cursor date.');
  const createdAt = new Date(cursor.createdAt);
  return { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: cursor.id } }] };
}
function datePage<T extends { id: string; createdAt: Date }>(rows: T[], page: ReturnType<typeof pagination>) {
  const items = rows.slice(0, page.limit);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > page.limit && last ? nextCursor(page.scope, { id: last.id, createdAt: last.createdAt.toISOString() }) : null };
}

export async function getSubjects(bookId: string, url: URL, review = false) {
  await activeBook(prisma, bookId);
  const filter = z.enum(['all', 'ready', 'missing', 'selected', 'failed', 'attention']).parse(url.searchParams.get('filter') ?? 'all');
  const sort = z.enum(['position', 'activity', 'status']).parse(url.searchParams.get('sort') ?? 'position');
  const page = pagination(url, `${bookId}:${review ? 'review' : 'subjects'}:${filter}:${sort}`, review ? 10 : 25, review ? 12 : 50);
  let after: Prisma.KdpSubjectWhereInput = {};
  const c = page.cursor;
  if (c) {
    if (sort === 'activity') {
      if (!c.updatedAt) throw new ApiError(400, 'INVALID_CURSOR', 'Missing activity cursor.');
      after = { OR: [{ updatedAt: { lt: new Date(c.updatedAt) } }, { updatedAt: new Date(c.updatedAt), id: { lt: c.id } }] };
    } else {
      if (c.position === undefined || (sort === 'status' && c.status === undefined)) throw new ApiError(400, 'INVALID_CURSOR', 'Missing position cursor.');
      const positionAfter = [{ position: { gt: c.position } }, { position: c.position, id: { gt: c.id } }];
      after = sort === 'status' ? { OR: [{ status: { gt: c.status } }, { status: c.status, OR: positionAfter }] } : { OR: positionAfter };
    }
  }
  const rows = await prisma.kdpSubject.findMany({ where: { bookId, AND: [reviewWhere(filter), after] },
    orderBy: sort === 'activity' ? [{ updatedAt: 'desc' }, { id: 'desc' }] : sort === 'status' ? [{ status: 'asc' }, { position: 'asc' }, { id: 'asc' }] : [{ position: 'asc' }, { id: 'asc' }], take: page.limit + 1,
    select: {
      id: true, position: true, rawSubject: true, normalizedName: true, constraints: true, variantNotes: true, status: true, warnings: true, promptError: true, updatedAt: true,
      currentPromptRevision: { select: { id: true, revisionNumber: true, status: true, variantCount: true } },
      _count: { select: { candidates: true, promptRevisions: true } },
      finalSelection: { select: { candidateId: true, ...(review ? { candidate: { select: candidateSelect } } : {}) } },
      ...(review ? { candidates: { orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }], take: 11, select: candidateSelect } } : {}),
    },
  });
  const last = rows.slice(0, page.limit).at(-1);
  return { items: rows.slice(0, page.limit).map((row) => {
    const candidates = 'candidates' in row ? row.candidates as unknown as Prisma.KdpCandidateGetPayload<{ select: typeof candidateSelect }>[] : [];
    const shown = candidates.slice(0, 10);
    const final = row.finalSelection && 'candidate' in row.finalSelection ? row.finalSelection.candidate as unknown as Prisma.KdpCandidateGetPayload<{ select: typeof candidateSelect }> : null;
    const tail = shown.at(-1);
    return { ...row, candidates: shown.map(candidateCard), finalSelection: row.finalSelection ? { candidateId: row.finalSelection.candidateId, ...(final ? { candidate: candidateCard(final) } : {}) } : null,
      candidateCount: row._count.candidates, revisionCount: row._count.promptRevisions,
      candidatesNextCursor: candidates.length > 10 && tail ? nextCursor(`${row.id}:candidates`, { id: tail.id, createdAt: tail.createdAt.toISOString() }) : null,
    };
  }), nextCursor: rows.length > page.limit && last ? nextCursor(page.scope, { id: last.id, position: last.position, updatedAt: last.updatedAt.toISOString(), status: last.status }) : null };
}

export async function getSubjectCandidates(subjectId: string, url: URL) {
  const subject = await prisma.kdpSubject.findUnique({ where: { id: subjectId }, select: { bookId: true } });
  if (!subject) throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
  await activeBook(prisma, subject.bookId);
  const page = pagination(url, `${subjectId}:candidates`, 10, 20);
  const rows = await prisma.kdpCandidate.findMany({ where: { subjectId, ...dateAfter(page.cursor) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: page.limit + 1, select: candidateSelect });
  const result = datePage(rows, page);
  return { ...result, items: result.items.map(candidateCard) };
}

export async function getCandidate(candidateId: string) {
  const candidate = await prisma.kdpCandidate.findUnique({ where: { id: candidateId }, include: { batch: { select: { id: true, name: true, status: true, createdAt: true } }, subject: { select: { bookId: true } }, promptRevision: { include: { variants: { orderBy: { variantNumber: 'asc' } } } }, attempts: { orderBy: { attemptNumber: 'asc' } }, vectorizationAttempts: { orderBy: { attemptNumber: 'asc' } } } });
  if (!candidate) throw new ApiError(404, 'CANDIDATE_NOT_FOUND', 'Candidate not found.');
  await activeBook(prisma, candidate.subject.bookId);
  return { ...candidateCard(candidate), promptUsed: candidate.promptUsed, workingPrompt: resolveCandidatePrompt(candidate), provider: candidate.provider, width: candidate.width, height: candidate.height,
    attempts: candidate.attempts.map(({ attemptNumber, status, startedAt, finishedAt, errorMessage }) => ({ attemptNumber, status, startedAt, finishedAt, errorMessage })),
    vectorizationAttempts: candidate.vectorizationAttempts.map(({ attemptNumber, status, startedAt, finishedAt, errorMessage }) => ({ attemptNumber, status, startedAt, finishedAt, errorMessage })),
  };
}

export async function getPromptRevisions(subjectId: string, url: URL) {
  const subject = await prisma.kdpSubject.findUnique({ where: { id: subjectId }, select: { bookId: true, currentPromptRevisionId: true } });
  if (!subject) throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
  await activeBook(prisma, subject.bookId);
  const page = pagination(url, `${subjectId}:prompts`, 5, 20);
  const rows = await prisma.kdpPromptRevision.findMany({ where: { subjectId, ...dateAfter(page.cursor) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: page.limit + 1, include: { variants: { orderBy: { variantNumber: 'asc' } } } });
  const current = subject.currentPromptRevisionId ? await prisma.kdpPromptRevision.findUnique({ where: { id: subject.currentPromptRevisionId }, include: { variants: { orderBy: { variantNumber: 'asc' } } } }) : null;
  return { ...datePage(rows, page), currentPromptRevisionId: subject.currentPromptRevisionId, current };
}

export async function getBatches(bookId: string, url: URL) {
  await activeBook(prisma, bookId);
  const page = pagination(url, `${bookId}:batches`, 12);
  return datePage(await prisma.kdpGenerationBatch.findMany({ where: { bookId, ...dateAfter(page.cursor) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: page.limit + 1, select: batchSelect }), page);
}
export async function getExports(bookId: string, url: URL) {
  await activeBook(prisma, bookId);
  const page = pagination(url, `${bookId}:exports`, 12);
  return datePage(await prisma.kdpExport.findMany({ where: { bookId, ...dateAfter(page.cursor) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: page.limit + 1, select: exportSelect }), page);
}

export async function getCover(bookId: string, url: URL) {
  const page = pagination(url, `${bookId}:covers`, 12);
  const book = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { title: true, imageModels: true, coverDesign: true, coverPreparationId: true, status: true, brand: { include: { references: { orderBy: { position: 'asc' }, select: { id: true, originalName: true, contentType: true, width: true, height: true, position: true, bytes: true, createdAt: true, updatedAt: true } } } }, coverBrief: true, coverPrompt: true, coverPromptGeneratedAt: true, selectedCoverId: true, coverSourceCandidateIds: true } });
  if (!book || book.status !== 'active') throw new ApiError(404, 'BOOK_NOT_FOUND', 'Book not found.');
  const [sources, covers] = await Promise.all([
    prisma.kdpCandidate.findMany({ where: { id: { in: book.coverSourceCandidateIds }, subject: { bookId } }, select: { ...candidateSelect, subject: { select: { normalizedName: true } } } }),
    prisma.kdpCoverCandidate.findMany({ where: { bookId, ...dateAfter(page.cursor) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: page.limit + 1 }),
  ]);
  const result = datePage(covers, page);
  const savedDesign = coverDesignSchema.safeParse(book.coverDesign);
  const design = savedDesign.success ? savedDesign.data : book.brand ? initialCoverDesign(book, book.brand) : null;
  const operation = book.coverPreparationId ? await prisma.kdpOperation.findFirst({ where: { id: book.coverPreparationId, kind: 'cover_preparation', entityId: bookId } }) : null;
  const prepared = operation?.result as unknown as CoverPreparation | null;
  let stale = false;
  if (prepared) {
    try { stale = (await coverState(bookId, prepared.design)).contextHash !== prepared.contextHash; }
    catch { stale = true; }
  }
  return { brand: book.brand, coverDesign: design, coverPreparation: operation ? { id: operation.id, status: operation.status, error: operation.errorMessage, stale, result: prepared ? publicCoverPreparation(prepared) : null } : null, coverBrief: book.coverBrief, coverPrompt: book.coverPrompt, coverPromptGeneratedAt: book.coverPromptGeneratedAt, selectedCoverId: book.selectedCoverId,
    coverSources: book.coverSourceCandidateIds.flatMap((id) => { const c = sources.find((c) => c.id === id); return c ? [{ candidateId: c.id, subjectId: c.subjectId, subjectName: c.subject.normalizedName, imageUrl: candidateImageUrl(c) }] : []; }),
    coverCandidates: result.items.map((c) => ({ id: c.id, status: c.status, sourceCandidateId: c.sourceCandidateId, sourceSubjectName: c.sourceSubjectName, imageUrl: coverImageUrl(c), selected: c.id === book.selectedCoverId, errorMessage: c.errorMessage, createdAt: c.createdAt, promptUsed: c.promptUsed, model: c.model, variantNumber: c.variantNumber, width: c.width, height: c.height, outputMetadata: c.outputMetadata, hasLayout: Boolean(c.renderedSvgPath) })), nextCursor: result.nextCursor,
  };
}
