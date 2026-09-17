import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { createGenerationBatch, processCandidate, retryCandidate } from './generation-service';
import { generateMoreFromCandidate } from './generate-more-service';
import { createBook, createBookWithImport, updateBook } from './book-service';
import { setStorageBackendForTests, type StorageBackend } from './storage';

const models = ['gpt-image-2', 'gpt-image-2.5-flare'];

// Prisma exposes delegates through a proxy rather than own method descriptors.
function stubPrisma(t: TestContext, target: object, name: string, implementation: unknown) {
  const methods = target as Record<string, unknown>;
  const original = methods[name];
  methods[name] = implementation;
  t.after(() => { methods[name] = original; });
}

const revision = {
  id: 'revision-1', status: 'approved', canonicalPrompt: 'Black and white line art. One pumpkin.', variantFormat: 'delta',
  variants: [1, 2, 3, 4, 5].map((variantNumber) => ({ variantNumber, prompt: `Composition ${variantNumber}.` })),
};

function stubWrites(t: TestContext) {
  stubPrisma(t, prisma, '$queryRaw', async () => []);
  const batches: Prisma.KdpGenerationBatchUncheckedCreateInput[] = [];
  const candidates: Prisma.KdpCandidateCreateManyInput[] = [];
  stubPrisma(t, prisma, '$transaction', (async (action: unknown) => {
    if (typeof action === 'function') return action(prisma);
    return Promise.all(action as Promise<unknown>[]);
  }) as never);
  stubPrisma(t, prisma.kdpGenerationBatch, 'create', (async ({ data }: { data: Prisma.KdpGenerationBatchUncheckedCreateInput }) => {
    batches.push(data);
    return { ...data, id: `batch-${batches.length}` };
  }) as never);
  stubPrisma(t, prisma.kdpBatchSubject, 'create', (async ({ data }: { data: Prisma.KdpBatchSubjectUncheckedCreateInput }) => ({ ...data, id: `batch-subject-${batches.length}-${data.subjectId}` })) as never);
  stubPrisma(t, prisma.kdpCandidate, 'createMany', (async ({ data }: { data: Prisma.KdpCandidateCreateManyInput[] }) => { candidates.push(...data); return { count: data.length }; }) as never);
  stubPrisma(t, prisma.kdpCandidate, 'create', (async ({ data }: { data: Prisma.KdpCandidateCreateManyInput }) => { candidates.push(data); return { ...data, id: 'new-candidate' }; }) as never);
  stubPrisma(t, prisma.kdpSubject, 'updateMany', (async () => ({ count: 1 })) as never);
  stubPrisma(t, prisma.kdpSubject, 'update', (async () => ({})) as never);
  stubPrisma(t, prisma.kdpBook, 'update', (async () => ({})) as never);
  return { batches, candidates };
}

test('automatic and additional generations create 3 candidates per selected model with matching prompts', async (t) => {
  const { batches, candidates } = stubWrites(t);
  stubPrisma(t, prisma.kdpBook, 'findUnique', (async () => ({ id: 'book-1', title: 'Book', status: 'active', defaultVariantCount: 3, imageModels: models })) as never);
  stubPrisma(t, prisma.kdpSubject, 'findMany', (async () => [{ id: 'subject-1', currentPromptRevision: revision }]) as never);
  await createGenerationBatch('book-1', { subjectIds: ['subject-1'], claimId: 'automatic-claim' });
  assert.equal(batches[0].candidateCount, 6);
  assert.equal(batches[0].variantCount, 3);
  assert.deepEqual(batches[0].imageModels, models);
  assert.equal(candidates.length, 6);
  for (const model of models) assert.deepEqual(candidates.filter((candidate) => candidate.model === model).map((candidate) => candidate.variantNumber), [1, 2, 3]);
  for (let index = 0; index < 3; index += 1) {
    assert.equal(candidates[index].promptUsed, candidates[index + 3].promptUsed);
    assert.equal(candidates[index].promptRevisionId, candidates[index + 3].promptRevisionId);
  }
  await createGenerationBatch('book-1', { variantCount: 1 });
  assert.equal(batches[1].candidateCount, 2);
  assert.equal(candidates.length, 8);
  assert.notEqual(candidates[0].batchId, candidates[6].batchId);
});

test('single-model generation stays at 1–5 variants and both models scale with subject count', async (t) => {
  const { batches, candidates } = stubWrites(t);
  const book = { id: 'book-1', status: 'active', defaultVariantCount: 3, imageModels: ['gpt-image-2.5-flare'] };
  stubPrisma(t, prisma.kdpBook, 'findUnique', (async () => book) as never);
  stubPrisma(t, prisma.kdpSubject, 'findMany', (async () => ['a', 'b'].map((id) => ({ id, currentPromptRevision: revision }))) as never);
  await createGenerationBatch('book-1', { variantCount: 5 });
  assert.equal(batches[0].candidateCount, 10);
  assert.ok(candidates.every((candidate) => candidate.model === 'gpt-image-2.5-flare'));
  book.imageModels = models;
  await createGenerationBatch('book-1', { variantCount: 5 });
  assert.equal(batches[1].candidateCount, 20);
  assert.equal(candidates.length, 30);
});

test('rejects invalid book model choices before book creation or import can write anything', async () => {
  await assert.rejects(createBook({ title: 'Test', imageModels: [] }), /Select/);
  await assert.rejects(createBookWithImport({ title: 'Test', sourceText: 'Pumpkin', sourceFormat: 'text', subjects: [{ rawSubject: 'Pumpkin' }], imageModels: ['unknown'] }), /Select/);
  await assert.rejects(updateBook('book-1', { imageModels: [] }), /Select/);
});

test('book confirmation persists both models while queuing only one set of prompt variants', async (t) => {
  stubWrites(t);
  setStorageBackendForTests({ ensureBucket: async () => {} } as StorageBackend);
  t.after(() => setStorageBackendForTests(null));
  let savedBook: Prisma.KdpBookUncheckedCreateInput | undefined;
  let promptVariants: unknown;
  stubPrisma(t, prisma.kdpBook, 'create', async ({ data }: { data: Prisma.KdpBookUncheckedCreateInput }) => {
    savedBook = data;
    return { ...data, status: 'active' };
  });
  stubPrisma(t, prisma.kdpBook, 'findUnique', async () => ({ ...savedBook, status: 'active' }));
  stubPrisma(t, prisma.kdpImport, 'create', async () => ({ id: 'import-1' }));
  stubPrisma(t, prisma.kdpSubject, 'createMany', async () => ({ count: 1 }));
  stubPrisma(t, prisma.kdpSubject, 'findMany', async () => [{ id: 'subject-1' }]);
  stubPrisma(t, prisma.kdpSubject, 'updateMany', async ({ data }: { data: { promptRequestedVariantCount: number } }) => {
    promptVariants = data.promptRequestedVariantCount;
    return { count: 1 };
  });
  const result = await createBookWithImport({ title: 'Model comparison test', sourceText: 'One pumpkin', sourceFormat: 'text', subjects: [{ rawSubject: 'One pumpkin' }], imageModels: models, defaultVariantCount: 3 });
  assert.deepEqual(result.book.imageModels, models);
  assert.deepEqual(savedBook?.imageModels, models);
  assert.equal(promptVariants, 3);
});

function originalCandidate() {
  return {
    id: 'original', subjectId: 'subject-1', batchId: 'old-batch', promptRevisionId: revision.id,
    model: 'gpt-image-2', promptUsed: 'Black and white line art. One pumpkin.', variantNumber: 1, status: 'succeeded',
    batch: { model: null, quality: 'medium', imageModels: models },
    promptRevision: { ...revision, variantFormat: 'full' },
    subject: { id: 'subject-1', bookId: 'book-1', rawSubject: 'Pumpkin', normalizedName: 'Pumpkin', position: 1, slug: 'pumpkin', book: { id: 'book-1', title: 'Book', status: 'active', subjects: [] } },
  };
}

test('retry and Improve image preserve the source model and create exactly one new candidate', async (t) => {
  const { batches, candidates } = stubWrites(t);
  stubPrisma(t, prisma.kdpCandidate, 'findUnique', (async () => originalCandidate()) as never);
  stubPrisma(t, prisma.kdpBook, 'findUnique', (async () => ({ status: 'active' })) as never);
  stubPrisma(t, prisma.kdpPromptRevision, 'findFirst', (async () => ({ revisionNumber: 1 })) as never);
  stubPrisma(t, prisma.kdpPromptRevision, 'create', (async () => ({ id: 'revision-2' })) as never);
  await retryCandidate('original');
  await generateMoreFromCandidate('original', 'Revised complete prompt');
  assert.equal(candidates.length, 2);
  assert.ok(candidates.every((candidate) => candidate.model === 'gpt-image-2'));
  assert.ok(batches.every((batch) => batch.candidateCount === 1 && batch.quality === 'medium'));
  assert.deepEqual(batches.map((batch) => batch.imageModels), [['gpt-image-2'], ['gpt-image-2']]);
});

test('Improve image can target the selected models instead of the source model', async (t) => {
  const { batches, candidates } = stubWrites(t);
  stubPrisma(t, prisma.kdpCandidate, 'findUnique', (async () => originalCandidate()) as never);
  stubPrisma(t, prisma.kdpBook, 'findUnique', (async () => ({ status: 'active' })) as never);
  stubPrisma(t, prisma.kdpPromptRevision, 'findFirst', (async () => ({ revisionNumber: 1 })) as never);
  stubPrisma(t, prisma.kdpPromptRevision, 'create', (async () => ({ id: 'revision-2' })) as never);
  await generateMoreFromCandidate('original', 'Revised complete prompt', models);
  assert.equal(candidates.length, 2);
  assert.deepEqual(candidates.map((candidate) => candidate.model), models);
  assert.equal(batches[0].candidateCount, 2);
  assert.equal(batches[0].model, null);
  assert.deepEqual(batches[0].imageModels, models);
});

test('the worker sends the candidate model on failures and retries instead of using a changed default', async (t) => {
  stubWrites(t);
  const originalEnvironment = { AI_PROVIDER: process.env.AI_PROVIDER, OPENAI_BASE_URL: process.env.OPENAI_BASE_URL, OPENAI_OAUTH_IMAGE_MODEL: process.env.OPENAI_OAUTH_IMAGE_MODEL };
  process.env.AI_PROVIDER = 'openai_oauth_bridge';
  process.env.OPENAI_BASE_URL = 'http://local-service.test/v1';
  process.env.OPENAI_OAUTH_IMAGE_MODEL = 'gpt-image-2.5-flare';
  const requests: Record<string, unknown>[] = [];
  const attempts: Prisma.KdpGenerationAttemptUncheckedCreateInput[] = [];
  t.mock.method(globalThis, 'fetch', async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ error: { message: 'Test failure' } }), { status: 503 });
  });
  t.mock.method(console, 'error', () => undefined);
  stubPrisma(t, prisma.kdpBook, 'findUnique', (async () => ({ status: 'active' })) as never);
  stubPrisma(t, prisma.kdpGenerationBatch, 'findUnique', (async () => null) as never);
  stubPrisma(t, prisma.kdpGenerationAttempt, 'create', (async ({ data }: { data: Prisma.KdpGenerationAttemptUncheckedCreateInput }) => { attempts.push(data); return { id: 'attempt' }; }) as never);
  stubPrisma(t, prisma.kdpGenerationAttempt, 'update', (async () => ({})) as never);
  stubPrisma(t, prisma.kdpCandidate, 'update', (async () => ({})) as never);
  try {
    const candidate = { ...originalCandidate(), attemptCount: 0, attempts: [] };
    await processCandidate(candidate as never);
    await processCandidate({ ...candidate, attemptCount: 1, attempts: [{ attemptNumber: 1 }] } as never);
    assert.deepEqual(requests.map((request) => request.model), ['gpt-image-2', 'gpt-image-2']);
    assert.deepEqual(attempts.map((attempt) => attempt.model), ['gpt-image-2', 'gpt-image-2']);
    assert.ok(requests.every((request) => request.quality === 'medium'));
  } finally {
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
