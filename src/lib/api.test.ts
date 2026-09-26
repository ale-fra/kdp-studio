import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { ApiError, apiHandler, boundedBody, fingerprint, readJson } from './api';
import { batchSchema } from './api-schemas';
import { pagination } from './book-queries';
import { imageResponse } from './image-response';
import { setStorageBackendForTests, type StorageBackend } from './storage';
import { DELETE as deleteCover } from '../app/api/cover-candidates/[id]/route';

const request = (body: string) => new Request('http://test/api/books/book/batches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });

test('cover deletion requires an explicit confirmation', async () => {
  for (const body of ['{}', '{"confirm":false}', '{"confirm":"true"}', '{']) {
    const response = await deleteCover(new Request('http://test/api/cover-candidates/cover', {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body,
    }), { params: Promise.resolve({ id: 'cover' }) });
    assert.equal(response.status, 400);
  }
});

test('malformed JSON and empty selections cannot become all-subject actions', async () => {
  let writes = 0;
  const handler = apiHandler(async (req) => { await readJson(req, batchSchema); writes++; return Response.json({}); });
  for (const body of ['{', '{}', '{"target":{"scope":"selected","subjectIds":[]}}', '{"target":{"scope":"all","subjectIds":["x"]}}']) {
    const response = await handler(request(body), undefined);
    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.equal(typeof payload.error.code, 'string');
    assert.equal(payload.error.requestId, response.headers.get('x-request-id'));
  }
  assert.equal(writes, 0);
  const response = await handler(request('{"target":{"scope":"all"}}'), undefined);
  assert.equal(response.status, 200);
  assert.equal(writes, 1);
});

test('request limits apply to actual streamed bytes without Content-Length', async () => {
  let cancelled = false;
  const body = new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(9)); }, cancel() { cancelled = true; } });
  const req = new Request('http://test/upload', { method: 'POST', body, duplex: 'half' } as RequestInit);
  await assert.rejects(boundedBody(req, 10), (error: unknown) => error instanceof ApiError && error.status === 413);
  assert.equal(cancelled, true);
});

test('validation rejects non-object JSON, unsupported variants and oversized page requests', async () => {
  await assert.rejects(readJson(request('null'), z.object({})));
  await assert.rejects(readJson(request('{"target":{"scope":"all"},"variantCount":6}'), batchSchema));
  assert.throws(() => pagination(new URL('http://test/review?limit=13'), 'review', 10, 12));
  assert.throws(() => pagination(new URL('http://test/review?cursor=bad'), 'review'));
  const cursor = Buffer.from(JSON.stringify({ scope: 'another-book', id: 'subject' })).toString('base64url');
  assert.throws(() => pagination(new URL(`http://test/review?cursor=${cursor}`), 'review'));
});

test('idempotency fingerprints ignore object key order but preserve meaningful input', () => {
  assert.equal(fingerprint({ a: 1, b: { c: 2, d: 3 } }), fingerprint({ b: { d: 3, c: 2 }, a: 1 }));
  assert.notEqual(fingerprint({ ids: ['a', 'b'] }), fingerprint({ ids: ['b', 'a'] }));
});

test('versioned final images cache privately, stale versions fail and staging revalidates', async (t) => {
  let reads = 0;
  setStorageBackendForTests({ get: async () => { reads++; return { buffer: Buffer.from('<svg/>'), contentType: 'image/svg+xml' }; } } as unknown as StorageBackend);
  t.after(() => setStorageBackendForTests(null));
  const input = { objectKey: 'kdp-image-studio/books/test/candidate.svg', version: 'svg-2', contentType: 'image/svg+xml', permanent: true };
  await assert.rejects(imageResponse(new Request('http://test/image?v=png-1'), input), (error: unknown) => error instanceof ApiError && error.status === 404);
  assert.equal(reads, 0);
  const response = await imageResponse(new Request('http://test/image?v=svg-2'), input);
  assert.equal(response.headers.get('cache-control'), 'private, max-age=31536000, immutable');
  const unchanged = await imageResponse(new Request('http://test/image?v=svg-2', { headers: { 'If-None-Match': response.headers.get('etag')! } }), input);
  assert.equal(unchanged.status, 304);
  assert.equal(reads, 1);
  const staging = await imageResponse(new Request('http://test/image?v=svg-2'), { ...input, permanent: false });
  assert.equal(staging.headers.get('cache-control'), 'private, no-cache');
});
