import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { prisma } from './prisma';
import { ApiError, activeBook, jsonValue, transaction, type Database } from './api';
import { createAiProvider } from './ai/openai-oauth';
import { buildDeterministicCoverPrompt, type CoverPromptInput } from './cover-prompt';
import { bookStoragePath, joinStorageKey, readStorageObject, writeStorageFile, removeStoragePrefix } from './storage';
import { coverDesignSchema, coverGeometry, coverRequestSize, type CoverAsset, type CoverDesign, type CoverPreparation, type CoverSnapshot, type PreparedCover } from './cover-design';

export const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

export async function coverState(bookId: string, design: CoverDesign, db: Database = prisma) {
  // PostgreSQL jsonb reorders object keys. Normalize before fingerprinting so
  // reading a saved preparation does not invalidate an unchanged design.
  design = coverDesignSchema.parse(design);
  const book = await db.kdpBook.findUnique({ where: { id: bookId }, include: { brand: { include: { references: { orderBy: { position: 'asc' } } } } } });
  if (!book || book.status !== 'active') throw new ApiError(404, 'BOOK_NOT_FOUND', 'Book not found.');
  const brand = book.brand;
  if (!brand?.coverStylePrompt) throw new ApiError(409, 'COVER_STYLE_REQUIRED', 'Select a Brand with an approved cover style first.');
  const references = design.referenceIds.map((id) => {
    const reference = brand.references.find((r) => r.id === id);
    if (!reference) throw new ApiError(409, 'COVER_REFERENCE_CHANGED', 'A selected reference is unavailable. Choose the references again.');
    return reference;
  });
  if (!book.coverSourceCandidateIds.length) throw new ApiError(409, 'COVER_SOURCE_REQUIRED', 'Choose at least one ready drawing on Review.');
  const rows = await db.kdpCandidate.findMany({ where: { id: { in: book.coverSourceCandidateIds }, subject: { bookId } }, include: { subject: { select: { normalizedName: true } } } });
  const sources = book.coverSourceCandidateIds.map((id) => {
    const source = rows.find((r) => r.id === id);
    if (!source || source.status !== 'succeeded' || !source.normalizedPath) throw new ApiError(409, 'COVER_SOURCE_CHANGED', 'A source drawing is no longer ready. Choose the drawings again.');
    return source;
  });
  const geometry = coverGeometry(brand);
  const requestedSize = coverRequestSize(geometry, design.settings.resolution);
  const contextHash = digest(JSON.stringify({ title: book.title, brandOverride: book.brandOverride, brandId: brand.id, brandVersion: brand.updatedAt, geometry, design,
    references: references.map((r) => [r.id, r.storagePath, r.updatedAt]), sources: sources.map((s) => [s.id, s.normalizedPath, s.subject.normalizedName]),
  }));
  return { book, brand, references, sources, geometry, requestedSize, contextHash };
}

export async function queueCoverPreparation(bookId: string, input: { design: CoverDesign; method?: 'prepared' | 'manual' }, db: Database = prisma) {
  const design = coverDesignSchema.parse(input.design);
  return transaction(db, async (tx) => {
    await activeBook(tx, bookId, true);
    const state = await coverState(bookId, design, tx);
    const pending = await tx.kdpOperation.count({ where: { kind: 'cover_preparation', entityId: bookId, status: { in: ['queued', 'running'] } } });
    if (pending) throw new ApiError(409, 'COVER_PREPARING', 'Cover prompts are already being prepared.');
    const operation = await tx.kdpOperation.create({ data: { kind: 'cover_preparation', entityId: bookId, input: jsonValue({ design, contextHash: state.contextHash, method: input.method || 'prepared' }) } });
    await tx.kdpBook.update({ where: { id: bookId }, data: { coverDesign: jsonValue(design), coverBrief: design.brief, coverPreparationId: operation.id, lastActivityAt: new Date() } });
    return { operationId: operation.id, status: 'queued' };
  });
}

async function freezeInput(folder: string, id: string, label: string, path: string, role: CoverAsset['role']): Promise<CoverAsset> {
  let buffer: Buffer;
  try {
    const source = await readStorageObject(path);
    buffer = await sharp(source.buffer, { failOn: 'error' }).rotate().flatten({ background: '#ffffff' })
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  } catch { throw new ApiError(409, 'COVER_INPUT_UNAVAILABLE', `The ${role === 'reference' ? 'reference cover' : 'subject drawing'} “${label}” could not be read. Restore it before preparing covers.`); }
  const key = joinStorageKey(folder, `${role}-${id}.png`);
  await writeStorageFile(key, buffer, 'image/png');
  return { id, label, role, path: key, sha256: digest(buffer), contentType: 'image/png' };
}

export async function processQueuedCoverPreparations(bookId?: string) {
  const now = new Date();
  const eligible = { kind: 'cover_preparation', ...(bookId ? { entityId: bookId } : {}), OR: [{ status: 'queued' }, { status: 'running', leaseExpiresAt: { lt: now } }] };
  const op = await prisma.kdpOperation.findFirst({ where: eligible, orderBy: { createdAt: 'asc' } });
  if (!op) return 0;
  const leaseToken = randomUUID();
  const lease = () => new Date(Date.now() + 5 * 60_000);
  if (!(await prisma.kdpOperation.updateMany({ where: { id: op.id, ...eligible }, data: { status: 'running', leaseToken, leaseExpiresAt: lease() } })).count) return 0;
  const folder = joinStorageKey(bookStoragePath(op.entityId), 'cover-inputs', op.id, leaseToken);
  const heartbeat = setInterval(() => { void prisma.kdpOperation.updateMany({ where: { id: op.id, leaseToken }, data: { leaseExpiresAt: lease() } }).catch(() => undefined); }, 30_000);
  let retained = false;
  try {
    const input = op.input as unknown as { design: CoverDesign; contextHash: string; method: 'prepared' | 'manual' };
    const design = coverDesignSchema.parse(input.design);
    const state = await coverState(op.entityId, design);
    if (state.contextHash !== input.contextHash) throw new Error('The cover inputs changed. Prepare and review the prompts again.');
    const references = await Promise.all(state.references.map((r) => freezeInput(folder, r.id, r.originalName, r.storagePath, 'reference')));
    const prompts: PreparedCover[] = [];
    for (const source of state.sources) {
      const subject = await freezeInput(folder, source.id, source.subject.normalizedName, source.normalizedPath!, 'subject');
      const promptInput: CoverPromptInput = {
        ...state.geometry, bookTitle: state.book.title, brandName: state.brand.name, brandDescription: state.brand.description,
        bookOverride: state.book.brandOverride, coverStylePrompt: state.brand.coverStylePrompt!, coverSubject: source.subject.normalizedName,
        coverBrief: design.brief, content: design.content, mode: design.settings.mode,
      };
      let method: CoverSnapshot['method'] = input.method;
      let prompt = '';
      let warning: string | undefined;
      if (method !== 'manual') {
        try {
          prompt = await createAiProvider().prepareCoverPrompt(promptInput);
          if (!prompt.trim()) throw new Error('Empty cover prompt');
          if (process.env.KDP_COVER_PROMPT_USE_LLM === 'false' || process.env.AI_PROVIDER === 'mock') {
            method = 'fallback';
            warning = 'AI prompt preparation is disabled. This is a template draft; review or replace it before generating.';
          }
        } catch {
          prompt = buildDeterministicCoverPrompt(promptInput);
          method = 'fallback';
          warning = 'AI prompt preparation was unavailable. This is a fallback draft; review or replace it before generating.';
        }
      }
      const snapshot: CoverSnapshot = {
        version: 1, preparationId: op.id, contextHash: state.contextHash, brandId: state.brand.id, brandName: state.brand.name,
        style: state.brand.coverStylePrompt!, design, geometry: state.geometry, requestedSize: state.requestedSize,
        inputs: [...references, subject], sourceCandidateId: source.id, sourceSubjectName: source.subject.normalizedName, method,
      };
      prompts.push({ sourceCandidateId: source.id, sourceSubjectName: source.subject.normalizedName, prompt, method, ...(warning ? { warning } : {}), snapshot });
    }
    const preparation: CoverPreparation = { id: op.id, contextHash: state.contextHash, design, prompts };
    retained = await transaction(prisma, async (tx) => {
      await activeBook(tx, op.entityId, true);
      const current = await coverState(op.entityId, design, tx);
      if (current.contextHash !== state.contextHash || current.book.coverPreparationId !== op.id) throw new Error('The cover inputs changed. Prepare and review the prompts again.');
      const completed = Boolean((await tx.kdpOperation.updateMany({ where: { id: op.id, status: 'running', leaseToken }, data: { status: 'completed', result: jsonValue(preparation), leaseToken: null, leaseExpiresAt: null } })).count);
      if (completed) await tx.kdpBook.update({ where: { id: op.entityId }, data: { lastActivityAt: new Date() } });
      return completed;
    });
  } catch (error) {
    await prisma.kdpOperation.updateMany({ where: { id: op.id, leaseToken }, data: { status: 'failed', errorMessage: error instanceof Error ? error.message : 'Cover preparation failed.', leaseToken: null, leaseExpiresAt: null } });
  } finally {
    clearInterval(heartbeat);
    if (!retained) await removeStoragePrefix(folder).catch(() => undefined);
  }
  return 1;
}

export type CoverGenerationInput = {
  preparationId: string; approved: true; design: CoverDesign;
  prompts: { sourceCandidateId: string; prompt: string }[];
};

export async function queueApprovedCovers(bookId: string, input: CoverGenerationInput, db: Database = prisma) {
  return transaction(db, async (tx) => {
    await activeBook(tx, bookId, true);
    if (input.approved !== true) throw new ApiError(409, 'COVER_APPROVAL_REQUIRED', 'Review and approve the final prompts first.');
    const design = coverDesignSchema.parse(input.design);
    const state = await coverState(bookId, design, tx);
    const op = await tx.kdpOperation.findFirst({ where: { id: input.preparationId, kind: 'cover_preparation', entityId: bookId, status: 'completed' } });
    const prepared = op?.result as unknown as CoverPreparation | undefined;
    if (!prepared || state.book.coverPreparationId !== prepared.id || state.contextHash !== prepared.contextHash) throw new ApiError(409, 'COVER_PROMPT_STALE', 'The cover inputs changed. Prepare and review the prompts again.');
    if (input.prompts.length !== prepared.prompts.length || new Set(input.prompts.map((p) => p.sourceCandidateId)).size !== prepared.prompts.length) throw new ApiError(400, 'COVER_PROMPTS_REQUIRED', 'Provide exactly one reviewed prompt per selected drawing.');
    const ids: string[] = [];
    for (const source of prepared.prompts) {
      const approved = input.prompts.find((p) => p.sourceCandidateId === source.sourceCandidateId);
      if (!approved?.prompt.trim() || approved.prompt.length > 30_000) throw new ApiError(400, 'COVER_PROMPTS_REQUIRED', 'Each drawing needs a complete prompt of at most 30000 characters.');
      for (const model of design.settings.models) for (let variantNumber = 1; variantNumber <= design.settings.variantCount; variantNumber++) {
        const candidate = await tx.kdpCoverCandidate.create({ data: {
          bookId, sourceCandidateId: source.sourceCandidateId, sourceSubjectName: source.sourceSubjectName,
          promptUsed: approved.prompt, model, provider: createAiProvider({ model }).name, variantNumber,
          // Older deployed workers must not claim requests they cannot replay.
          status: 'queued_v2',
          inputSnapshot: jsonValue({ ...source.snapshot, method: approved.prompt === source.prompt ? source.method : 'manual' }),
        }, select: { id: true } });
        ids.push(candidate.id);
      }
    }
    await tx.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
    return { coverCandidateIds: ids };
  });
}

export function publicCoverPreparation(preparation: CoverPreparation) {
  return { ...preparation, design: coverDesignSchema.parse(preparation.design), prompts: preparation.prompts.map(({ sourceCandidateId, sourceSubjectName, prompt, method, warning }) => ({ sourceCandidateId, sourceSubjectName, prompt, method, warning })) };
}
