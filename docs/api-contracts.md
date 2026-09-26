# Book API contracts

The UI loads the current section independently. Pagination bounds a response,
not the number of subjects, candidates, imports or exports in a book.

## Reads

| Endpoint | Response |
| --- | --- |
| `GET /api/books` | Home summaries, aggregate progress, one preview and latest completed export per book |
| `GET /api/books/:id/summary` | Book settings and aggregate counts, without subject or candidate history |
| `GET /api/books/:id/status` | `{ version, active }`, private revalidation with `ETag` / `If-None-Match` / `304` |
| `GET /api/books/:id/subjects` | Subject metadata and current revision metadata; default 25, maximum 50 |
| `GET /api/books/:id/review` | Default 10 subject groups, maximum 12; first 10 compact candidates per group and its current final |
| `GET /api/subjects/:id/candidates` | Earlier candidate cards; default 10, maximum 20 |
| `GET /api/subjects/:id/prompt-revisions` | Full revisions and current working revision; default 5, maximum 20 |
| `GET /api/candidates/:id` | Full compiled prompt and generation/conversion attempt details, loaded on demand |
| `GET /api/books/:id/batches` | Batch summaries; default 12, maximum 50 |
| `GET /api/books/:id/cover` | Cover settings, selected source previews and cover history; default 12, maximum 50 |
| `POST /api/books/:id/cover/prepare` | `{ design, method?: "prepared" \| "manual" }`; 202 with operationId; freezes inputs and prepares editable prompts asynchronously |
| `POST /api/books/:id/cover/generate` | `{ preparationId, approved: true, design, prompts: [{ sourceCandidateId, prompt }] }`; 202 with candidate IDs; preserves exact approved prompt bytes; stale inputs return 409 |
| `POST /api/books/:id/cover/preview` | `{ design }`; PNG preview of series layout using the first selected source drawing; no AI image request |
| `GET /api/cover-candidates/:id` | Exact prompt, saved design, requested settings, output metadata, attempts and reference metadata; excludes private storage paths |
| `GET /api/cover-candidates/:id/inputs/:index` | Immutable reference or source image from the candidate snapshot |
| `GET /api/cover-candidates/:id/layout` | Download editable SVG for a ready series cover; 404 if unavailable |
| `DELETE /api/cover-candidates/:id` | Requires `{ "confirm": true }`; removes one cover and its PNG, clears its selection if selected, rejects generating covers with `409 COVER_IN_PROGRESS`; storage failure returns `502 COVER_DELETE_FAILED` and retains the cover for retry |
| `GET /api/books/:id/exports` | Export summaries without manifests; default 12, maximum 50 |
| `GET /api/exports/:id` | Frozen manifest and status; `downloadUrl` is null until completed |
| `GET /api/operations/:id` | Interior prompt, cover prompt or cover-style operation status and public result |

Lists return `{ items, nextCursor }`; pass `cursor` and optional `limit` for the
next page. Cover uses `coverCandidates` instead of `items` alongside settings.
Cursors encode ordered values and an ID tie-breaker, and are bound to their
book/subject, filter and sort. Clients must treat them as opaque. Review filters
are `all`, `ready`, `missing`, `selected`, `failed`, `attention`; sorts are
`position`, `activity`, `status`. These are live lists: changing positions,
statuses or filters while traversing can change subsequent membership.

Subject cards contain revision IDs/counts, not prompt text. Candidate cards
contain public model/status/date/batch metadata and an image URL, not prompts,
attempts or storage paths. Earlier candidates load separately and an older
selected final remains visible even when outside the first candidate page.

The book version is incremented by database triggers on workflow changes,
including final reselection and brand edits. A matching status ETag avoids
aggregate queries. The UI polls status while visible (1.8 seconds during work,
30 seconds when idle). Changed status refreshes only the current section.
When browsing later pages or expanded history, it offers a refresh button to
preserve the user's place. Hidden pages stop polling.

Permanent image URLs include a version. They use
`Cache-Control: private, max-age=31536000, immutable`; staging and unversioned
URLs revalidate. An obsolete version returns 404 instead of serving different
bytes under the same immutable URL.

The former full `GET /api/books/:id` returns `410 BOOK_DETAIL_REMOVED`. The
repository UI no longer calls it. PATCH settings and confirmed DELETE remain
on that path; release the new web app and worker together.

## Mutations

JSON requests require `Content-Type: application/json`; empty command bodies
are `{}`. Parsing and Zod validation precede writes. JSON has a 2 MiB streamed
body ceiling, with field-specific text limits. Invalid JSON or an empty
selection never becomes an all-subject action.

Creation/import, batch generation, candidate retry/improvement, prompt
preparation, cover generation/style/retry and export/retry require an
`Idempotency-Key` (1–160 letters, digits, dots, colons, underscores or hyphens).
Keys are scoped to the action and resource. A database advisory transaction
lock serializes equal keys; the action and stored result commit together.
The same key/input replays the result, and different input returns 409. Keys
currently persist without an expiry. The browser retains pending keys in
memory after network/server failures; callers needing recovery across reloads
must retain their own key.

Generation and prompt preparation take explicit targets:

```json
{ "target": { "scope": "selected", "subjectIds": ["subject-id"] }, "variantCount": 3 }
```

Other scopes are `all`, `missing` (without a final), and `attention`; they must
omit `subjectIds`. Resolution occurs on the server across the whole book.
Generation requires approved revisions with enough variants for every target;
pending prompt/first-generation work conflicts rather than being overwritten.
All IDs are checked against their parent resource in the private single-user
workspace; there is no invented multi-user ownership model.

- Import preview persists nothing. Confirmation accepts the reviewed rows,
  creates them in one transaction, and returns the created IDs.
- Batch creation returns 201 plus `Location`; subjects and candidates commit
  together. Candidate retry creates new history and returns
  `sourceCandidateId`, `batchId`, `candidateId`.
- Prompt preparation returns 202 with `operationId` and `statusUrl`.
  Approval accepts `revisions: [{ subjectId, revisionId }]` and validates the
  entire selection before writing. Editors send `expectedRevisionId`;
  a stale or busy prompt returns 409.
- Cover generation and style analysis return 202. AI calls run in the worker.
  Changing the brand after requesting style analysis fails that operation
  instead of applying an obsolete result.
- Export returns 202 and immediately freezes selections, ordered asset keys,
  prompts, sources, title, page size and manifest. The worker packages that
  snapshot through `queued/running/completed/failed`. Retrying a failed export
  preserves its ID, version and snapshot. Download returns 409 until ready.
- Whole-book DELETE still requires `{ "confirm": true }`; storage cleanup
  remains synchronous, with errors reported. Asynchronous deletion is deferred.
- Reference uploads are capped at 50 MiB per file, with a 51 MiB multipart
  body ceiling checked while streaming before multipart parsing. Apply the
  matching limit at the proxy using `docs/Caddyfile.example`.

Export/style work has a five-minute renewable lease with a unique attempt
token. Completion only succeeds for the current owner. Expired work can be
reclaimed after restart. Export attempts write separate object keys, and an
unsuccessful attempt removes its output. A crash during upload can still leave
an orphan object; no destructive storage sweep is introduced here.

## Errors

```json
{ "error": { "code": "BOOK_NOT_FOUND", "message": "Book not found.", "requestId": "..." } }
```

Responses also carry `X-Request-Id`. Validation is 400; missing resources 404;
state/revision/idempotency conflicts 409; oversized bodies 413; provider
failures/timeouts 502/504; unexpected internal failures 500. `429` is reserved
for an actual rate limit; this release does not add a global limiter. Proxy
rejections can use the proxy's native error body. Asynchronous failures appear
on the operation/export resource rather than changing the original 202.

## Validation

See `docs/local-testing.md` for the rollback-only PostgreSQL regression and
browser acceptance path. Run migrations and regenerate Prisma before starting
the new web app/worker. Both migrations are additive and preserve history.
