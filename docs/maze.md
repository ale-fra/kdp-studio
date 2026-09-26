# Maze workspace

Maze is available in the Studio sidebar at `/maze`, with the same navigation,
controls and light/dark themes as the book workspace. A book's sidebar opens
Maze scoped to that book. Candidate details offer **Create maze**; the editor
also provides a paged picker for ready SVG candidates.

## Source and feature parity

The geometry engine was brought into `src/lib/maze/` from the user's
`maze-system` checkout on 2026-09-26. It has no runtime dependency on that
checkout, Vite, another application, or an image provider. Its four built-in
examples and original regression SVGs are included here. The previous vanilla
HTML/CSS interface is replaced with the Studio's React interface.

The integrated controls retain:

- SVG upload and drag/drop; Fish, Ring, Circle and Star examples;
- automatic region selection, interior region and filled silhouette;
- 8–32 cells along the longest side, wall thickness and opening spacing;
- repeatable seed-based regeneration;
- independent START, FINISH and solution colors; editable endpoint wording;
- automatic openings, custom border positions, reset, arrow-key selection,
  Enter/Space confirmation and Escape cancellation;
- manual positions retained through regeneration and snapped at a new density;
- a visible solution toggle in the preview and separate maze/solution SVGs in
  one ZIP download;
- unique-path and corridor/cell reporting, plus fit and zoom controls.

The source remains a native SVG resource, preserving paths, curves, styles,
definitions, groups, gradients, local references and self-contained images.
Raster analysis finds the playable region and tests clearance along grid
edges; its trace clips generated maze walls and never replaces the original
outline. Authored internal details remain obstacles. Only one connected
region is used; disconnected regions are never bridged across blank space.
Filled silhouettes keep their fill and use contrasting white walls. Two
reversible masks open the border at START and FINISH. Endpoint labels and
direction arrows occupy exterior space; sheet margins preserve the aspect.

Raster uploads, remote resources, active SVG content and verified Canva import
are outside the original generator's supported input/output contract. Uploads
are bounded to 8 MB. SVG user-space corridor widths are labelled as such; they
are not a physical print-size or KDP margin certification.

## Persistence and book integration

When a new source is loaded, the editor automatically identifies the drawing
and suggests an object name. With the OpenAI-compatible bridge configured, this
sends a bounded PNG preview using `gpt-6-luna` with `max` reasoning; the browser
never sees bridge credentials or endpoints. The object-name field defaults to
the source filename. The AI suggestion is shown separately and changes that
field only after the user clicks **Apply suggested name**. If suggestion fails,
the maze remains usable and the user can retry. Maze creation and local ZIP
download work without choosing a Book.

Saving new mazes to a Book is currently paused in the editor and the
`POST /api/mazes` endpoint returns `410 MAZE_SAVE_PAUSED`. Existing saved mazes
remain browsable and their immutable versions remain downloadable. This pause
does not delete data or alter any Book assets.

The editor's **Download maze ZIP** contains two independent files:
`<object-name>-maze.svg` has the solution hidden and
`<object-name>-solution.svg` has it visible. The ZIP is named
`<object-name>-maze.zip`. The editor packages the current preview; saved-library
downloads package the exact immutable version selected.

Each immutable version owns the source SVG, puzzle SVG and solution SVG under
`books/<book-id>/mazes/<maze-id>/<version-id>/` in private MinIO. PostgreSQL
stores its title, source name/provenance, complete settings (including seed and
manual openings), engine version and report. All three assets must be written
before the database version becomes visible. A failed write cleans only its
attempt prefix. Version saves require the current latest version and use the
normal request idempotency contract, preventing stale updates and duplicate
versions after a lost response.

Saved mazes are browsable by Book with bounded pages. Opening a version restores
its original source/settings; its downloads always serve the frozen bytes.
Unsaved drafts are also kept in this browser's IndexedDB. A draft is not a
server backup; download its ZIP before switching browsers/devices. Changing a
source deliberately starts a new maze and clears manual openings. Previously
saved versions remain in the library.

Mazes are book activity assets with their own SVG downloads. They do not add
Subjects, image-generation Candidates, FinalSelections or interior export
items. Existing book image selection, generation and ZIP/PDF snapshots retain
their existing behavior. Whole-book confirmed deletion cascades maze metadata
and removes the Book storage prefix, including maze assets.

## Boundaries and API

Interactive SVG analysis/rendering runs in the browser to preserve native SVG
semantics and immediate endpoint editing. The Next.js API owns validation,
storage and persistence; the existing worker owns image generation and book
ZIP/PDF packaging. The browser never contacts MinIO, the bridge or the tracer.

- `GET /api/mazes?bookId=<optional>&cursor=<optional>`: 20 mazes, latest-version
  metadata and private preview links; no SVG source/settings payloads.
- `POST /api/mazes`: currently returns `410 MAZE_SAVE_PAUSED` while Book
  saving is parked.
- `GET /api/mazes/<id>?version=<optional>`: selected/latest version and its
  original source; the latest version number is returned separately.
- `GET /api/mazes/<id>/versions/<n>/asset?kind=puzzle|solution|source&download=1`:
  immutable private SVG. Removing download serves an image preview.
- `GET /api/mazes/<id>/versions/<n>/download`: ZIP containing the immutable
  puzzle and solution SVGs for that version.
- `POST /api/mazes/suggest-name`: bounded SVG input; returns the identified
  object name after the private LLM call.
- `GET /api/mazes/sources?bookId=<id>&cursor=<optional>`: 24 ready source images.
- `GET /api/mazes/sources/<candidate-id>`: ready SVG and source-book identity.

Stored SVGs are parsed and checked, including nested data SVGs. Active content,
external resource references and editor-only handles are rejected. Asset routes
use an SVG content type, nosniff and sandbox CSP. The editor rebuilds from the
sanitized source instead of injecting a server-supplied puzzle into page HTML.

## Verification

```bash
env -u NODE_OPTIONS npm run db:generate
env -u NODE_OPTIONS npx prisma validate
env -u NODE_OPTIONS npm run db:deploy
env -u NODE_OPTIONS npm test
env -u NODE_OPTIONS KDP_API_DB_TEST=1 node --import tsx --test src/lib/maze.test.ts
env -u NODE_OPTIONS npm run typecheck
env -u NODE_OPTIONS npm run lint
env -u NODE_OPTIONS npm run build
```

The database regression uses one rolled-back transaction and in-memory storage;
no fixture is committed, and no paid request or real storage write occurs.
The browser suite starts only a local web server on loopback port 3012 using
the production build. It uses installed Chrome by default; set
PLAYWRIGHT_CHANNEL for another installed Playwright channel.

Browser checks include exact source-vector preservation, pixel comparisons on
the original strawberry and styled SVGs, solution collision checks at four
densities, all examples, endpoint keyboard editing, local draft recovery,
saved-version UI and light/dark desktop/mobile layouts. Test reports/screenshots
stay under ignored `test-results/` and do not form application data.

For the automatic name/ZIP flow, upload or choose a recognizable SVG and wait
for the shape/name suggestion. Confirm the object-name field still contains the
source filename, then click **Apply suggested name** and verify the field and
ZIP filename update. Also confirm a failed AI suggestion leaves the original
name and maze usable and exposes a retry. Download the ZIP and verify it is
named `<object-name>-maze.zip` and contains both `<object-name>-maze.svg` and
`<object-name>-solution.svg`; the latter must show the solution while the
former hides it. Confirm the editor does not offer a Book save action, the save
endpoint returns `410`, and previously saved versions still open and download
as ZIPs.

`test/browser/maze.spec.ts` still exercises the earlier Save to Book UI and does
not verify the automatic suggestion/apply flow. Use the manual acceptance path
above to verify the new name/ZIP behavior until that browser script is revised.

### Earlier verification record — 2026-09-26

This record predates the object-name/ZIP download flow and paused Book-save
controls. The new name and ZIP behavior has a manual acceptance path above and
has not yet been browser-verified.

- Prisma generation/validation succeeded; the only pending migration,
  `20260926120000_maze_workspace`, was applied to the configured dedicated
  `kdp_image_studio` database/schema. Migration status is up to date.
- The ordinary suite passed 131 tests, with 3 opt-in database tests skipped.
  The dedicated maze database suite passed all 4 tests using rollback-only
  fixtures and in-memory storage, including book-deletion cascades.
- TypeScript, ESLint and the production build passed. The build includes
  `/maze` and the five maze API route patterns.
- All 13 Chrome browser tests passed, including the book-image picker,
  versioned save/reopen flow, local drafts, manual opening retention,
  full-sheet preview fitting, 320/390 px layouts and both themes.
- The strawberry audit preserved all 14 authored paths. Changed source pixel
  channels: 0; changed/covered seed pixels: 0; solution/obstacle collisions: 0.
  The styled artwork and three additional densities also passed pixel and
  collision comparisons.

Browser save/source tests use intercepted API fixtures; real persistence is
covered by the separate PostgreSQL transaction test. No persistent QA Book,
maze, image generation or paid provider request was created. Screenshots and
downloaded QA SVGs are retained only under ignored `test-results/maze-artifacts/`.
These are local checks; the application has not been deployed to PVE by this task.
