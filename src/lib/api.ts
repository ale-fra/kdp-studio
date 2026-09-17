import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from './prisma';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export type Database = Prisma.TransactionClient | typeof prisma;
export function transaction<T>(db: Database, action: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return '$transaction' in db ? db.$transaction(action, { timeout: 30_000 }) : action(db);
}

export async function activeBook(db: Database, bookId: string, lock = false) {
  if (lock) await db.$queryRaw`SELECT id FROM "kdp_image_studio"."KdpBook" WHERE id = ${bookId} FOR UPDATE`;
  const book = await db.kdpBook.findUnique({ where: { id: bookId }, select: { id: true, status: true } });
  if (!book) throw new ApiError(404, 'BOOK_NOT_FOUND', 'Book not found.');
  if (book.status !== 'active') throw new ApiError(409, 'BOOK_INACTIVE', 'This book is not available for changes.');
  return book;
}

export async function boundedBody(request: Request, maximum = 2 * 1024 * 1024) {
  const declared = Number(request.headers.get('content-length'));
  if (declared > maximum) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request is too large.');
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) {
        await reader.cancel();
        throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request is too large.');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size);
}

export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new ApiError(400, 'INVALID_JSON', 'Send an application/json request body.');
  }
  const bytes = await boundedBody(request);
  let value: unknown;
  try { value = JSON.parse(bytes.toString('utf8')); }
  catch { throw new ApiError(400, 'INVALID_JSON', 'Request body is not valid JSON.'); }
  return schema.parse(value);
}

export function errorResponse(error: unknown, requestId = randomUUID()) {
  let failure: ApiError;
  if (error instanceof ApiError) failure = error;
  else if (error instanceof z.ZodError) failure = new ApiError(400, 'INVALID_PAYLOAD', error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; '));
  else if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2003', 'P2025', 'P2034'].includes(error.code)) {
    failure = new ApiError(409, 'STATE_CONFLICT', 'The data changed. Refresh and try again.');
  } else if (error instanceof Error && /^(Book|Subject|Candidate|Brand|Batch|Export|Cover|Reference cover) not found\.$/.test(error.message)) {
    failure = new ApiError(404, `${error.message.split(' not found')[0].toUpperCase().replaceAll(' ', '_')}_NOT_FOUND`, error.message);
  } else if (error instanceof Error && /^(This book is not available|Only |Approve |No subjects|This subject has no|Book deletion started|Book deletion is already|Choose at least|Generate at least|Add at least|Select a brand|Select a generated cover|Generate the|Source drawing|Resolve import errors|Candidate .* is not a ready image|The brand changed|Automatic generation claim)/.test(error.message)) {
    failure = new ApiError(409, 'STATE_CONFLICT', error.message);
  } else if (error instanceof Error && /(?:is required\.|must be|must have|cannot be empty|Provide between|Invalid |Unsupported |is invalid|was not found\.|is not a readable|has no readable|Cover source|Cover sources|Image models|too long|positive number)/i.test(error.message)) {
    failure = new ApiError(400, 'INVALID_PAYLOAD', error.message);
  } else {
    console.error(`API request ${requestId} failed`, error);
    failure = new ApiError(500, 'INTERNAL_ERROR', 'The request could not be completed.');
  }
  return Response.json({ error: { code: failure.code, message: failure.message, requestId } }, { status: failure.status, headers: { 'X-Request-Id': requestId, 'Cache-Control': 'no-store' } });
}

export function apiHandler<C = unknown>(handler: (request: Request, context: C) => Promise<Response>) {
  return async (request: Request, context: C) => {
    const requestId = randomUUID();
    try {
      const response = await handler(request, context);
      response.headers.set('X-Request-Id', requestId);
      return response;
    } catch (error) { return errorResponse(error, requestId); }
  };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  return value;
}
export function fingerprint(value: unknown) { return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex'); }
export function jsonValue(value: unknown): Prisma.InputJsonValue { return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue; }

/** The action and its replay response commit together. No post-commit crash gap. */
export async function idempotent<T>(request: Request, scope: string, input: unknown, action: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  const key = request.headers.get('idempotency-key');
  if (!key || key.length > 160 || !/^[\w.:-]+$/.test(key)) throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Provide an Idempotency-Key of 1–160 letters, numbers, dots, colons, underscores or hyphens.');
  const hash = fingerprint(input);
  return transaction(prisma, async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${scope + ':' + key}, 0))::text`;
    const saved = await tx.kdpApiRequest.findUnique({ where: { scope_key: { scope, key } } });
    if (saved) {
      if (saved.fingerprint !== hash) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'This Idempotency-Key was already used with different input.');
      return saved.response as T;
    }
    const result = await action(tx);
    await tx.kdpApiRequest.create({ data: { scope, key, fingerprint: hash, response: jsonValue(result) } });
    return result;
  });
}
