import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { prisma } from './prisma';
import { ApiError } from './api';
import { setStorageBackendForTests, type StorageBackend } from './storage';
import { initialCoverDesign, type CoverPreparation } from './cover-design';
import { coverState, publicCoverPreparation, queueCoverPreparation, processQueuedCoverPreparations, queueApprovedCovers } from './cover-workflow';
import { processQueuedCovers } from './cover-generation-service';

test('PostgreSQL covers: approval, immutable inputs, model variants and provider requests', { skip: process.env.KDP_API_DB_TEST !== '1' }, async (t) => {
  t.after(() => prisma.$disconnect());
  const objects = new Map<string, Buffer>();
  let failRenderWrites = false;
  const backend: StorageBackend = {
    ensureBucket: async () => {},
    put: async (key, contents) => {
      if (failRenderWrites && /\/covers\/[^/]+\/[^/]+\.png$/.test(key) && !key.endsWith('-artwork.png')) throw new Error('Simulated export write failure');
      objects.set(key, Buffer.from(contents));
    },
    get: async (key) => { const buffer = objects.get(key); if (!buffer) throw new Error('Asset unavailable'); return { buffer }; },
    head: async (key) => { if (!objects.has(key)) throw new Error('Missing'); return {}; },
    removeObject: async (key) => { objects.delete(key); },
    removePrefix: async (prefix) => { for (const key of objects.keys()) if (key.startsWith(`${prefix}/`)) objects.delete(key); },
  };
  setStorageBackendForTests(backend);
  const before = { AI_PROVIDER: process.env.AI_PROVIDER, OPENAI_BASE_URL: process.env.OPENAI_BASE_URL, OPENAI_OAUTH_IMAGE_QUALITY: process.env.OPENAI_OAUTH_IMAGE_QUALITY, OPENAI_OAUTH_IMAGE_SIZE: process.env.OPENAI_OAUTH_IMAGE_SIZE };
  Object.assign(process.env, { AI_PROVIDER: 'openai_oauth_bridge', OPENAI_BASE_URL: 'http://cover-test.invalid/v1', OPENAI_OAUTH_IMAGE_QUALITY: 'low', OPENAI_OAUTH_IMAGE_SIZE: '1024x1024' });
  const raster = await sharp({ create: { width: 1024, height: 1328, channels: 3, background: '#e8d8b8' } }).png().toBuffer();
  let providerRaster = raster;
  const requests: FormData[] = [];
  let textCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    if (String(url).endsWith('/chat/completions')) {
      textCalls++;
      return Response.json({ choices: [{ message: { content: JSON.stringify({ prompt: 'Prepared prompt draft' }) } }] });
    }
    requests.push(options!.body as FormData);
    return Response.json({ data: [{ b64_json: providerRaster.toString('base64') }], model: 'provider-reported-model', quality: 'medium' });
  });
  const rollback = new Error('rollback cover test');
  const actual = prisma.$transaction.bind(prisma);
  try {
    await actual(async (tx) => {
      const target = prisma as unknown as Record<string, unknown>;
      const source = tx as unknown as Record<string, unknown>;
      const keys = ['kdpBook', 'kdpBrand', 'kdpBrandReference', 'kdpCandidate', 'kdpCoverCandidate', 'kdpCoverAttempt', 'kdpOperation', '$queryRaw'];
      const previous = new Map(keys.map((key) => [key, target[key]]));
      const oldTransaction = target.$transaction;
      for (const key of keys) target[key] = key === '$queryRaw' ? tx.$queryRaw.bind(tx) : source[key];
      target.$transaction = (action: unknown) => typeof action === 'function' ? action(tx) : Promise.all(action as Promise<unknown>[]);
      try {
        const brand = await tx.kdpBrand.create({ data: { name: `Cover regression ${randomUUID()}`, artDirectorPrompt: 'Simple', coverStylePrompt: 'Pastel flat colors', coverWidth: 850, coverHeight: 1100, coverUnit: 'px' } });
        const refKey = `kdp-image-studio/brands/${brand.id}/reference.png`;
        objects.set(refKey, raster);
        const ref = await tx.kdpBrandReference.create({ data: { brandId: brand.id, storagePath: refKey, originalName: 'Spring.png', contentType: 'image/png', width: 1024, height: 1328, bytes: raster.length, position: 1 } });
        const book = await tx.kdpBook.create({ data: { title: 'Cover regression (rollback)', brandId: brand.id, globalDirections: '', storagePath: 'unused', imageModels: ['gpt-image-2', 'gpt-image-2.5-flare'] } });
        const subject = await tx.kdpSubject.create({ data: { bookId: book.id, position: 1, rawSubject: 'Sundae', normalizedName: 'Sundae', slug: 'sundae', status: 'ready' } });
        const revision = await tx.kdpPromptRevision.create({ data: { subjectId: subject.id, revisionNumber: 1, sourceRawSubject: 'Sundae', sourceDirections: '', canonicalPrompt: 'Sundae', variantCount: 1 } });
        const batch = await tx.kdpGenerationBatch.create({ data: { bookId: book.id, name: 'Fixture', variantCount: 1, status: 'completed' } });
        const membership = await tx.kdpBatchSubject.create({ data: { batchId: batch.id, subjectId: subject.id, promptRevisionId: revision.id, variantCount: 1 } });
        const sourceKey = `kdp-image-studio/books/${book.id}/source.svg`;
        objects.set(sourceKey, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="140"><rect width="100" height="140" fill="white"/><circle cx="50" cy="70" r="40" fill="white" stroke="black"/></svg>'));
        const candidate = await tx.kdpCandidate.create({ data: { subjectId: subject.id, batchId: batch.id, batchSubjectId: membership.id, promptRevisionId: revision.id, variantNumber: 1, promptUsed: 'Original', status: 'succeeded', normalizedPath: sourceKey } });
        await tx.kdpBook.update({ where: { id: book.id }, data: { coverSourceCandidateIds: [candidate.id] } });
        const design = initialCoverDesign(book, { references: [ref], coverDefaults: { subtitle: 'for Seniors', footer: 'LARGE PRINT', author: 'Emily Cartwright' } });
        design.settings.variantCount = 2;
        const queued = await queueCoverPreparation(book.id, { design }, tx);
        assert.equal(await processQueuedCoverPreparations(book.id), 1);
        const operation = await tx.kdpOperation.findUniqueOrThrow({ where: { id: queued.operationId } });
        assert.equal(operation.status, 'completed', operation.errorMessage || '');
        const prepared = operation.result as unknown as CoverPreparation;
        assert.equal((await coverState(book.id, prepared.design, tx)).contextHash, prepared.contextHash, 'jsonb field ordering must not mark an unchanged preparation stale');
        assert.equal(JSON.stringify(publicCoverPreparation(prepared).design), JSON.stringify(design));
        assert.equal(prepared.prompts[0].snapshot.inputs.length, 2);
        const exact = '  My approved prompt\nLARGE PRINT\nEmily Cartwright\n';
        const input = { preparationId: prepared.id, design, approved: true as const, prompts: [{ sourceCandidateId: candidate.id, prompt: exact }] };
        await assert.rejects(queueApprovedCovers(book.id, { ...input, design: { ...design, content: { ...design.content, author: 'Different' } } }, tx), (e: unknown) => e instanceof ApiError && e.code === 'COVER_PROMPT_STALE');
        const covers = await queueApprovedCovers(book.id, input, tx);
        assert.equal(covers.coverCandidateIds.length, 4);
        assert.equal(textCalls, 1, 'approval must never rewrite the prompt');
        assert.equal(await tx.kdpCoverCandidate.count({ where: { bookId: book.id, promptUsed: exact } }), 4);
        assert.equal((await tx.kdpBook.findUniqueOrThrow({ where: { id: book.id } })).selectedCoverId, null);
        await tx.kdpBrand.update({ where: { id: brand.id }, data: { coverStylePrompt: 'Changed after approval' } });
        await assert.rejects(queueApprovedCovers(book.id, input, tx), (e: unknown) => e instanceof ApiError && e.code === 'COVER_PROMPT_STALE');
        objects.delete(refKey); objects.delete(sourceKey);
        assert.equal(await processQueuedCovers(book.id), 4);
        const completed = await tx.kdpCoverCandidate.findMany({ where: { bookId: book.id } });
        assert.ok(completed.every((c) => c.status === 'succeeded'), completed.map((c) => c.errorMessage).join('\n'));
        assert.deepEqual([...new Set(completed.map((c) => c.model))].sort(), ['gpt-image-2', 'gpt-image-2.5-flare']);
        assert.ok(completed.every((c) => c.width === 850 && c.height === 1100));
        assert.equal(requests.length, 4);
        for (const request of requests) {
          assert.equal(request.get('prompt'), exact);
          assert.equal(request.get('quality'), 'high');
          assert.equal(request.get('size'), '1024x1328');
          const images = request.getAll('image[]') as File[];
          assert.equal(images.length, 2);
          assert.match(images[0].name, /^reference-/);
          assert.match(images[1].name, /^subject-/);
        }
        await tx.kdpBook.update({ where: { id: book.id }, data: { selectedCoverId: completed[0].id } });
        objects.set(refKey, raster);
        objects.set(sourceKey, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="260"><rect width="200" height="260" fill="white"/><ellipse cx="100" cy="130" rx="60" ry="70" fill="#f8a8bf" stroke="black" stroke-width="5"/></svg>'));
        providerRaster = await sharp(objects.get(sourceKey)!).png().toBuffer();
        const seriesDesign = { ...design, content: { ...design.content, titleLines: ['EASY', 'SUMMER', 'COLORING BOOK'] }, settings: { ...design.settings, mode: 'series' as const, models: ['gpt-image-2' as const], variantCount: 1 } };
        const seriesPreparation = await queueCoverPreparation(book.id, { design: seriesDesign, method: 'manual' }, tx);
        await processQueuedCoverPreparations(book.id);
        assert.equal(textCalls, 1, 'manual preparation must not invoke a text model');
        const seriesRequest = await queueApprovedCovers(book.id, { preparationId: seriesPreparation.operationId, design: seriesDesign, approved: true, prompts: [{ sourceCandidateId: candidate.id, prompt: 'One flat pastel subject on pure white. No text.' }] }, tx);
        const seriesId = seriesRequest.coverCandidateIds[0];
        failRenderWrites = true;
        await processQueuedCovers(book.id);
        const failedRender = await tx.kdpCoverCandidate.findUniqueOrThrow({ where: { id: seriesId } });
        assert.equal(failedRender.status, 'queued_v2');
        assert.match(failedRender.errorMessage || '', /Simulated export write failure/);
        assert.ok(failedRender.artworkPath && objects.has(failedRender.artworkPath), 'the paid artwork must survive a composition failure');
        assert.equal(requests.length, 5);
        failRenderWrites = false;
        await tx.kdpCoverCandidate.update({ where: { id: seriesId }, data: { availableAt: new Date(0) } });
        await processQueuedCovers(book.id);
        const seriesCover = await tx.kdpCoverCandidate.findUniqueOrThrow({ where: { id: seriesId } });
        assert.equal(seriesCover.status, 'succeeded', seriesCover.errorMessage || '');
        assert.equal(seriesCover.attemptCount, 2);
        assert.equal(requests.length, 5, 'a composition retry must reuse saved artwork without another image request');
        assert.ok(seriesCover.renderedSvgPath);
        assert.match(objects.get(seriesCover.renderedSvgPath!)!.toString(), />Emily Cartwright<\/text>/);
        assert.equal((seriesCover.outputMetadata as { reportedModel: string }).reportedModel, 'provider-reported-model');
        assert.equal((seriesCover.outputMetadata as { reportedQuality: string }).reportedQuality, 'medium');
        assert.equal((seriesCover.outputMetadata as { requestedQuality: string }).requestedQuality, 'high');
        assert.equal((await tx.kdpBook.findUniqueOrThrow({ where: { id: book.id } })).selectedCoverId, completed[0].id);
      } finally {
        for (const [key, value] of previous) target[key] = value;
        target.$transaction = oldTransaction;
      }
      throw rollback;
    }, { timeout: 90_000 });
  } catch (error) { if (error !== rollback) throw error; }
  finally {
    setStorageBackendForTests(null);
    for (const [key, value] of Object.entries(before)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
