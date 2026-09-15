# Book cover candidates from Review images

Status: draft for implementation. Product language stays books, subjects, covers, selections and downloads.

Date: 2026-09-15

## 1. Problem

The Book cover page only compiles a text prompt from a typed “central subject”. Interior images already exist on Review gallery. Homepage thumbnails still come from an interior coloring page. The publisher cannot generate, compare, choose or download actual cover images.

## 2. Goal

The publisher picks one or more ready Review-gallery images, generates one color cover per selected drawing via server-side `/images/edits`, then selects and downloads a cover. The selected cover becomes the book thumbnail on Home.

## 3. Non-goals

- Cover ZIP / PDF export, bleed, or print-exact pixel composition.
- Sending Brand reference files as extra `/images/edits` inputs (extracted style in the prompt is enough).
- Multiple image models or 1–5 variants per source image in one Generate action.
- Vectorizing covers to SVG.
- Using covers as interior coloring pages or export items.
- Changing the one-final-image-per-subject rule for interiors.

## 4. Product decisions (locked)

1. Any successfully converted Review candidate can be a cover source, including images that are not the coloring-page final.
2. Each cover is an image-edit of that drawing, using Brand style, exact title, format and safe margins.
3. One Generate action creates one cover per currently selected source image.
4. Covers are dedicated records. They never enter the interior candidate, SVG or export pipeline.
5. New Generate actions append history. Selecting a cover does not delete others.
6. At most one selected cover per book. That image is the Home thumbnail. Until then, Home keeps the interior-image fallback.
7. Optional cover description remains for atmosphere. The typed central-subject field is removed.

## 5. User flow

1. On Review gallery, mark ready candidates with **Use for cover**. Selection is multi-select and independent from **Set as final**.
2. A bar shows how many images are selected and links to Book cover. The lightbox has the same control. Staging, queued and failed images cannot be selected.
3. Book cover shows Brand prerequisites, format/margins, a removable strip of selected drawings, and an optional cover description. Empty sources send the publisher to Review.
4. **Generate covers** queues one image-edit per current source. In-progress, ready and failed covers appear in a history gallery.
5. Each ready cover has **Select as book cover** and **Download**. Failed covers have **Retry**. The compiled prompt is a collapsed inspector, not the main workspace.
6. Home uses the selected cover when one exists.

## 6. Data model

### 6.1 Book

Keep existing `coverBrief`, `coverPrompt`, `coverPromptGeneratedAt` and `coverPromptContext` as last-generate snapshots. Stop using `coverSubject` as an input; leave the column in place (do not drop it in this change). `coverPromptContext` snapshots source candidate IDs and subject names plus Brand/title/format/brief; it is debugging metadata and does not block a later Generate.

Add:

- `coverSourceCandidateIds String[]` — ordered working set of interior `KdpCandidate` IDs for the next Generate. Not history.
- `selectedCoverId String?` — at most one `KdpCoverCandidate`. Unique. `onDelete: SetNull`.

### 6.2 Cover candidate

New `KdpCoverCandidate` in schema `kdp_image_studio`:

| Field | Role |
| --- | --- |
| `id` | UUID |
| `bookId` | owning book |
| `sourceCandidateId` | interior candidate used as the drawing (`onDelete: Restrict`) |
| `sourceSubjectName` | snapshot of the subject display name at queue time |
| `promptUsed` | complete prompt sent to `/images/edits` |
| `status` | `queued`, `running`, `succeeded`, `failed`, `cancelled` |
| `outputPath` | MinIO key for the canonical PNG |
| `contentType`, `width`, `height`, `bytes` | stored after success |
| `provider`, `model` | pinned before first attempt; retry keeps them |
| `errorMessage` | last failure |
| `attemptCount` | generation retries |
| `availableAt`, `lockedAt`, `lockExpiresAt`, `workerId` | same lease pattern as interior generation |
| `createdAt`, `updatedAt` | timestamps |

Index: `(bookId, createdAt)`, `(status, availableAt)`, `(sourceCandidateId)`.

Attempt history: `KdpCoverAttempt` mirroring `KdpGenerationAttempt` (`attemptNumber`, provider/model, status, request id, output path, error, timestamps). Retries append attempts and do not overwrite earlier rows.

### 6.3 Storage

Canonical PNG key:

`{bookStoragePath(bookId)}/covers/{coverCandidateId}.png`

That prefix is already removed by whole-book deletion via `bookStoragePaths`. Do not store covers under `staging/`. Temporary raster used only as the edits input may live in memory or a short-lived staging object deleted after the edits call returns.

### 6.4 Deletion

`deleteBook` must delete cover attempts and cover candidates in the same transaction as other book records, before deleting the book row. Workers must not claim cover work for a book whose status is not `active`.

## 7. Prompt and image-edit contract

### 7.1 Prompt

Reuse the existing sectioned cover prompt (Use case, Asset type, Subject, Style, Composition, Text, Typography, Constraints, Avoid, and related sections).

Changes:

- Cover subject is the source subject’s `normalizedName`, not free text.
- The prompt must state that the attached image is the subject drawing: keep its identity, restyle it into a commercial color cover, do not turn it into line art, do not invent a different subject.
- Title, Brand style, optional brief, format and safe margins stay as today.
- Compile the prompt on the server at Generate time. Persist it on the cover candidate as `promptUsed`. Also snapshot the last prompt on the Book for debugging.

If chat prompt preparation fails, keep the deterministic fallback, with the same attached-drawing language.

### 7.2 Image edit

Add `editImage` to `AiProvider`:

```ts
editImage(input: {
  prompt: string;
  image: { buffer: Buffer; contentType: string; filename: string };
}): Promise<GeneratedImage>
```

OpenAI-OAuth adapter: `POST {OPENAI_BASE_URL}/images/edits` as multipart (`image`, `prompt`, `model`, `n=1`, size/quality from existing env). Browser never calls this.

Mock adapter: return a deterministic PNG that is distinct from interior mock images.

Source drawing:

1. Load the interior candidate’s canonical SVG (`normalizedPath`).
2. Rasterize with Sharp to a bounded PNG (same 1600px-inside cap used for Brand references is enough).
3. Flatten on white.
4. Send that PNG as the `image` field.

Do **not** run the black-and-white line-art check on covers. Covers are color.

Model: the book’s first selected public image model (`imageModels[0]`, else the configured default). Pin it on the cover candidate before the first attempt.

Size: use the existing image-size env (`OPENAI_OAUTH_IMAGE_SIZE`) unless the bridge documents a cover-specific size. Do not invent a print-DPI raster in this change.

## 8. Worker

Cover generation is a separate queue, started like vectorization so it does not own the interior subject gate.

`processQueueOnce`:

1. Kick vectorization (existing).
2. Kick cover generation (new, non-blocking in-flight promise).
3. Continue prompt / interior generation as today.

Claim logic: claim up to `GENERATION_CONCURRENCY` `queued` covers whose leases have expired, only for books with `status = active`. Same lock/retry limits as interior generation (`MAX_AUTO_ATTEMPTS`). Failed covers stay failed until explicit Retry. Covers for different books may run in the same kick; interior subject gating does not apply.

Retry: set status `queued`, clear lock, keep `promptUsed` and `model`.

Cancellation: book deletion marks in-flight covers `cancelled` and must not write a PNG after the book is no longer active.

## 9. APIs

All routes are server-side Next.js. Errors: 404 for missing book/cover, 400 for validation.

| Method | Path | Behavior |
| --- | --- | --- |
| `PUT` | `/api/books/[bookId]/cover/sources` | Body `{ candidateIds: string[] }`. Replace the working set. Each ID must be a ready interior candidate of this book (`status = succeeded` and `normalizedPath` present). Dedupe, preserve order. |
| `POST` | `/api/books/[bookId]/cover/generate` | Body `{ coverBrief?: string \| null }`. Requires Brand, extracted style, and at least one source. Creates one queued `KdpCoverCandidate` per current source, in source order. Does not delete earlier covers. Removing a source later does not unselect an already selected cover. |
| `PUT` | `/api/books/[bookId]/cover/selection` | Body `{ coverCandidateId: string \| null }`. Null clears. Non-null must be a succeeded cover of this book. |
| `POST` | `/api/cover-candidates/[id]/retry` | Requeue a failed cover. |
| `GET` | `/api/cover-candidates/[id]/image` | Private PNG, `Cache-Control: no-store`. |
| `GET` | `/api/cover-candidates/[id]/download` | Same bytes with `Content-Disposition: attachment`. Filename is `{book-slug}-cover.png` when this cover is the book’s selected cover, otherwise `{book-slug}-cover-{first-8-id-chars}.png`. |

Remove `POST /api/books/[bookId]/cover/prompt` as a user-facing text-subject action. Prompt compilation is internal to generate.

Book GET includes:

```ts
coverSources: Array<{
  candidateId: string;
  subjectId: string;
  subjectName: string;
  imageUrl: string;
}>
coverCandidates: Array<{
  id: string;
  status: string;
  sourceCandidateId: string;
  sourceSubjectName: string;
  imageUrl: string | null;
  selected: boolean;
  errorMessage: string | null;
  createdAt: string;
  promptUsed: string;
}>
selectedCoverId: string | null
coverBrief: string | null
```

Home `listBooks` `previewImageUrl`: selected succeeded cover image route if present, else current interior fallback.

## 10. UI

### Review gallery

- On each ready candidate card and in the lightbox: **Use for cover** / **Remove from cover**.
- Selected cards get a distinct cover marker, separate from the green final marker.
- Sticky or header bar when `coverSources.length > 0`: “N images selected for cover” and **Open Book cover** (`tab=cover`).
- Toggling calls `PUT .../cover/sources` with the updated ordered list (append on add, remove on uncheck). Do not change final selection.

### Book cover

- Keep Brand/style/format/margins and the existing Brand invitations.
- Replace the central-subject textarea with the source-image strip. Removing an image updates sources immediately.
- Empty state: no ready interiors vs none selected, with a link to Review.
- Optional cover description field.
- Primary button **Generate covers**, disabled without sources or while Brand/style is missing.
- Gallery of all cover candidates, newest first. States: queued/running spinner, succeeded image, failed message + Retry.
- Succeeded: **Select as book cover**, **Download**. Selected cover has a clear selected status.
- Collapsed “Prompt used” per cover.

### Home

Selected cover thumbnail when available. Interior fallback otherwise. No new Home filters.

## 11. Error handling

- Selecting a non-ready or foreign candidate: 400, working set unchanged.
- Generate without Brand/style/sources: 400, no rows created.
- Missing SVG for a source at generate or worker time: that cover fails; other covers in the same action still queue.
- Edits/provider failure: retry until `MAX_AUTO_ATTEMPTS`, then `failed`.
- Image route with no PNG: 404.
- Selecting a non-succeeded cover: 400.

## 12. Testing

Automated:

- Source validation: only ready same-book candidates; order and dedupe.
- Generate: N sources → N new covers; second generate appends; Brand/style missing rejected.
- Prompt: attached-drawing language; exact title; format/margins; deterministic fallback.
- Adapter: `/images/edits` multipart; mock `editImage`.
- Selection: one selected cover; Home preview prefers it; clearing restores interior fallback.
- Worker: does not vectorize; does not apply line-art color check; skips non-active books; retry keeps model.
- `deleteBook` removes cover rows.

Browser / local:

- Mark two Review images, open Cover, generate (mock provider), select one, download, confirm Home thumbnail.
- Confirm Set as final is unchanged.
- Confirm a failed cover can be retried without deleting history.

Use a disposable named book for any live-bridge check. Do not delete existing books.

## 13. Docs to update

- `docs/product-spec.md` §5.1.1 Book cover and related Brand/cover bullets: sources from Review, image-edit generation, multiple covers, selection, Home thumbnail. Remove “prompt-only / later step” language.
- `docs/architecture.md`: cover candidate queue, PNG storage, `/images/edits`, independence from SVG conversion.
- `docs/continuation-runbook.md`: cover image-edit is implemented; remaining non-goals listed in §3.
- `docs/local-testing.md`: Review → Cover → select → Home thumbnail path, including mock.

## 14. Assumptions

- The private OpenAI-compatible service exposes `/images/edits` with the same auth as `/images/generations`. If it does not, the adapter fails with a clear server-side error; do not fake success.
- Rasterizing the stored SVG is the source of truth for the drawing. Staging PNGs from interior conversion are not relied on.
- Cover PNG dimensions follow the image provider size, not Brand inches. Print-size composition is out of scope.
- `coverSourceCandidateIds` may point at a candidate that later remains succeeded; there is no interior-candidate delete path except whole-book delete.

## 15. Implementation sequence

1. Schema/migration and Prisma types.
2. Prompt + `editImage` adapter + tests.
3. Cover service: sources, generate, select, retry, image/download, delete cascade.
4. Worker queue.
5. Book/home payloads.
6. Review + Cover UI.
7. Product/architecture/testing docs.
8. Automated checks (`npm test`, typecheck, lint) and browser verification of the mock path.
