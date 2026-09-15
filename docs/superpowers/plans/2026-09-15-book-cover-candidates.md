# Book Cover Candidates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the publisher pick ready Review-gallery images, generate one color cover per selected drawing via server-side `/images/edits`, then select and download a cover that becomes the Home thumbnail.

**Architecture:** Covers are first-class `KdpCoverCandidate` PNG records, not interior candidates. Review persists an ordered working set of source candidate IDs on the Book. Generate queues one cover per source. A separate worker queue rasterizes the source SVG, calls `/images/edits`, and stores a color PNG under the book prefix. Selection is at most one cover per book and drives the Home preview.

**Tech Stack:** Next.js App Router, Prisma/PostgreSQL (`kdp_image_studio`), MinIO via `src/lib/storage.ts`, Node worker, Sharp, OpenAI-compatible OAuth bridge, node:test.

**Spec:** `docs/superpowers/specs/2026-09-15-book-cover-candidates-design.md`

## Global Constraints

- User-facing language is books, subjects, covers, selections and downloads. Worker/run/lease terms stay in code and technical docs.
- Covers never enter the interior candidate, SVG conversion, or export pipeline.
- The browser never calls the OAuth bridge, tracer, or object storage.
- One Generate action creates one cover per currently selected source image and appends history.
- Any successfully converted Review candidate may be a cover source, including non-final images.
- Do not drop `KdpBook.coverSubject`. Stop using it as an input.
- Do not add cover ZIP/PDF, bleed, print-DPI composition, extra Brand-reference image inputs, or multi-model cover variants.
- Independent from YYC Studio. No 40-subject gate.
- Use `env -u NODE_OPTIONS` for Next.js/Prisma commands in this environment.
- Tests live in `src/lib/*.test.ts` and run with `npm test`. Do not require a live database for unit tests; extract pure helpers.

## File map

| File | Responsibility |
| --- | --- |
| `prisma/schema.prisma` | `coverSourceCandidateIds`, `selectedCoverId`, `KdpCoverCandidate`, `KdpCoverAttempt` |
| `prisma/migrations/20260915210000_cover_candidates/` | SQL for the new tables and columns |
| `src/lib/storage.ts` | `coverStoragePath` |
| `src/lib/cover-prompt.ts` | Attached-drawing prompt language and context snapshot with source IDs |
| `src/lib/ai/types.ts` | `editImage` on `AiProvider` |
| `src/lib/ai/mock.ts` | Deterministic color PNG for `editImage` |
| `src/lib/ai/openai-oauth.ts` | Multipart `POST /images/edits` |
| `src/lib/cover-service.ts` | Sources, generate, select, retry, image URL, download name |
| `src/lib/cover-generation-service.ts` | Worker claim/process for covers |
| `src/lib/book-service.ts` | Book payload, Home preview, delete cascade |
| `src/lib/book-summary.ts` | `bookPreviewImageUrl` helper if kept pure here; otherwise in `cover-service.ts` |
| `src/worker/index.ts` | Kick cover queue like vectorization |
| `src/app/api/books/[bookId]/cover/sources/route.ts` | Replace working set |
| `src/app/api/books/[bookId]/cover/generate/route.ts` | Queue covers |
| `src/app/api/books/[bookId]/cover/selection/route.ts` | Select/clear book cover |
| `src/app/api/cover-candidates/[id]/retry/route.ts` | Retry failed cover |
| `src/app/api/cover-candidates/[id]/image/route.ts` | Private PNG |
| `src/app/api/cover-candidates/[id]/download/route.ts` | Attachment PNG |
| Delete `src/app/api/books/[bookId]/cover/prompt/` | Text-subject prompt endpoint removed |
| `src/app/books/[bookId]/cover-workspace.tsx` | Source strip, generate, cover gallery |
| `src/app/books/[bookId]/page.tsx` | Review toggles, cover actions, payload types |
| `src/app/globals.css` | Cover source strip and cover gallery |
| `docs/product-spec.md`, `docs/architecture.md`, `docs/continuation-runbook.md`, `docs/local-testing.md` | Product language |

---

### Task 1: Schema, migration, cover storage path

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260915210000_cover_candidates/migration.sql`
- Modify: `src/lib/storage.ts`
- Test: `src/lib/storage.test.ts`

**Interfaces:**
- Consumes: existing `bookStoragePath`, `joinStorageKey`
- Produces: `coverStoragePath(bookId: string, coverCandidateId: string): string` returning `{bookStoragePath(bookId)}/covers/{coverCandidateId}.png`

- [ ] **Step 1: Write the failing storage test**

Add to `src/lib/storage.test.ts`:

```ts
import { coverStoragePath } from './storage';

test('places cover PNGs under the book prefix so whole-book delete removes them', () => {
  const bookId = 'book-cover-path';
  const coverId = 'cover-1';
  const key = coverStoragePath(bookId, coverId);
  assert.equal(key, `${bookStoragePath(bookId)}/covers/${coverId}.png`);
  assert.ok(key.startsWith(`${bookStoragePath(bookId)}/`));
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `env -u NODE_OPTIONS npm test -- src/lib/storage.test.ts`

Expected: FAIL because `coverStoragePath` is not exported.

- [ ] **Step 3: Add the helper**

In `src/lib/storage.ts` next to `brandReferenceStoragePath`:

```ts
export function coverStoragePath(bookId: string, coverCandidateId: string) {
  return joinStorageKey(bookStoragePath(bookId), 'covers', `${coverCandidateId}.png`);
}
```

- [ ] **Step 4: Add Prisma models**

On `KdpBook`, after `coverPromptContext`:

```prisma
  coverSourceCandidateIds String[]            @default([])
  selectedCoverId    String?              @unique
  selectedCover      KdpCoverCandidate?   @relation("BookSelectedCover", fields: [selectedCoverId], references: [id], onDelete: SetNull)
  coverCandidates    KdpCoverCandidate[]
```

After `KdpFinalSelection`, add:

```prisma
model KdpCoverCandidate {
  id                 String            @id @default(uuid())
  bookId             String
  book               KdpBook           @relation(fields: [bookId], references: [id], onDelete: Cascade)
  sourceCandidateId  String
  sourceCandidate    KdpCandidate      @relation(fields: [sourceCandidateId], references: [id], onDelete: Restrict)
  sourceSubjectName  String
  promptUsed         String            @db.Text
  status             String            @default("queued")
  outputPath         String?
  contentType        String?
  width              Int?
  height             Int?
  bytes              Int?
  provider           String?
  model              String?
  errorMessage       String?           @db.Text
  attemptCount       Int               @default(0)
  availableAt        DateTime          @default(now())
  lockedAt           DateTime?
  lockExpiresAt      DateTime?
  workerId           String?
  createdAt          DateTime          @default(now())
  updatedAt          DateTime          @updatedAt
  attempts           KdpCoverAttempt[]
  selectedForBooks   KdpBook[]         @relation("BookSelectedCover")

  @@index([bookId, createdAt])
  @@index([status, availableAt])
  @@index([sourceCandidateId])
  @@schema("kdp_image_studio")
}

model KdpCoverAttempt {
  id            String           @id @default(uuid())
  coverId       String
  cover         KdpCoverCandidate @relation(fields: [coverId], references: [id], onDelete: Cascade)
  attemptNumber Int
  provider      String?
  model         String?
  status        String           @default("running")
  outputPath    String?
  contentType   String?
  width         Int?
  height        Int?
  bytes         Int?
  requestId     String?
  errorMessage  String?          @db.Text
  startedAt     DateTime         @default(now())
  finishedAt    DateTime?
  createdAt     DateTime         @default(now())

  @@unique([coverId, attemptNumber])
  @@index([coverId, createdAt])
  @@schema("kdp_image_studio")
}
```

On `KdpCandidate` add `coverSources KdpCoverCandidate[]`.

- [ ] **Step 5: Write the migration SQL**

`prisma/migrations/20260915210000_cover_candidates/migration.sql`:

```sql
ALTER TABLE "kdp_image_studio"."KdpBook"
ADD COLUMN "coverSourceCandidateIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "selectedCoverId" TEXT;

CREATE UNIQUE INDEX "KdpBook_selectedCoverId_key" ON "kdp_image_studio"."KdpBook"("selectedCoverId");

CREATE TABLE "kdp_image_studio"."KdpCoverCandidate" (
  "id" TEXT NOT NULL,
  "bookId" TEXT NOT NULL,
  "sourceCandidateId" TEXT NOT NULL,
  "sourceSubjectName" TEXT NOT NULL,
  "promptUsed" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'queued',
  "outputPath" TEXT,
  "contentType" TEXT,
  "width" INTEGER,
  "height" INTEGER,
  "bytes" INTEGER,
  "provider" TEXT,
  "model" TEXT,
  "errorMessage" TEXT,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedAt" TIMESTAMP(3),
  "lockExpiresAt" TIMESTAMP(3),
  "workerId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "KdpCoverCandidate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "kdp_image_studio"."KdpCoverAttempt" (
  "id" TEXT NOT NULL,
  "coverId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "provider" TEXT,
  "model" TEXT,
  "status" TEXT NOT NULL DEFAULT 'running',
  "outputPath" TEXT,
  "contentType" TEXT,
  "width" INTEGER,
  "height" INTEGER,
  "bytes" INTEGER,
  "requestId" TEXT,
  "errorMessage" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "KdpCoverAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "KdpCoverCandidate_bookId_createdAt_idx" ON "kdp_image_studio"."KdpCoverCandidate"("bookId", "createdAt");
CREATE INDEX "KdpCoverCandidate_status_availableAt_idx" ON "kdp_image_studio"."KdpCoverCandidate"("status", "availableAt");
CREATE INDEX "KdpCoverCandidate_sourceCandidateId_idx" ON "kdp_image_studio"."KdpCoverCandidate"("sourceCandidateId");
CREATE UNIQUE INDEX "KdpCoverAttempt_coverId_attemptNumber_key" ON "kdp_image_studio"."KdpCoverAttempt"("coverId", "attemptNumber");
CREATE INDEX "KdpCoverAttempt_coverId_createdAt_idx" ON "kdp_image_studio"."KdpCoverAttempt"("coverId", "createdAt");

ALTER TABLE "kdp_image_studio"."KdpCoverCandidate"
ADD CONSTRAINT "KdpCoverCandidate_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "kdp_image_studio"."KdpBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "kdp_image_studio"."KdpCoverCandidate"
ADD CONSTRAINT "KdpCoverCandidate_sourceCandidateId_fkey" FOREIGN KEY ("sourceCandidateId") REFERENCES "kdp_image_studio"."KdpCandidate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "kdp_image_studio"."KdpCoverAttempt"
ADD CONSTRAINT "KdpCoverAttempt_coverId_fkey" FOREIGN KEY ("coverId") REFERENCES "kdp_image_studio"."KdpCoverCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "kdp_image_studio"."KdpBook"
ADD CONSTRAINT "KdpBook_selectedCoverId_fkey" FOREIGN KEY ("selectedCoverId") REFERENCES "kdp_image_studio"."KdpCoverCandidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
```

- [ ] **Step 6: Validate schema and regenerate client**

Run:

```bash
env -u NODE_OPTIONS npx prisma validate
env -u NODE_OPTIONS npm run db:generate
```

Expected: validate succeeds. Do not run destructive DB cleanup. `npm run db:deploy` only if this environment’s database should receive the migration.

- [ ] **Step 7: Re-run storage tests**

Run: `env -u NODE_OPTIONS npm test -- src/lib/storage.test.ts`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260915210000_cover_candidates src/lib/storage.ts src/lib/storage.test.ts
git commit -m "$(cat <<'EOF'
Add cover candidate schema and storage path.

EOF
)"
```

---

### Task 2: Cover prompt names the attached drawing

**Files:**
- Modify: `src/lib/cover-prompt.ts`
- Test: `src/lib/cover-prompt.test.ts`

**Interfaces:**
- Consumes: existing `CoverPromptInput.coverSubject` (now the source subject’s `normalizedName`)
- Produces: `CoverPromptContext` also includes `sourceCandidateIds: string[]` and `sourceSubjectNames: string[]`. Deterministic and system/user prompts state that the attached image is the subject drawing, must be restyled into a commercial color cover, must not become line art, and must not invent a different subject.

- [ ] **Step 1: Extend the failing prompt tests**

In `src/lib/cover-prompt.test.ts`, keep the existing section-name assertions and add:

```ts
test('tells the image-edit model to keep the attached drawing as the cover subject', () => {
  const prompt = buildDeterministicCoverPrompt(input);
  assert.match(prompt, /attached/i);
  assert.match(prompt, /drawing/i);
  assert.match(prompt, /color cover/i);
  assert.match(prompt, /line art/i);
  assert.match(prompt, /a pair of cozy winter boots/);

  const user = buildCoverPromptUserPrompt(input);
  assert.match(user, /attached/i);
  assert.match(buildCoverPromptSystemPrompt(), /attached subject drawing/);
});
```

Update the obsolete-context fixture to include:

```ts
sourceCandidateIds: ['cand-1'],
sourceSubjectNames: [input.coverSubject],
```

Update `isCoverPromptObsolete` assertions: changing `sourceCandidateIds` marks the snapshot different.

- [ ] **Step 2: Run tests and confirm they fail**

Run: `env -u NODE_OPTIONS npm test -- src/lib/cover-prompt.test.ts`

Expected: FAIL on attached-drawing language and context shape.

- [ ] **Step 3: Update `CoverPromptContext` and builders**

Add to `CoverPromptContext`:

```ts
sourceCandidateIds: string[];
sourceSubjectNames: string[];
```

In `buildCoverPromptContext`, snapshot trimmed copies of both arrays.

In `isCoverPromptContext`, require `Array.isArray(record.sourceCandidateIds)` and `Array.isArray(record.sourceSubjectNames)` with string elements.

In `buildCoverPromptSystemPrompt`, add: treat the attached image as the subject drawing; keep its identity; produce a commercial color front cover; do not convert it to coloring-page line art; do not invent a different subject.

In `buildCoverPromptUserPrompt`, after `Cover subject:`, add: `Attached image: the subject drawing to restyle. Keep this subject. Do not replace it.`

In `buildDeterministicCoverPrompt`, change `Primary request` / `Subject` lines so they say the attached drawing is the central subject, restyle it into a commercial color cover using the brand style, do not turn it into line art, and do not invent a different subject.

- [ ] **Step 4: Run prompt tests**

Run: `env -u NODE_OPTIONS npm test -- src/lib/cover-prompt.test.ts`

Expected: PASS, including existing title/format/margin assertions.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cover-prompt.ts src/lib/cover-prompt.test.ts
git commit -m "$(cat <<'EOF'
Require cover prompts to restyle the attached subject drawing.

EOF
)"
```

---

### Task 3: `editImage` on the AI provider

**Files:**
- Modify: `src/lib/ai/types.ts`
- Modify: `src/lib/ai/mock.ts`
- Modify: `src/lib/ai/openai-oauth.ts`
- Test: `src/lib/openai-oauth.test.ts`
- Test: `src/lib/cover-prompt.test.ts` is unchanged; add mock assertion in a small test at the bottom of `src/lib/openai-oauth.test.ts` or `src/lib/book-service.test.ts` importing `createMockProvider`

**Interfaces:**
- Consumes: `GeneratedImage`
- Produces:

```ts
editImage(input: {
  prompt: string;
  image: { buffer: Buffer; contentType: string; filename: string };
}): Promise<GeneratedImage>
```

- [ ] **Step 1: Write the failing adapter test**

Append to `src/lib/openai-oauth.test.ts`:

```ts
test('sends cover edits as multipart to /images/edits', async () => {
  const originalFetch = globalThis.fetch;
  const originalBaseUrl = process.env.OPENAI_BASE_URL;
  process.env.OPENAI_BASE_URL = 'http://local-service.test/v1';
  process.env.OPENAI_OAUTH_IMAGE_MODEL = 'gpt-image-2';
  process.env.OPENAI_OAUTH_IMAGE_QUALITY = 'low';
  process.env.OPENAI_OAUTH_IMAGE_SIZE = '1024x1536';
  let requestedUrl = '';
  let body: FormData | null = null;
  globalThis.fetch = async (input, init) => {
    requestedUrl = String(input);
    body = init?.body as FormData;
    return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('cover-png').toString('base64') }] }), { status: 200 });
  };
  try {
    const provider = createOpenAiOAuthProvider({ model: 'gpt-image-2', quality: 'low' });
    const image = await provider.editImage({
      prompt: 'Restyle the attached drawing into a cover.',
      image: { buffer: Buffer.from('svg-bytes'), contentType: 'image/png', filename: 'subject.png' },
    });
    assert.equal(requestedUrl, 'http://local-service.test/v1/images/edits');
    assert.ok(body instanceof FormData);
    assert.equal(body.get('prompt'), 'Restyle the attached drawing into a cover.');
    assert.equal(body.get('model'), 'gpt-image-2');
    assert.equal(body.get('n'), '1');
    assert.equal(image.contentType, 'image/png');
    assert.equal(image.provider, 'openai-oauth-bridge');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalBaseUrl === undefined) delete process.env.OPENAI_BASE_URL;
    else process.env.OPENAI_BASE_URL = originalBaseUrl;
  }
});
```

Also add in `src/lib/book-service.test.ts` (already imports mock):

```ts
test('mock editImage returns a color PNG instead of interior SVG', async () => {
  const image = await createMockProvider('gpt-image-2').editImage({
    prompt: 'cover',
    image: { buffer: Buffer.from('x'), contentType: 'image/png', filename: 'subject.png' },
  });
  assert.equal(image.contentType, 'image/png');
  assert.equal(image.extension, 'png');
  assert.notEqual(image.contentType, 'image/svg+xml');
});
```

- [ ] **Step 2: Run tests and confirm they fail**

Run: `env -u NODE_OPTIONS npm test -- src/lib/openai-oauth.test.ts src/lib/book-service.test.ts`

Expected: FAIL (`editImage` missing).

- [ ] **Step 3: Add the type and implementations**

`src/lib/ai/types.ts` — add `editImage` to `AiProvider`.

`src/lib/ai/mock.ts` — 1×1 PNG constant:

```ts
const MOCK_COVER_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async editImage(): Promise<GeneratedImage> {
  return { buffer: Buffer.from(MOCK_COVER_PNG), extension: 'png', contentType: 'image/png', provider: 'mock', model };
}
```

`src/lib/ai/openai-oauth.ts` — next to `generateImage`:

```ts
async function editImage(prompt: string, model: string, quality: string, image: { buffer: Buffer; contentType: string; filename: string }): Promise<GeneratedImage> {
  const form = new FormData();
  form.set('model', model);
  form.set('prompt', prompt);
  form.set('n', '1');
  form.set('quality', quality);
  form.set('size', process.env.OPENAI_OAUTH_IMAGE_SIZE || '1024x1024');
  form.set('image', new Blob([new Uint8Array(image.buffer)], { type: image.contentType || 'image/png' }), image.filename || 'subject.png');
  const response = await fetch(`${baseUrl()}/images/edits`, {
    method: 'POST',
    headers: { ...authHeaders() },
    body: form,
    signal: AbortSignal.timeout(timeoutMs()),
    cache: 'no-store',
  });
  const data = await responseJson<ImageResponse>(response, 'OpenAI OAuth image edit');
  const item = data.data?.[0];
  if (!item) throw new Error('OpenAI OAuth returned no edited image.');
  let buffer: Buffer;
  if (item.b64_json) buffer = Buffer.from(item.b64_json, 'base64');
  else if (item.url) {
    const imageResponse = await fetch(item.url, { signal: AbortSignal.timeout(120_000), cache: 'no-store' });
    if (!imageResponse.ok) throw new Error(`Edited image download failed (${imageResponse.status}).`);
    buffer = Buffer.from(await imageResponse.arrayBuffer());
  } else throw new Error('OpenAI OAuth returned neither b64_json nor url.');
  const detected = normalizedGeneratedBuffer(buffer);
  return { buffer, ...detected, provider: 'openai-oauth-bridge', model, requestId: response.headers.get('x-request-id') || response.headers.get('x-openai-request-id') || undefined };
}
```

Wire `editImage: (input) => editImage(input.prompt, model, quality, input.image)` on the provider object. Do not send `Authorization` twice; `FormData` must not set `Content-Type` manually.

- [ ] **Step 4: Run tests**

Run: `env -u NODE_OPTIONS npm test -- src/lib/openai-oauth.test.ts src/lib/book-service.test.ts`

Expected: PASS. Existing `/images/generations` tests still pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/ai/types.ts src/lib/ai/mock.ts src/lib/ai/openai-oauth.ts src/lib/openai-oauth.test.ts src/lib/book-service.test.ts
git commit -m "$(cat <<'EOF'
Add server-side image-edit adapter for book covers.

EOF
)"
```

---

### Task 4: Cover domain helpers and service

**Files:**
- Modify: `src/lib/cover-service.ts`
- Create: `src/lib/cover-service.test.ts`

**Interfaces:**
- Consumes: `coverStoragePath`, `buildDeterministicCoverPrompt` / `prepareCoverPrompt`, `resolveBookImageModels`, `isReadyCandidate` from `book-summary.ts`, Prisma
- Produces:

```ts
export function isReadyCoverSource(candidate: { status: string; normalizedPath: string | null; subjectBookId: string }, bookId: string): boolean
export function normalizeCoverSourceCandidateIds(requestedIds: unknown, readyIdsInBookOrder: string[]): string[]
export function coverImageUrl(cover: { id: string; status: string; outputPath: string | null; updatedAt?: Date | string | null }): string | null
export function coverDownloadFilename(input: { bookTitle: string; coverId: string; selected: boolean }): string
export function bookPreviewImageUrl(input: {
  selectedCover: { id: string; status: string; outputPath: string | null; updatedAt?: Date | string | null } | null;
  interiorPreview: { id: string; status: string; normalizedPath: string | null; vectorizationInputPath: string | null; updatedAt?: Date | string | null } | null;
}): string | null
export async function setCoverSources(bookId: string, candidateIds: unknown): Promise<{ coverSourceCandidateIds: string[] }>
export async function queueCoverGeneration(bookId: string, input: { coverBrief?: string | null }): Promise<{ coverCandidateIds: string[] }>
export async function selectBookCover(bookId: string, coverCandidateId: string | null): Promise<{ selectedCoverId: string | null }>
export async function retryCoverCandidate(coverId: string): Promise<{ id: string; status: string }>
```

`queueCoverGeneration` creates one `KdpCoverCandidate` per current source, in source order, status `queued`, `promptUsed` compiled, `model` = `resolveBookImageModels(book.imageModels)[0]`. It does not delete earlier covers. It requires Brand + extracted style + at least one source.

- [ ] **Step 1: Write failing unit tests**

`src/lib/cover-service.test.ts`:

```ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { bookPreviewImageUrl, coverDownloadFilename, coverImageUrl, isReadyCoverSource, normalizeCoverSourceCandidateIds } from './cover-service';

test('accepts only succeeded same-book candidates with an SVG', () => {
  assert.equal(isReadyCoverSource({ status: 'succeeded', normalizedPath: 'books/a/x.svg', subjectBookId: 'book-1' }, 'book-1'), true);
  assert.equal(isReadyCoverSource({ status: 'vectorizing', normalizedPath: null, subjectBookId: 'book-1' }, 'book-1'), false);
  assert.equal(isReadyCoverSource({ status: 'succeeded', normalizedPath: 'books/a/x.svg', subjectBookId: 'book-2' }, 'book-1'), false);
});

test('dedupes cover sources and preserves requested order', () => {
  assert.deepEqual(
    normalizeCoverSourceCandidateIds(['b', 'a', 'b', 'c'], ['a', 'b', 'c']),
    ['b', 'a', 'c'],
  );
});

test('rejects non-ready ids in the requested list', () => {
  assert.throws(() => normalizeCoverSourceCandidateIds(['missing'], ['a']), /ready/);
});

test('cover image URL is empty until a PNG exists', () => {
  assert.equal(coverImageUrl({ id: 'c1', status: 'queued', outputPath: null }), null);
  assert.match(coverImageUrl({ id: 'c1', status: 'succeeded', outputPath: 'covers/c1.png', updatedAt: new Date('2026-09-15T00:00:00Z') }) || '', /\/api\/cover-candidates\/c1\/image/);
});

test('download filename uses the short id unless the cover is selected', () => {
  assert.equal(coverDownloadFilename({ bookTitle: 'Easy Winter!', coverId: 'abcdef123456', selected: true }), 'easy-winter-cover.png');
  assert.equal(coverDownloadFilename({ bookTitle: 'Easy Winter!', coverId: 'abcdef123456', selected: false }), 'easy-winter-cover-abcdef12.png');
});

test('home preview prefers the selected cover over an interior image', () => {
  const interior = { id: 'int-1', status: 'succeeded', normalizedPath: 'x.svg', vectorizationInputPath: null };
  const cover = { id: 'cov-1', status: 'succeeded', outputPath: 'covers/cov-1.png', updatedAt: '2026-09-15' };
  assert.match(bookPreviewImageUrl({ selectedCover: cover, interiorPreview: interior }) || '', /cover-candidates\/cov-1/);
  assert.match(bookPreviewImageUrl({ selectedCover: null, interiorPreview: interior }) || '', /candidates\/int-1/);
  assert.equal(bookPreviewImageUrl({ selectedCover: { ...cover, outputPath: null }, interiorPreview: interior })?.includes('int-1'), true);
});
```

Use `slugify` from `config.ts` inside `coverDownloadFilename`.

- [ ] **Step 2: Run tests and confirm they fail**

Run: `env -u NODE_OPTIONS npm test -- src/lib/cover-service.test.ts`

Expected: FAIL (module exports missing).

- [ ] **Step 3: Implement helpers and Prisma-backed functions**

Keep `generateBrandCoverStyle`. Replace `generateBookCoverPrompt` as a public API with internal `compileCoverPromptForBook` used by `queueCoverGeneration`.

`normalizeCoverSourceCandidateIds`: if `requestedIds` is not an array of strings, throw `Cover sources must be an array of candidate ids.` Build a `Set` of `readyIdsInBookOrder`. Walk `requestedIds`, skip duplicates, throw `Candidate ${id} is not a ready image in this book.` for unknown ids, return the ordered unique list.

`setCoverSources`: load book; load candidates with `id in requested`, `subject.bookId = bookId`, `status = succeeded`, `normalizedPath not null`; call `normalizeCoverSourceCandidateIds`; save `coverSourceCandidateIds` and `lastActivityAt`.

`queueCoverGeneration`: load book with brand and sources; throw `Select a Brand before generating covers.` / `Generate the Brand cover style from its reference covers first.` / `Select at least one ready image on Review before generating covers.`; for each source id in order, load the candidate+subject; if SVG missing, still create a `failed` cover with error `Source drawing is missing.` and continue; else compile prompt (`prepareCoverPrompt` with try/fallback to deterministic), create `queued` cover with `sourceSubjectName: subject.normalizedName`, `model: resolveBookImageModels(book.imageModels)[0]`, `provider` null until worker; snapshot last `coverBrief`, `coverPrompt`, `coverPromptGeneratedAt`, `coverPromptContext` (include `sourceCandidateIds` and `sourceSubjectNames`) on the book.

`selectBookCover`: null clears `selectedCoverId`. Non-null must be `succeeded` with `outputPath` and `bookId` match or throw `Select a generated cover that is ready.`

`retryCoverCandidate`: status must be `failed`; set `queued`, `availableAt: now`, clear lock/error; keep `promptUsed` and `model`.

Do not call `/images/edits` from this file.

- [ ] **Step 4: Run unit tests**

Run: `env -u NODE_OPTIONS npm test -- src/lib/cover-service.test.ts src/lib/cover-prompt.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cover-service.ts src/lib/cover-service.test.ts
git commit -m "$(cat <<'EOF'
Add cover source, queue, selection and preview helpers.

EOF
)"
```

---

### Task 5: Cover worker queue

**Files:**
- Create: `src/lib/cover-generation-service.ts`
- Create: `src/lib/cover-generation-service.test.ts`
- Modify: `src/worker/index.ts`

**Interfaces:**
- Consumes: `createAiProvider`, `editImage`, `coverStoragePath`, `readStorageObject`/`writeStorageFile`, `GENERATION_CONCURRENCY`, `MAX_AUTO_ATTEMPTS`
- Produces: `rasterizeCoverSourceSvg(svgBuffer: Buffer): Promise<{ buffer: Buffer; contentType: 'image/png' }>`, `processQueuedCovers(): Promise<number>`

- [ ] **Step 1: Write the rasterize test**

```ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { rasterizeCoverSourceSvg } from './cover-generation-service';

test('rasterizes a source SVG to a bounded white-backed PNG', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="white"/><circle cx="100" cy="150" r="40" fill="black"/></svg>');
  const result = await rasterizeCoverSourceSvg(svg);
  assert.equal(result.contentType, 'image/png');
  assert.ok(result.buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
});
```

- [ ] **Step 2: Run and confirm fail**

Run: `env -u NODE_OPTIONS npm test -- src/lib/cover-generation-service.test.ts`

Expected: FAIL.

- [ ] **Step 3: Implement rasterize + queue**

`rasterizeCoverSourceSvg`: Sharp `failOn: 'error'`, flatten `#ffffff`, resize `{ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }`, PNG.

`processQueuedCovers`: loop up to `GENERATION_CONCURRENCY` claims. Claim `queued` or expired-lock `running` covers whose `book.status === 'active'`. Lease 5 minutes, `workerId` prefix `cover:`.

Process:

1. If book not active → `cancelled`, no PNG write.
2. Create `KdpCoverAttempt` running.
3. Read source `normalizedPath`. If missing → fail that cover (retry until `MAX_AUTO_ATTEMPTS`).
4. Rasterize in memory (no staging prefix).
5. `createAiProvider({ model: cover.model })` then `editImage({ prompt: cover.promptUsed, image: { buffer, contentType: 'image/png', filename: 'subject.png' } })`.
6. **Do not** call `hasSignificantColor` / line-art check.
7. Write PNG to `coverStoragePath(bookId, cover.id)`.
8. Re-check book active; if not, delete the PNG and cancel.
9. Mark attempt + cover `succeeded` with dimensions from Sharp metadata.
10. On error: fail attempt; if `attemptCount + 1 < MAX_AUTO_ATTEMPTS` requeue with delay `2000 * cycle`, else `failed`.

Export `processQueuedCovers`.

- [ ] **Step 4: Kick the queue from the worker**

In `src/worker/index.ts`, copy the vectorization in-flight pattern:

```ts
let coverGenerationInFlight: Promise<number> | null = null;

function kickCoverGenerationWork() {
  if (coverGenerationInFlight) return;
  coverGenerationInFlight = processQueuedCovers()
    .catch((error) => {
      console.error('KDP cover generation queue failed:', error instanceof Error ? error.message : error);
      return 0;
    })
    .finally(() => { coverGenerationInFlight = null; });
}
```

Call `kickCoverGenerationWork()` immediately after `kickVectorizationWork()` inside `processQueueOnce`. Do not await it before interior subject work.

- [ ] **Step 5: Run tests**

Run: `env -u NODE_OPTIONS npm test -- src/lib/cover-generation-service.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/cover-generation-service.ts src/lib/cover-generation-service.test.ts src/worker/index.ts
git commit -m "$(cat <<'EOF'
Queue cover image-edits independently from interior generation.

EOF
)"
```

---

### Task 6: Book payload, Home thumbnail, delete cascade

**Files:**
- Modify: `src/lib/book-service.ts`
- Modify: `src/lib/book-summary.test.ts` only if `bookPreviewImageUrl` is re-exported from there; otherwise cover-service tests already cover preview
- Test: add delete-order comment is not a test; add a pure test that `bookPreviewImageUrl` is what `listBooks` will call. Wire `listBooks` and `getBookDetail`.

**Interfaces:**
- Consumes: `coverImageUrl`, `bookPreviewImageUrl`, `candidateImageUrl`
- Produces: `getBookDetail` includes `coverSources`, `coverCandidates`, `selectedCoverId`, `coverBrief`. `listBooks` uses selected cover for `previewImageUrl`. `deleteBook` nulls `selectedCoverId`, deletes cover attempts, then cover candidates, then existing child deletes.

- [ ] **Step 1: Write a failing payload-shape test in `src/lib/cover-service.test.ts`**

Export `mapCoverSources(input, orderedIds)` returning items in `orderedIds` order and omitting ids with no ready row.

```ts
test('maps cover sources in working-set order and drops missing rows', () => {
  const mapped = mapCoverSources([
    { id: 'b', subjectId: 's2', subjectName: 'Owl', imageUrl: '/b' },
    { id: 'a', subjectId: 's1', subjectName: 'Pumpkin', imageUrl: '/a' },
  ], ['a', 'missing', 'b']);
  assert.deepEqual(mapped.map((row) => row.candidateId), ['a', 'b']);
});
```

- [ ] **Step 2: Run and fail, then implement mapper + wire book-service**

`getBookDetail`:

1. Include `coverCandidates: { orderBy: { createdAt: 'desc' }, include: { sourceCandidate: { select: { id: true, subjectId: true } } } }`.
2. Load ready candidates for `coverSourceCandidateIds`.
3. Set `coverSources: mapCoverSources(...)`.
4. Map `coverCandidates` to the spec shape (`imageUrl: coverImageUrl(cover)`, `selected: book.selectedCoverId === cover.id`).
5. Keep `coverBrief`. Stop treating typed `coverSubject` as required UI state. `coverPromptStale` may remain using updated context; it must not block generate.

`listBooks`: also `select selectedCover: { select: { id, status, outputPath, updatedAt } }`. Then:

```ts
previewImageUrl: bookPreviewImageUrl({
  selectedCover: book.selectedCover,
  interiorPreview: preview ? { ...preview, vectorizationInputPath: null } : null,
}),
```

`deleteBook` transaction, before deleting interior candidates:

```ts
await tx.kdpBook.update({ where: { id: bookId }, data: { selectedCoverId: null } });
await tx.kdpCoverAttempt.deleteMany({ where: { cover: { bookId } } });
await tx.kdpCoverCandidate.deleteMany({ where: { bookId } });
```

- [ ] **Step 3: Run tests**

Run: `env -u NODE_OPTIONS npm test -- src/lib/cover-service.test.ts src/lib/book-summary.test.ts`

Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/lib/book-service.ts src/lib/cover-service.ts src/lib/cover-service.test.ts
git commit -m "$(cat <<'EOF'
Expose cover sources on the book and prefer the selected cover thumbnail.

EOF
)"
```

---

### Task 7: API routes

**Files:**
- Create: `src/app/api/books/[bookId]/cover/sources/route.ts`
- Create: `src/app/api/books/[bookId]/cover/generate/route.ts`
- Create: `src/app/api/books/[bookId]/cover/selection/route.ts`
- Create: `src/app/api/cover-candidates/[id]/retry/route.ts`
- Create: `src/app/api/cover-candidates/[id]/image/route.ts`
- Create: `src/app/api/cover-candidates/[id]/download/route.ts`
- Delete: `src/app/api/books/[bookId]/cover/prompt/route.ts` (and the `prompt` directory)

**Interfaces:**
- Consumes: `setCoverSources`, `queueCoverGeneration`, `selectBookCover`, `retryCoverCandidate`, `coverDownloadFilename`, `readStorageObject`
- Produces: HTTP contract from spec §9. 404 missing book/cover, 400 validation.

There is no HTTP test runner. After routes exist, `npm run typecheck` is the automated check.

- [ ] **Step 1: Implement `PUT sources`**

```ts
export async function PUT(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json() as { candidateIds?: unknown };
    return NextResponse.json(await setCoverSources(bookId, body.candidateIds));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Cover source update failed.';
    return NextResponse.json({ error: message }, { status: message === 'Book not found.' ? 404 : 400 });
  }
}
```

`runtime = 'nodejs'`, `dynamic = 'force-dynamic'`.

- [ ] **Step 2: Implement `POST generate`**

Body `{ coverBrief?: string | null }`. Call `queueCoverGeneration`. Return `{ coverCandidateIds }` plus refreshed book fields if cheap; otherwise ids only and let the client reload `GET /api/books/:id`.

- [ ] **Step 3: Implement `PUT selection`**

Body `{ coverCandidateId: string | null }`. Call `selectBookCover`.

- [ ] **Step 4: Implement retry / image / download**

Image route: load cover; if no `outputPath` or status not succeeded → 404; `readStorageObject`; `Cache-Control: no-store`.

Download route: same bytes; load book title and `selectedCoverId`; `Content-Disposition: attachment; filename="${coverDownloadFilename({ bookTitle, coverId: cover.id, selected: book.selectedCoverId === cover.id })}"`.

Retry: `retryCoverCandidate`, 400 if not failed.

- [ ] **Step 5: Delete the old prompt route**

Remove `src/app/api/books/[bookId]/cover/prompt/route.ts`. No remaining import of `generateBookCoverPrompt`.

- [ ] **Step 6: Typecheck**

Run: `env -u NODE_OPTIONS npm run typecheck`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/app/api/books/[bookId]/cover src/app/api/cover-candidates src/lib/cover-service.ts
git commit -m "$(cat <<'EOF'
Add book cover source, generate, selection and download routes.

EOF
)"
```

---

### Task 8: Review gallery and Cover workspace UI

**Files:**
- Modify: `src/app/books/[bookId]/page.tsx`
- Modify: `src/app/books/[bookId]/cover-workspace.tsx`
- Modify: `src/app/globals.css`

**Interfaces:**
- Consumes: book payload `coverSources`, `coverCandidates`, `selectedCoverId`
- Produces: Review **Use for cover** / **Remove from cover**; Cover page source strip, **Generate covers**, gallery with select/download/retry

- [ ] **Step 1: Extend client types on the book page**

```ts
type CoverSource = { candidateId: string; subjectId: string; subjectName: string; imageUrl: string };
type CoverCandidate = {
  id: string;
  status: string;
  sourceCandidateId: string;
  sourceSubjectName: string;
  imageUrl: string | null;
  selected: boolean;
  errorMessage: string | null;
  createdAt: string;
  promptUsed: string;
};
```

Add to `Book`: `coverSources: CoverSource[]; coverCandidates: CoverCandidate[]; selectedCoverId: string | null`.

Remove local `coverSubject` state and `generateCoverPrompt`. Keep `coverBrief`. After `load`, do not copy typed subject.

- [ ] **Step 2: Add source toggle + generate/select/retry actions**

```ts
function isCoverSource(candidateId: string) {
  return (book?.coverSources || []).some((source) => source.candidateId === candidateId);
}

async function toggleCoverSource(candidate: Candidate) {
  if (!book || candidate.status !== 'succeeded' || !candidate.imageUrl) return;
  const current = book.coverSources.map((source) => source.candidateId);
  const candidateIds = current.includes(candidate.id)
    ? current.filter((id) => id !== candidate.id)
    : [...current, candidate.id];
  await apiAction('cover-sources', `/api/books/${bookId}/cover/sources`, 'PUT', { candidateIds });
}

async function generateCovers() {
  await apiAction('generate-covers', `/api/books/${bookId}/cover/generate`, 'POST', { coverBrief: coverBrief.trim() || null });
}

async function selectCover(coverCandidateId: string | null) {
  await apiAction('select-cover', `/api/books/${bookId}/cover/selection`, 'PUT', { coverCandidateId });
}

async function retryCover(coverId: string) {
  await apiAction(`retry-cover-${coverId}`, `/api/cover-candidates/${coverId}/retry`, 'POST');
}
```

- [ ] **Step 3: Review gallery controls**

On a ready candidate card, after Set as final:

```tsx
<button className={`button ghost small ${isCoverSource(candidate.id) ? 'secondary' : ''}`} type="button" onClick={() => void toggleCoverSource(candidate)}>
  {isCoverSource(candidate.id) ? 'Remove from cover' : 'Use for cover'}
</button>
```

Add class `cover-source` on the card when selected (distinct from `final`). Same button in the lightbox for succeeded candidates only. No control on staging/failed.

When `book.coverSources.length > 0`, show a bar:

```tsx
<div className="notice success">
  {book.coverSources.length} image{book.coverSources.length === 1 ? '' : 's'} selected for cover
  <button className="button small" type="button" onClick={() => setTab('cover')}>Open Book cover</button>
</div>
```

Do not change final-selection behavior.

- [ ] **Step 4: Rewrite `CoverWorkspace`**

Replace the central-subject textarea with the source strip. New props:

```ts
{
  book: CoverBook; // add coverSources, coverCandidates, selectedCoverId, hasReadyInteriorImages: boolean
  coverBrief: string;
  busy: boolean;
  onBriefChange: (value: string) => void;
  onRemoveSource: (candidateId: string) => void;
  onGenerate: () => void;
  onSelectCover: (id: string | null) => void;
  onRetryCover: (id: string) => void;
  onOpenSettings: () => void;
  onOpenReview: () => void;
}
```

Copy:

- Title: **Create Book Cover**. Subtitle: pick ready images on Review, then generate one cover per drawing.
- Brand invitations unchanged.
- Empty sources: if `!hasReadyInteriorImages` → “Generate and convert at least one interior image, then mark it on Review.” Else → “Select one or more ready images on Review.” Both include a button calling `onOpenReview`.
- Source strip: thumbnail + subject name + remove.
- Optional cover description.
- **Generate covers** disabled when `busy`, no sources, or Brand/style missing.
- Gallery newest-first (`coverCandidates` already desc). Queued/running: spinner + status. Failed: error + Retry. Succeeded: image, **Select as book cover** or **Selected**, **Download** linking to `/api/cover-candidates/${id}/download`. Collapsed `<details>Prompt used</details>`.

`hasReadyInteriorImages` from `book.subjects.some((subject) => subject.candidates.some((candidate) => candidate.status === 'succeeded' && candidate.imageUrl))`.

- [ ] **Step 5: CSS**

In `src/app/globals.css`:

```css
.cover-source-strip { display: flex; flex-wrap: wrap; gap: 10px; }
.cover-source-chip { display: grid; grid-template-columns: 48px minmax(0, 1fr) auto; gap: 8px; align-items: center; width: min(260px, 100%); padding: 8px; border: 1px solid var(--line); border-radius: 10px; background: #fff; }
.cover-source-chip img { width: 48px; height: 62px; object-fit: contain; background: #fff; }
.candidate-card.cover-source { outline: 2px solid var(--brand); }
.cover-gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 14px; }
.cover-card { display: grid; gap: 8px; padding: 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
.cover-card.selected { border-color: var(--success); }
.cover-card img { width: 100%; height: auto; background: #fff; }
```

Keep image previews on a white paper background.

- [ ] **Step 6: Typecheck**

Run: `env -u NODE_OPTIONS npm run typecheck`

Expected: PASS. No remaining `/cover/prompt` or `coverSubject` textarea.

- [ ] **Step 7: Commit**

```bash
git add src/app/books/[bookId]/page.tsx src/app/books/[bookId]/cover-workspace.tsx src/app/globals.css
git commit -m "$(cat <<'EOF'
Let Review images drive cover generation, selection and download.

EOF
)"
```

---

### Task 9: Docs and verification

**Files:**
- Modify: `docs/product-spec.md`
- Modify: `docs/architecture.md`
- Modify: `docs/continuation-runbook.md`
- Modify: `docs/local-testing.md`

- [ ] **Step 1: Update product spec §5.1.1**

Replace the Cover page bullet and the six prompt-only steps with:

- **Book cover** — select ready Review images, generate one color cover per drawing, choose the book cover.

Numbered flow:

1. Load Brand style, title, format and margins.
2. Same Brand/reference/style prerequisites as today.
3. Cover-specific inputs: ready Review images (required, multi-select on Review), optional cover description. Title is read-only.
4. Print constraints unchanged.
5. Generate compiles a complete prompt per source and queues `/images/edits` with the attached drawing.
6. Covers append as history. The publisher selects one as the book cover and can download any ready PNG. The selected cover is the Home thumbnail. Until then Home uses an interior image.

Remove “The actual cover image candidate queue and `/images/edits` submission remain a later step”.

In §5.1 Dashboard, change “a stable preview from a final image…” to: selected book cover when one exists, otherwise a final interior image or a converted candidate.

In §8, remove the exception that Book cover may defer image-edit after a prompt.

- [ ] **Step 2: Update architecture and runbook**

Architecture: Brand style extraction stays. Cover generation rasterizes the interior SVG, calls `/images/edits`, stores PNG under `books/<id>/covers/`. Separate worker queue, no SVG conversion, no line-art check. Home preview prefers `selectedCoverId`.

Runbook current boundary: replace “Cover image candidates through `/images/edits` remain a later step” with the implemented flow. List spec §3 non-goals as still deferred.

- [ ] **Step 3: Update local testing**

Add a path:

1. On a disposable book with at least two converted Review images, click **Use for cover** on two cards.
2. Open Book cover, optional description, **Generate covers**.
3. With `AI_PROVIDER=mock`, wait until two covers succeed.
4. Select one, download it, confirm Home shows that thumbnail.
5. Confirm **Set as final** still works independently.
6. If a cover fails, Retry keeps the earlier covers.

- [ ] **Step 4: Automated checks**

```bash
env -u NODE_OPTIONS npm test
env -u NODE_OPTIONS npm run typecheck
env -u NODE_OPTIONS npm run lint
```

Expected: all pass.

- [ ] **Step 5: Browser verification (mock)**

Start `AI_PROVIDER=mock npm run local -- --hostname 127.0.0.1 --port 3010` if not running. Use a disposable book. Exercise Review → Cover → select → Home. Desktop and a narrow viewport for the cover strip/gallery. Do not delete existing books.

If no browser tools, curl the new routes against the mock server and say what was not clicked.

- [ ] **Step 6: Commit docs**

```bash
git add docs/product-spec.md docs/architecture.md docs/continuation-runbook.md docs/local-testing.md
git commit -m "$(cat <<'EOF'
Document Review-to-cover generation and the selected cover thumbnail.

EOF
)"
```

---

## Spec coverage

| Spec section | Task |
| --- | --- |
| 4.1–4.7 product decisions | 4, 5, 8 |
| 5 user flow | 8 |
| 6 data model, storage, deletion | 1, 6 |
| 7 prompt + editImage | 2, 3, 5 |
| 8 worker | 5 |
| 9 APIs + book/home payload | 6, 7 |
| 10 UI | 8 |
| 11 errors | 4, 5, 7 |
| 12 tests | 1–6, 9 |
| 13 docs | 9 |
| Non-goals §3 | Global constraints; not implemented |

## Placeholder / consistency notes

- Function names used later match Task 4/5: `setCoverSources`, `queueCoverGeneration`, `selectBookCover`, `retryCoverCandidate`, `coverImageUrl`, `coverDownloadFilename`, `bookPreviewImageUrl`, `processQueuedCovers`, `rasterizeCoverSourceSvg`.
- Download filename always uses `slugify(bookTitle)` and first 8 characters of the cover UUID.
- Cover PNG key is always `coverStoragePath(bookId, cover.id)`.
- `generateBookCoverPrompt` is removed from the public API in Task 4/7.
