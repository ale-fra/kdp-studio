# Production architecture

The application is intentionally independent from YYC Studio. The production
deployment uses a dedicated LXC and the existing PostgreSQL service; it does
not create a new PostgreSQL server or share application tables.

```text
browser
  │ HTTP polling
  ▼
Next.js web (:3010) ── PostgreSQL schema kdp_image_studio
  │                         │
  │ local job state         │ source of truth for statuses/prompts/selections
  ▼                         │
Node worker ────────────────┘
  │
  ├─ parser and prompt preparation
  ├─ private OpenAI-compatible local service (server-side only)
  ├─ image normalization with Sharp
  ├─ temporary raster staging in MinIO
  ├─ SVG tracing through the server-side tracer service
  ├─ permanent SVG storage in MinIO
  ├─ framed Canva page composition with Sharp
  ├─ ordered PDF binding from composed pages
  └─ ZIP export
```

The database stores workflow state and metadata. MinIO is the only application
object store. Brand reference covers live under `brands/<brand-id>/references`
and are served only through server-side image routes. Raster output is staged temporarily under `staging/<book-id>` so
the separate SVG queue can resume after a worker restart; the staging object is
deleted after the SVG is committed. Permanent candidate assets are SVGs under
the Book prefix, and exports are ZIP objects in the same private bucket. The
browser never calls the OAuth bridge, tracer service or MinIO directly. During
conversion, the browser may request the server-side candidate-image route,
which reads the staged PNG as a temporary review preview; once the SVG is
committed, the same cache-busted candidate URL serves the permanent SVG.

During export, the worker keeps the candidate SVG bytes unchanged in the `svg/`
directory and renders a separate `pages/` PNG from the same SVG. The page
renderer uses the fixed `canva_7x9_frame` profile, fits the source SVG viewBox
proportionally inside the measured composition box and applies the stored frame
asset to the selected white page (1533×2000 px by default). Composition failure
aborts that export snapshot; it never replaces the canonical SVG candidate.
The worker then binds the composed PNG pages, in export order, into one
book-level PDF. The selected export size drives both the page raster and PDF
MediaBox; physical-unit PNG sizes use the project density of approximately 178
DPI. The PDF is an additional delivery view; it does not replace the clean SVGs
or the individual PNG pages.

Before upload to the tracer, the worker normalizes the temporary PNG to the
bounded `SVG_TRACE_INPUT_WIDTH` × `SVG_TRACE_INPUT_HEIGHT` canvas (defaults to
1024 × 1328, preserving the KDP portrait ratio at the native generation
width). The generated content is never enlarged for tracing. `KDP_WIDTH` and
`KDP_HEIGHT` remain final-output metadata defaults and do not determine the
tracer input size.

The S3 client is configured server-side through `KDP_STORAGE_*`. The bucket is
pre-provisioned and not created by the application. A lifecycle rule should
expire orphaned `staging/` objects after the configured operational window.

Raster-to-SVG conversion is isolated behind `ImageVectorizer`. The current
implementation is an HTTP adapter for `SVG_TRACE_ENDPOINT`; it sends the PNG
as the `image` multipart field and the tracer options as the `options` JSON
field. A successful response must be `image/svg+xml` and is validated before
being stored. Conversion has its own queue, lease, retry count and
`KdpVectorizationAttempt` history.

Brand profiles are stored in the same dedicated schema. A Brand owns reusable
cover references, a human-maintained cover description and structured default
format/safe-margin values in addition to the existing interior art-direction
prompt, plus an extracted cover-style prompt generated from the references. A
Book may select one reusable brand profile and keep a book-specific override.
The worker first analyzes up to six private reference images through the
bridge's multimodal Responses endpoint. Cover preparation is a separate
`cover_preparation` operation. It freezes normalized PNG copies of the selected
references and source drawings, including SHA-256 digests, under
`books/<book-id>/cover-inputs/`. A context fingerprint invalidates approval when
the Book, Brand, sources, content, layout or settings change. Approval creates
one candidate per source/model/variant and stores the submitted prompt verbatim;
it never invokes a second text-model call. The image-edit adapter submits all
reference PNGs followed by the subject PNG as `image[]` multipart fields, with
explicit cover quality and size. Unsupported bridge requests fail visibly;
there is no automatic reference-free or lower-quality fallback.

Candidate snapshots own exact content, selected references, geometry, requested
size, quality, layout and prompt-preparation provenance. Frozen inputs are retained
for the Book lifetime, including after reference replacement or candidate
deletion. Worker claims use unique owner tokens and renewed leases. New requests
use `queued_v2`/`running_v2`, preventing older workers from claiming work they
cannot replay. Historical candidates remain supported without invented snapshots.

The worker saves raw artwork before composition. Composition retries reuse it,
preserving paid generations when rendering or storage fails. Full-cover PNGs fit
the configured canvas without cropping. Series mode removes only edge-connected
near-white background pixels, then composes the artwork, deterministic pastel
wash and measured Lato glyphs. PNG rendering uses glyph paths; the companion SVG
keeps editable text and embeds fonts/artwork. Renderer version, font hashes,
safe-area measurements and actual returned/exported dimensions are recorded.
Files use unique paths under `books/<book-id>/covers/<candidate-id>/` so a stale
claim cannot overwrite another attempt. Completion is conditional on ownership.
Cover assets never enter the interior SVG tracing or
the interior export pipeline. Cover work is a separate worker queue and does
not hold the interior subject gate. The publisher selects at most one cover;
Home uses that image as the book thumbnail when it exists. Changing Brand
references clears the extracted style so it cannot be reused stale. The
browser never calls the OAuth bridge or object storage.

The prompt-preparation JSON contract is owned by the server-side system
instructions and is appended after the brand profile data. Brand text, book
overrides and subject input are treated as reference data and cannot redefine
the response shape. The adapter also rejects unexpected top-level output keys
before a revision is saved.

Prompt revisions keep the canonical prompt separate from composition-only
variant instructions. A server-side prompt compiler combines them into the
complete prompt stored in each immutable candidate `promptUsed` snapshot. The
revision records a `delta` or `full` variant format so historical deterministic,
LLM and Improve image revisions can be replayed without guessing. The image
provider is never called with an uncompiled delta.

Books store an `imageModels` array. New books snapshot the explicitly selected
models (or both public models if omitted); an empty array on a legacy Book
retains the single configured fallback. A generation batch snapshots those
models and expands each subject's 1–5 compiled variant prompts across them.
`variantCount` remains the count per model; `candidateCount` includes all
models. Candidates store provider/model before entering the queue and are
unique by batch-subject, model and variant number. The adapter receives each
candidate's saved model and the batch quality without changing global process
configuration, so parallel requests and retries cannot switch models.
Improve image defaults to the source candidate's model, but can target any
selected public model and creates one new candidate per selected model.
Individual retries keep the source model. The browser receives only public
model identifiers; bridge endpoints and credentials remain server-side.

New-book onboarding analyzes source text through a server-side preview route
before a Book exists. Free-form input may be normalized by the AI adapter into
title, detected directions and subject rows. The browser presents that draft
for review; confirming it uses one transaction to create the Book, preserve the
original Import, create Subjects and queue their prompt preparation. Abandoning
the analysis therefore does not leave a partial Book.

Whole-book deletion first quiesces the book, removes its related workflow
records in a transaction, and then removes both the permanent Book prefix and
the matching MinIO staging prefix. Workers do not claim work for a book marked
for deletion, and asset cleanup errors are surfaced instead of being silently
ignored.

## Maze activity workspace

The interactive native SVG maze engine lives in `src/lib/maze/` and runs in the
browser. It preserves source SVG document isolation while raster masks provide
geometry analysis. The Next.js API stores append-only `KdpMazeVersion` snapshots
under a Book's `KdpMaze` and writes their original/puzzle/solution assets below
the private Book storage prefix. Book locks, expected versions and idempotency
protected historical saves; new Book saves are currently paused at the API.
When a new source is loaded, the editor automatically sends a bounded preview
to a server-side route, which calls the private bridge with `gpt-6-luna` at
`max` reasoning to identify the object and suggest a name. The source filename
remains the default; the suggestion is stored separately until the user applies
it. The editor packages its current puzzle and solution SVGs into a named ZIP,
and saved versions have immutable ZIP downloads. This interactive activity does
not use the image-generation worker or create AI Candidates. See [Maze](maze.md)
for boundaries and APIs.

## Bounded book APIs and background operations

Screen-specific reads, cursor limits, request validation, idempotency and
error contracts are documented in [api-contracts.md](api-contracts.md).
The browser polls a database-backed book version rather than repeatedly
loading the full book graph. SQL aggregates compute progress; candidates and
prompt history are fetched only for the displayed section or opened detail.

The web app creates frozen export snapshots and queues brand-style analysis.
The worker handles their expensive file/AI work independently of the interior
subject gate. Renewed leases and attempt tokens protect completion after a
restart or competing claim. Database triggers invalidate read versions when
workflow records change, including workers and final-selection edits.

Cover preparation and generation run alongside SVG conversion and do not own
the interior subject gate. Local verification may call either processor with a
Book ID to avoid processing unrelated queues against the shared database.

The worker claims prompt work and image candidates with short leases. Imported
subjects enter the prompt queue as part of the import transaction. Prompt
preparation is strictly serial: one subject is prepared at a time. Once its
prompt revision is prepared, the worker moves that same subject into a
separate automatic-generation queue and reuses the normal generation-batch
action. Automatic generation claims are short-lived and recoverable, so a
worker restart cannot leave a subject between prompt preparation and image
generation.

The worker keeps a subject-level gate for image generation. It processes up to
`GENERATION_CONCURRENCY` candidates in parallel (default 5) only for the
current subject. A newer subject cannot enter prompt preparation until all
image-generation calls and their retries for the current subject have either
succeeded or reached a terminal failure. SVG conversion is a separate
background queue: it may process staged candidates from any completed subject
without blocking prompt preparation or image generation for the next subject.
Generation and SVG conversion have independent retry and lease state. Every
generation action creates new candidate history; it never replaces an earlier
candidate.

The review gallery's Improve image chat is handled by a server-side Next.js
route. It sends the current candidate prompt and the bounded conversation to
the configured AI provider; the browser never calls the OpenAI OAuth bridge.
Confirming the revised prompt creates a new prompt revision and a generation
batch with one candidate per selected model in one database transaction.
