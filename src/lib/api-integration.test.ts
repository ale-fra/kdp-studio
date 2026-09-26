import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { unzipSync } from 'fflate';
import { prisma } from './prisma';
import { ApiError, idempotent } from './api';
import { createBookWithImport } from './book-service';
import { getBookSummary, getSubjects, getSubjectCandidates, getCandidate, getCover, resolveTargets } from './book-queries';
import { queueBookExport, processQueuedExports, retryExport } from './exporter';
import { setFinalSelection } from './selection-service';
import { retryCandidate } from './generation-service';
import { approvePrompts, savePromptRevision } from './prompt-service';
import { queuePromptOperation, finishPromptOperation, getOperation, queueCoverStyle, processQueuedStyles } from './operation-service';
import sharp from 'sharp';
import { coverStoragePath, setStorageBackendForTests, type StorageBackend } from './storage';
import { GET as statusGET } from '../app/api/books/[bookId]/status/route';
import { POST as batchPOST } from '../app/api/books/[bookId]/batches/route';
import { DELETE as coverDELETE } from '../app/api/cover-candidates/[id]/route';

/** All rows remain uncommitted and are rolled back, so real workers cannot claim them. */
test('PostgreSQL: bounded reads, ETag, idempotency, immutable export and recovery', { skip: process.env.KDP_API_DB_TEST !== '1' }, async (t) => {
  t.after(() => prisma.$disconnect());
  const rollback = new Error('intentional test rollback');
  const objects = new Map<string, Buffer>();
  let removalFailure: string | null = null;
  const backend = {
    ensureBucket: async () => {},
    get: async (key: string) => { const buffer = objects.get(key); if (!buffer) throw new Error('Test asset missing'); return { buffer, contentType: key.endsWith('.svg') ? 'image/svg+xml' : 'application/zip' }; },
    put: async (key: string, buffer: Uint8Array | string) => { objects.set(key, Buffer.from(buffer)); },
    removeObject: async (key: string) => {
      if (key === removalFailure) throw new Error('Object storage unavailable');
      objects.delete(key);
    },
  } as unknown as StorageBackend;
  setStorageBackendForTests(backend);
  const actual = prisma.$transaction.bind(prisma);
  const originalProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = 'mock';
  let bookId = '';
  try {
    await actual(async (tx) => {
      // Route/service queries use the same real transaction, including its SQL triggers.
      const target = prisma as unknown as Record<string, unknown>;
      const source = tx as unknown as Record<string, unknown>;
      const keys = ['kdpBook', 'kdpBrand', 'kdpBrandReference', 'kdpSubject', 'kdpImport', 'kdpPromptRevision', 'kdpPromptVariant', 'kdpCandidate', 'kdpGenerationBatch', 'kdpBatchSubject', 'kdpFinalSelection', 'kdpExport', 'kdpExportItem', 'kdpApiRequest', 'kdpOperation', 'kdpCoverCandidate', '$queryRaw'];
      const previous = new Map(keys.map((key) => [key, target[key]]));
      const values = new Map(keys.map((key) => [key, key === '$queryRaw' ? tx.$queryRaw.bind(tx) : source[key]]));
      const oldTransaction = target.$transaction;
      for (const [key, value] of values) target[key] = value;
      target.$transaction = (action: unknown) => typeof action === 'function' ? action(tx) : Promise.all(action as Promise<unknown>[]);
      try {
        const input = { title: `API regression (rollback) ${randomUUID()}`, sourceText: 'Regression fixture', sourceFormat: 'text' as const, imageModels: ['gpt-image-2'], subjects: Array.from({ length: 53 }, (_, index) => ({ rawSubject: `Subject ${index + 1}` })) };
        const request = new Request('http://test/api/books/from-import', { method: 'POST', headers: { 'Idempotency-Key': randomUUID() } });
        const created = await idempotent(request, 'test:import', input, (db) => createBookWithImport(input, db));
        bookId = created.book.id;
        const replay = await idempotent(request, 'test:import', input, (db) => createBookWithImport(input, db));
        assert.equal(replay.book.id, bookId);
        assert.equal(await tx.kdpSubject.count({ where: { bookId } }), 53);
        await assert.rejects(idempotent(request, 'test:import', { ...input, title: 'Changed' }, (db) => createBookWithImport(input, db)), (error: unknown) => error instanceof ApiError && error.code === 'IDEMPOTENCY_CONFLICT');

        await tx.kdpSubject.updateMany({ where: { bookId }, data: { status: 'ready' } });
        const subject = created.subjects[0];
        const revision = await tx.kdpPromptRevision.create({ data: { subjectId: subject.id, revisionNumber: 1, sourceRawSubject: subject.rawSubject, sourceDirections: '', canonicalPrompt: 'FULL_PROMPT_HISTORY', variantCount: 5, status: 'approved', variants: { create: Array.from({ length: 5 }, (_, i) => ({ variantNumber: i + 1, prompt: `Variant ${i}` })) } } });
        await tx.kdpSubject.update({ where: { id: subject.id }, data: { currentPromptRevisionId: revision.id } });
        const candidates: string[] = [];
        for (let batchNumber = 0; batchNumber < 5; batchNumber++) {
          const batch = await tx.kdpGenerationBatch.create({ data: { bookId, name: `History ${batchNumber}`, variantCount: 5, status: 'completed' } });
          const membership = await tx.kdpBatchSubject.create({ data: { batchId: batch.id, subjectId: subject.id, promptRevisionId: revision.id, variantCount: 5 } });
          for (let variantNumber = 1; variantNumber <= 5; variantNumber++) {
            const candidate = await tx.kdpCandidate.create({ data: { subjectId: subject.id, batchId: batch.id, batchSubjectId: membership.id, promptRevisionId: revision.id, variantNumber, model: 'gpt-image-2', promptUsed: 'FULL_PROMPT_HISTORY', status: 'succeeded', normalizedPath: `kdp-image-studio/books/${bookId}/${batchNumber}-${variantNumber}.svg`, width: 100, height: 120 } });
            candidates.push(candidate.id);
            objects.set(candidate.normalizedPath!, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="120"><rect x="10" y="10" width="80" height="100" fill="white" stroke="black"/></svg>'));
          }
        }
        const summary = await getBookSummary(bookId);
        assert.equal(summary.progress.subjectCount, 53);
        assert.equal(summary.progress.readyCandidateCount, 25);
        assert.equal('subjects' in summary, false);
        const page = await getSubjects(bookId, new URL('http://test/review?limit=10'), true);
        assert.equal(page.items.length, 10);
        assert.equal(page.items[0].candidates.length, 10);
        assert.equal(page.items[0].candidateCount, 25);
        assert.equal(JSON.stringify(page).includes('FULL_PROMPT_HISTORY'), false);
        const second = await getSubjects(bookId, new URL(`http://test/review?limit=10&cursor=${page.nextCursor}`), true);
        assert.equal(second.items[0].position, 11);
        assert.equal(second.items.some((item) => page.items.some((first) => first.id === item.id)), false);
        const older = await getSubjectCandidates(subject.id, new URL(`http://test/candidates?cursor=${page.items[0].candidatesNextCursor}`));
        assert.equal(older.items.length, 10);
        assert.equal(older.items.some((item) => page.items[0].candidates.some((first) => first.id === item.id)), false);
        assert.equal((await getCandidate(candidates[0])).promptUsed, 'FULL_PROMPT_HISTORY');
        assert.equal((await resolveTargets(tx, bookId, { scope: 'all' })).length, 53);

        const context = { params: Promise.resolve({ bookId }) };
        const initialStatus = await statusGET(new Request('http://test/status'), context);
        const unchanged = await statusGET(new Request('http://test/status', { headers: { 'If-None-Match': initialStatus.headers.get('etag')! } }), context);
        assert.equal(unchanged.status, 304);
        await setFinalSelection(subject.id, candidates[0]);
        const selected = await statusGET(new Request('http://test/status', { headers: { 'If-None-Match': initialStatus.headers.get('etag')! } }), context);
        assert.equal(selected.status, 200);
        await setFinalSelection(subject.id, candidates[1]);
        const reselection = await statusGET(new Request('http://test/status', { headers: { 'If-None-Match': selected.headers.get('etag')! } }), context);
        assert.equal(reselection.status, 200, 'changing a final invalidates ETag even when counters are unchanged');

        const beforeBatches = await tx.kdpGenerationBatch.count({ where: { bookId } });
        const malformed = await batchPOST(new Request('http://test/batches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' }), context);
        assert.equal(malformed.status, 400);
        assert.equal(await tx.kdpGenerationBatch.count({ where: { bookId } }), beforeBatches);

        const exported = await queueBookExport(bookId, 'clean_line_art', 'finals', { width: 500, height: 650, unit: 'px' }, tx);
        await setFinalSelection(subject.id, candidates[2]);
        await tx.kdpSubject.update({ where: { id: subject.id }, data: { rawSubject: 'Changed after export' } });
        const frozen = await tx.kdpExport.findUniqueOrThrow({ where: { id: exported.id } });
        assert.equal((frozen.manifest as { subjects: Array<{ candidateId: string; subject: string }> }).subjects[0].candidateId, candidates[1]);
        assert.equal((frozen.manifest as { subjects: Array<{ subject: string }> }).subjects[0].subject, subject.rawSubject);
        assert.equal(await processQueuedExports(bookId), 1);
        const finished = await tx.kdpExport.findUniqueOrThrow({ where: { id: exported.id } });
        assert.equal(finished.status, 'completed', finished.errorMessage || undefined);
        const archive = unzipSync(objects.get(finished.archivePath)!);
        assert.equal(Object.keys(archive).filter((path) => path.endsWith('.svg')).length, 1);
        assert.equal(Object.keys(archive).filter((path) => path.endsWith('.png')).length, 1);
        assert.equal(Object.keys(archive).filter((path) => path.endsWith('.pdf')).length, 1);
        assert.equal(await processQueuedExports(bookId), 0);

        const retry = await queueBookExport(bookId, 'clean_line_art', 'finals', { width: 500, height: 650, unit: 'px' }, tx);
        const currentCandidate = await tx.kdpCandidate.findUniqueOrThrow({ where: { id: candidates[2] } });
        const source = objects.get(currentCandidate.normalizedPath!)!;
        objects.delete(currentCandidate.normalizedPath!);
        await processQueuedExports(bookId);
        assert.equal((await tx.kdpExport.findUniqueOrThrow({ where: { id: retry.id } })).status, 'failed');
        objects.set(currentCandidate.normalizedPath!, source);
        await retryExport(retry.id, tx);
        await processQueuedExports(bookId);
        assert.equal((await tx.kdpExport.findUniqueOrThrow({ where: { id: retry.id } })).version, 2);
        assert.equal(await tx.kdpExport.count({ where: { bookId } }), 2);
        await assert.rejects(resolveTargets(tx, bookId, { scope: 'selected', subjectIds: [randomUUID()] }), (error: unknown) => error instanceof ApiError && error.status === 404);
        await tx.kdpPromptRevision.update({ where: { id: revision.id }, data: { status: 'draft' } });
        await assert.rejects(approvePrompts(bookId, [{ subjectId: subject.id, revisionId: revision.id }, { subjectId: created.subjects[1].id, revisionId: 'stale' }]), (error: unknown) => error instanceof ApiError && error.code === 'PROMPT_CHANGED');
        assert.equal((await tx.kdpPromptRevision.findUniqueOrThrow({ where: { id: revision.id } })).status, 'draft', 'a conflict does not partially approve a batch');
        await approvePrompts(bookId, [{ subjectId: subject.id, revisionId: revision.id }]);
        await assert.rejects(savePromptRevision(subject.id, { canonicalPrompt: 'Stale editor', variants: ['Variant'], expectedRevisionId: 'stale' }), (error: unknown) => error instanceof ApiError && error.code === 'PROMPT_CHANGED');
        assert.equal(await tx.kdpPromptRevision.count({ where: { subjectId: subject.id } }), 1);

        const prompts = await queuePromptOperation(tx, bookId, [created.subjects[1].id], 1);
        assert.equal((await getOperation(prompts.operationId)).status, 'queued');
        await assert.rejects(queuePromptOperation(tx, bookId, [created.subjects[1].id], 1), (error: unknown) => error instanceof ApiError && error.status === 409);
        await tx.kdpSubject.update({ where: { id: created.subjects[1].id }, data: { status: 'generation_queued' } });
        await finishPromptOperation(tx, prompts.operationId);
        assert.equal((await getOperation(prompts.operationId)).status, 'completed');

        const brand = await tx.kdpBrand.create({ data: { name: `API rollback brand ${randomUUID()}`, artDirectorPrompt: 'Simple line art' } });
        const referenceKey = `kdp-image-studio/brands/${brand.id}/reference.png`;
        objects.set(referenceKey, await sharp({ create: { width: 4, height: 4, channels: 3, background: '#d8b68c' } }).png().toBuffer());
        await tx.kdpBrandReference.create({ data: { brandId: brand.id, storagePath: referenceKey, originalName: 'Reference.png', contentType: 'image/png', width: 4, height: 4, bytes: objects.get(referenceKey)!.length, position: 1 } });
        const style = await queueCoverStyle(tx, brand.id);
        await assert.rejects(queueCoverStyle(tx, brand.id), (error: unknown) => error instanceof ApiError && error.code === 'STYLE_IN_PROGRESS');
        await processQueuedStyles(brand.id);
        assert.equal((await getOperation(style.operationId)).status, 'completed');
        const savedBrand = await tx.kdpBrand.findUniqueOrThrow({ where: { id: brand.id } });
        assert.ok(savedBrand.coverStylePrompt);
        const outdatedStyle = await queueCoverStyle(tx, brand.id);
        await tx.kdpBrand.update({ where: { id: brand.id }, data: { description: 'Changed after style was requested' } });
        await processQueuedStyles(brand.id);
        assert.equal((await getOperation(outdatedStyle.operationId)).status, 'failed');
        assert.equal((await tx.kdpBrand.findUniqueOrThrow({ where: { id: brand.id } })).coverStylePrompt, savedBrand.coverStylePrompt);

        const deleteCover = (id: string) => coverDELETE(new Request(`http://test/api/cover-candidates/${id}`, {
          method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true }),
        }), { params: Promise.resolve({ id }) });
        const covers = [];
        for (const status of ['succeeded', 'succeeded', 'queued', 'running', 'failed', 'cancelled']) {
          const id = randomUUID();
          const outputPath = status === 'succeeded' ? coverStoragePath(bookId, id) : null;
          covers.push(await tx.kdpCoverCandidate.create({ data: { id, bookId, sourceCandidateId: candidates[0], sourceSubjectName: 'Test cover', promptUsed: 'Preserved cover prompt', status, outputPath } }));
          if (outputPath) objects.set(outputPath, Buffer.from('test cover PNG'));
        }
        const [selectedCover, otherCover, queuedCover, runningCover, failedCover, cancelledCover] = covers;
        await tx.kdpCoverAttempt.create({ data: { coverId: selectedCover.id, attemptNumber: 1, status: 'succeeded', outputPath: selectedCover.outputPath } });
        await tx.kdpBook.update({ where: { id: bookId }, data: { selectedCoverId: selectedCover.id, coverSourceCandidateIds: [candidates[0]] } });
        const selectedCoverVersion = (await statusGET(new Request('http://test/status'), context)).headers.get('etag')!;
        const sourceBeforeDeletion = await tx.kdpCandidate.findUniqueOrThrow({ where: { id: candidates[0] } });
        const exportsBeforeDeletion = await tx.kdpExport.findMany({ where: { bookId } });

        removalFailure = selectedCover.outputPath;
        const unavailable = await deleteCover(selectedCover.id);
        assert.equal(unavailable.status, 502);
        assert.equal((await unavailable.json()).error.code, 'COVER_DELETE_FAILED');
        assert.equal((await tx.kdpBook.findUniqueOrThrow({ where: { id: bookId } })).selectedCoverId, selectedCover.id);
        assert.equal(await tx.kdpCoverCandidate.count({ where: { id: selectedCover.id } }), 1);
        assert.equal(objects.has(selectedCover.outputPath!), true);
        removalFailure = null;

        const inProgress = await deleteCover(runningCover.id);
        assert.equal(inProgress.status, 409);
        assert.equal((await inProgress.json()).error.code, 'COVER_IN_PROGRESS');
        assert.equal(await tx.kdpCoverCandidate.count({ where: { id: runningCover.id } }), 1);
        assert.equal((await deleteCover(randomUUID())).status, 404);
        assert.equal((await deleteCover(otherCover.id)).status, 200);
        assert.equal((await tx.kdpBook.findUniqueOrThrow({ where: { id: bookId } })).selectedCoverId, selectedCover.id, 'deleting an unselected cover preserves the selection');
        assert.equal(objects.has(otherCover.outputPath!), false);
        assert.equal((await deleteCover(selectedCover.id)).status, 200);
        assert.equal(await tx.kdpCoverAttempt.count({ where: { coverId: selectedCover.id } }), 0);
        const bookAfterCoverDeletion = await tx.kdpBook.findUniqueOrThrow({ where: { id: bookId } });
        assert.equal(bookAfterCoverDeletion.selectedCoverId, null);
        assert.deepEqual(bookAfterCoverDeletion.coverSourceCandidateIds, [candidates[0]]);
        assert.equal(objects.has(selectedCover.outputPath!), false);
        assert.equal((await statusGET(new Request('http://test/status', { headers: { 'If-None-Match': selectedCoverVersion } }), context)).status, 200);
        for (const cover of [queuedCover, failedCover, cancelledCover]) assert.equal((await deleteCover(cover.id)).status, 200);
        assert.deepEqual((await getCover(bookId, new URL('http://test/cover'))).coverCandidates.map((cover) => cover.id), [runningCover.id]);
        assert.deepEqual(await tx.kdpCandidate.findUniqueOrThrow({ where: { id: candidates[0] } }), sourceBeforeDeletion);
        assert.deepEqual(await tx.kdpExport.findMany({ where: { bookId } }), exportsBeforeDeletion);

        await tx.kdpBook.update({ where: { id: bookId }, data: { status: 'deleting' } });
        await assert.rejects(retryCandidate(candidates[0], tx), (error: unknown) => error instanceof ApiError && error.code === 'BOOK_INACTIVE');
        const inactive = await deleteCover(runningCover.id);
        assert.equal(inactive.status, 409);
        assert.equal((await inactive.json()).error.code, 'BOOK_INACTIVE');
      } finally {
        for (const [key, value] of previous) target[key] = value;
        target.$transaction = oldTransaction;
      }
      throw rollback;
    }, { timeout: 90_000 });
  } catch (error) { if (error !== rollback) throw error; }
  finally {
    setStorageBackendForTests(null);
    if (originalProvider === undefined) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = originalProvider;
  }
  assert.equal(await prisma.kdpBook.count({ where: { id: bookId } }), 0, 'all fixture rows were rolled back');
  await prisma.$disconnect();
});
