# Local testing

This repository is a standalone product. Local development uses the configured
PostgreSQL database, the private OpenAI-compatible local service and the same Prisma schema and
worker flow as the rest of the application. The mock provider is available as
an explicit opt-in for a deterministic dry run.

## First setup

```bash
npm install
cp .env.example .env
npm run db:generate
npm run db:deploy
```

Set `DATABASE_URL` in `.env` to a local or development PostgreSQL database
whose Prisma URL includes `?schema=kdp_image_studio`. Never commit `.env`.
Before starting the app, provision the private bucket named by
`KDP_STORAGE_BUCKET`, configure its S3-compatible credentials, and verify that
the worker can reach `SVG_TRACE_ENDPOINT` (normally `http://tracer.home/trace`).
The application does not create the bucket.

## Start the application

From one terminal in the repository root:

```bash
npm run local -- --hostname 127.0.0.1 --port 3010
```

`npm run local` starts the Next.js web app and the worker together. It forwards
arguments after `--` to Next.js, strips the inherited `NODE_OPTIONS`, and
shuts down both child processes when you press Ctrl+C or either process exits.
Both processes inherit `.env`; the example configuration uses
`AI_PROVIDER=openai_oauth_bridge`, `OPENAI_BASE_URL`, PostgreSQL, MinIO and the server-side SVG
tracer. For a deterministic mock dry run, use:

```bash
AI_PROVIDER=mock npm run local -- --hostname 127.0.0.1 --port 3010
```

Open `http://127.0.0.1:3010`. The mock provider is intentional: it exercises
the full queue, persistence, SVG validation and export path without spending
generation credits. The normal local command exercises the real bridge and
tracer configured in `.env`. In the real-bridge configuration,
`OPENAI_OAUTH_REASONING_EFFORT` applies to chat-based prompt work, while
`OPENAI_OAUTH_IMAGE_QUALITY` applies to the image request itself.
For real cover-style extraction, the worker reads and normalizes the
private reference objects before sending them inline to the bridge's Responses
endpoint. No localhost or public application URL needs to be reachable from
the bridge.

The importer also accepts an editorial-order Markdown/text source. A block such
as `**1. SUBJECT: One large pumpkin**` followed by `Show only five large
sections.` becomes one subject with the following line stored as its local
constraint. Metadata headings are ignored as subjects, and the parser does not
impose a subject-count limit. If a source uses a less consistent AI-written
structure, auto-detection marks it for the server-side AI normalizer; the
resulting rows are explicitly shown as an interpretation and require review
before import confirmation.

## API regression without persistent test data

After `env -u NODE_OPTIONS npm run db:generate` and
`env -u NODE_OPTIONS npm run db:deploy`, run the ordinary checks and the
explicit database regression:

```bash
env -u NODE_OPTIONS npm test
env -u NODE_OPTIONS npm run typecheck
env -u NODE_OPTIONS npm run lint
env -u NODE_OPTIONS npm run build
env -u NODE_OPTIONS KDP_API_DB_TEST=1 node --import tsx --test src/lib/api-integration.test.ts
```

The database regression uses `.env` but runs all fixtures inside a transaction
that is rolled back. Real workers cannot see or claim them. It uses a mock AI
provider and in-memory object storage: 53 subjects, 25 candidates for one
subject, import idempotency/conflicts, cursor traversal, ETag reselection,
ownership checks, atomic prompt approval, stale edits, prompt/style operations,
frozen exports, failed packaging and retry. No real AI requests or storage
writes occur. This test is skipped by the ordinary suite unless opted in.

For browser acceptance, open Home, a book Overview, Subjects, Prompt studio,
Review, Generation, Cover, Exports and Brands. Check the following:

1. Review shows ten groups and Next/Previous traverse the whole book; filters
   and sort reset the cursor. Select page affects only visible subjects, while
   explicit all/missing/attention generation scopes resolve across the book.
2. Opening an image requests candidate detail; opening Prompt studio's editor
   requests revisions. Earlier candidate/revision history loads on demand.
3. Network traffic uses summary/section/status, never the retired full-book
   GET. A repeated unchanged status request returns 304. Hidden tabs stop
   polling. Expanded history displays a refresh notice when new work arrives.
4. On a disposable test book, request an export, change its final selection,
   and verify the completed download/manifest still describes the requested
   snapshot. Repeat the same request key and verify there is one version.
5. Request a brand style, leave and reopen the brand, and verify progress is
   recovered. Edit its references before processing and verify the outdated
   operation fails without overwriting the edited brand.
6. Navigate Overview → Cover → Review → Cover without reloading. Cover must
   wait for its own data and show the references without a rendering error.
   Open **Delete** on a cover and cancel: the cover and selection must remain.
   On a disposable book, confirm deletion of an unselected cover and then a
   selected cover. Only the chosen cover disappears each time; deleting the
   selected cover clears the Home cover thumbnail. The source drawings,
   other covers and exports stay intact. Delete is unavailable while a cover
   is generating, and a failed deletion remains visible inside the dialog.

The rollback-only database regression also verifies single-cover deletion,
selection clearing, attempt cleanup, preserved source images/exports, queued
and terminal covers, running-cover rejection, and retry after storage errors.

### Cover quality and series-layout acceptance

See the [2026-09-20 verification record](cover-quality-verification.md) for
real generation results, retained QA fixtures and provider limitations.

Run `env -u NODE_OPTIONS KDP_API_DB_TEST=1 npm test` for the rollback-only cover
regression. It verifies prompt preservation, stale-input rejection, real multipart
reference ordering, independent cover settings, two models × two variants,
immutable inputs after originals change, selection preservation, and reuse of
saved artwork after a simulated export failure. Image calls and storage are
stubbed in this test; it does not claim live provider quality.

For browser verification, create a clearly named disposable Book and Brand.
Copy a ready drawing into that Book, use the supplied Summer benchmark under
`docs/assets/cover-quality/`, and limit real image generation to one candidate
per mode with one model. On a database shared with production, run the local web
process alone and call `processQueuedCoverPreparations(bookId)` and
`processQueuedCovers(bookId)` only for this fixture. Do not launch a generic local
worker that could claim unrelated production work. If local dev exhausts file
watchers, use `npm run build` followed by `next start` on an unused loopback port.

Verify the following in the browser:

1. Exact title line breaks, subtitle, footer and author survive preparation.
   The reviewed prompt remains editable and Generate stays unavailable before
   review. Changing any design input invalidates approval.
2. Full-cover mode sends the reference and drawing together. Compare the ready
   cover with the benchmark at thumbnail and 100% sizes. Inspect saved inputs,
   prompt, requested settings and actual returned/exported dimensions.
3. Series mode previews without AI generation. Rendered wording must exactly
   match the fields; all important content must fit inside configured margins.
   Download both PNG and SVG and verify text remains editable in the SVG.
4. Navigate Overview → Cover → Review → Cover; saved design and history load.
   Check Brand text/layout defaults and a narrow viewport for overflow. The
   existing selection and interior candidates must remain unchanged.

Record provider errors and unsupported settings directly; never downgrade
quality, drop reference images or switch models silently to make a test pass.
Retained QA Books/Brands must be identified in the handoff and deleted only
through the confirmed product deletion flow when their removal is authorized.

Use the product's explicit confirmed deletion for any separately created
browser test book. The rollback-only regression needs no cleanup.

## Small import sample

The product accepts any number of subjects. This four-row CSV is enough to
exercise import preview, editing and append without creating a large test
book:

```csv
position,subject,constraints,variant_notes
1,"One large traditional pumpkin","No face, no vines","Centered upright"
2,"One calm owl perched on a short branch","Large clear outline, no tiny feather detail","Side view"
3,"One simple basket holding four apples","Exactly four apples, no background","Basket slightly angled"
4,"One single acorn with a broad cap","No leaves, no texture clutter","Large centered silhouette"
```

## Manual acceptance path

1. From the dashboard click **New book**, paste a free-form editorial source
   or the CSV sample, and click **Analyze source**. Confirm that the next screen
   clearly labels the result as an interpretation, exposes the detected title,
   lets you edit/reorder/remove subjects, and shows the original source.
2. Open Brands, inspect the seeded Emily Cartwright profile, and create or
   edit another reusable author style. Confirm the editor is grouped as
   Identity, Cover identity, Series layout, Print defaults and Interior images. Confirm that
   description, default cover format, four safe margins and ordered
   reference-cover uploads are preserved after saving, and that the editor
   stays open so style extraction can follow in the same session. Remove one
   reference through the in-app confirmation and confirm that its preview
   disappears without deleting the Brand. With at least one saved reference,
   click **Generate from references**, verify that a reusable cover-style
   profile appears, and confirm that adding/removing a reference clears the
   old extracted style.
3. On the interpretation screen confirm that both image-model checkboxes are
   selected by default and that the per-subject image-count summary is not
   shown. Select a brand and add a book-specific override such as "Prefer
   centered compositions for this title". Confirm the overview shows both the
   selected brand and override after confirming the interpretation.
4. Confirm the interpretation and create the book. Verify that the original
   source is stored as an import, prompt preparation uses the title, brand and
   current subject catalog, and the new subjects enter image generation
   automatically without separate approval/generation clicks. Verify that
   prompt preparation starts for one subject at a time: the next subject must
   not enter prompt preparation until the current subject's image candidates
   and image-generation retries have finished. SVG conversion may continue in
   the background while the next subject is prepared. With a raster provider,
   observe the candidate move through **Converting to SVG**; the temporary
   `staging/<book-id>/.../input.png` object must be visible in the review
   gallery as a temporary preview while **Converting to SVG** is shown. After
   successful conversion the staging object must disappear, the preview must
   refresh to the SVG image and the candidate must expose the SVG asset.
5. Open Prompt studio while the worker runs and inspect the generated prompt
   for the brand traits and book override. Edit the brand profile and confirm
   that existing revisions still show the old source directions; re-preparing
   a subject creates a new revision with the updated profile.
6. Add another small list later and confirm that only the newly
   imported subjects enter the automatic path.
7. Open the review gallery, inspect candidate details/lightbox, and select
   exactly one final image per subject. Generating again must leave older
   candidates available. On a disposable book with at least two converted
   images, click **Use for cover** on two cards, open Book cover, optionally
   set exact cover text, choose references and click **Prepare prompts**.
   Review both drafts, approve them and generate one variant with one model.
   With `AI_PROVIDER=mock`, wait until two full covers succeed, select one,
   download it, and confirm Home
   shows that thumbnail. Confirm **Set as final** still works independently.
   If a cover fails, Retry must keep the earlier covers. On a wide desktop viewport, confirm that six
   candidate images fit on one subject row; click an image to open the full
   details/lightbox. In the detail view, confirm the model badge sits beside
   the close button, the provider notice is absent, and the prompt is a
   fixed-height selectable text block with internal overflow. Confirm that
   succeeded candidates expose **Set as final** and **Improve image** actions
   in the detail view. Review cards should have no separate Details action;
   clicking the image is the entry point. On narrower
   viewports the gallery should reduce the column count without horizontal
   clipping.
   Confirm that **Prompt used** contains the shared black-and-white line-art
   requirements and the selected composition instruction. The variant editor
   should describe variants as composition instructions, not standalone
   prompts.
8. From a succeeded candidate, click Improve image. Verify that the source
   candidate's model is selected by default in the checkbox selector; select
   the other model as well, describe a concrete change in the prompt chat,
   and confirm Create improved image. Verify that one new candidate per
   selected model appears after the worker completes, the prompt revision
   history has a new `chat` revision, and the original candidate remains
   available.
9. Export before all subjects are complete, then export again after completing
   the remaining subjects. Verify both export modes: **Final images only**
   contains the current final selections, while **All generated images** also
   contains succeeded non-final candidates. Verify that each ZIP contains the
   top-level `svg/` and `pages/` directories plus one versioned book-level PDF,
   with matched numbered `.svg` and `.png` files and no subject folders or JSON
   sidecars. Confirm that the default page size is 1533×2000 px (8.625×11.25
   in) and uses the frame; in all mode, variant numbers are included in both
   filenames. Change the selector to px, mm and cm on separate disposable
   exports and confirm width and height are converted rather than left at the
   same numeric values, while the page raster and PDF use the selected dimensions.
   Open the PDF with `pdfinfo`, confirm its page count matches the number of
   PNGs, confirm its physical page size matches the selection, and render
   representative pages with `pdftoppm` to verify that the frame and artwork
   are not stretched or cropped. Candidates still converting or failed are
   omitted and reported as missing where applicable. Each export must have a
   new version and retain the earlier ZIP.
10. Open the existing book's Book content → Subjects section, preview the same subject list again and confirm that existing duplicates are
   warned about instead of silently replacing anything.
11. Use the explicit whole-book delete action only with a disposable test book.
   The confirmation names the book and warns that subjects, prompt history,
   SVG assets, temporary staging objects and ZIP exports will be removed. After
   confirming, verify that the book disappears from the dashboard and both its
   `books/<book-id>` and `staging/<book-id>` MinIO prefixes are empty.

## Maze acceptance

Run the checks in [Maze](maze.md#verification). Use the included strawberry and
styled SVGs to verify preserved source vectors, internal obstacle clearance,
manual openings, automatic AI object-name suggestions that leave the source
filename in place until **Apply suggested name** is clicked, two-file ZIP
downloads, saved-version recovery and Studio themes. Confirm that new Book saves
are paused without affecting existing saved mazes.
The dedicated database test rolls back all fixtures and uses in-memory storage.
Browser acceptance uses an isolated web process on port 3012 without a worker.

## Automated checks

### Home, review shortcuts, and themes

For this UI-only verification, start just the local web process with
`env -u NODE_OPTIONS npm run dev -- --hostname 127.0.0.1 --port 3010`.
This allows read-only inspection of configured books without starting another
worker. Use existing books only for read-only checks; new imports, generations,
selections and exports are not required for this acceptance path.

1. On the home, verify the compact book list, previews, search and filters.
   There should be no global metric cards or Exports sidebar link. Separate
   books with matching titles should show their creation dates.
2. Open a review shortcut. The URL must include `tab=review&filter=ready`,
   the left sidebar book menu must show Book content expanded with Review gallery current,
   and the gallery must contain only subjects with a succeeded SVG candidate
   and no final selection. Reload and verify the same section and filter.
   Change to All subjects and verify the URL and gallery agree.
   From the same book, open Overview, then Book cover / Cover: the URL must
   become `tab=cover` and the page title must be Create Book Cover. Without a
   Brand, references or extracted style, the form must stay closed and invite
   the matching next step. With a ready Brand, the page must show title,
   references, style, format, orientation and safe-margin constraints, accept
   a required central subject and optional description, and produce a complete
   saved prompt with the replay sections, exact title and reserved top/bottom
   bands. Changing the subject or description must offer regeneration only;
   changing Brand references must clear the style; changing title, format or
   margins must mark the previous prompt outdated. The actual image-edit
   request remains intentionally unavailable until the prompt has been
   reviewed.
3. Check an active book: ready images remain reviewable while other work
   proceeds, and the home updates without losing the search or filter.
   Failed historical variants with usable alternatives must not create a
   permanent attention warning. Synthetic cases are covered by the summary
   tests, including paused work and current prompt errors.
4. Verify the latest-export link points to the existing version's download
   route. Partial and all-images exports must be labelled clearly. Open
   Exports through a completed book's shortcut without creating a new export.
5. With no saved preference, the page should use Light even if the operating
   system prefers Dark. Switch to Dark, navigate to a book/Brands/New book,
   and reload: the choice must persist without a light flash. Switch back to
   Light and verify the original white surfaces. Candidate artwork remains
   on white paper in both modes. Check the selector in another local tab.
6. Inspect desktop and 320–390 px layouts in both themes. Navigation, theme
   selection, search, actions and long titles must remain usable without
   horizontal clipping. The theme control shows Light/Dark buttons on desktop
   and sun/moon icons on mobile, with the active option visibly highlighted.
   Verify keyboard focus and Enter/Space activation on both theme buttons,
   and that the active button exposes its pressed state. With reduced motion
   enabled, the active background must move without animation.

### Comparing image models

1. Analyze a disposable source with two subjects. On **Review the
   interpretation**, select **2.0** and **2.5 Flare**, with **Variants per
   model** set to 3. The summary must show 6 images per subject and 12 total.
   Deselecting both disables confirmation; selecting just one shows 3 per
   subject and 6 total. Return to the source and back and verify the chosen
   models stay selected.
2. Confirm with both models selected. Reload the Book and verify its settings
   keep both models. Prompt preparation produces three composition variants
   per subject. Automatic generation queues six candidates per subject: the
   same three prompts for each model, with model metadata present immediately.
3. In **Review gallery**, verify the blue **2.0** and violet **2.5 Flare**
   labels and borders on queued, converting, succeeded and failed candidates.
   Compare the same variant side by side. Click an image to open its details and confirm the
   label agrees with the candidate. Choose a final from either model; the
   green final marker must preserve the model color and only one final may
   remain selected.
4. Retry one failed candidate and use **Improve image** on one succeeded
   candidate. The source model should be checked by default; selecting both
   models creates one new candidate per selected model.
   Request an additional generation with both models and verify the full
   multiplicative count and historical images remain available.
5. Change Book settings to one model while other candidates are queued.
   Settings edits must survive automatic page polling. Queued work and its
   retries retain their model; a later import/additional generation uses the
   new selection. Legacy images retain their recorded labels; absent metadata
   is shown as **Model not recorded**.

The automated model tests stub image HTTP responses and database writes; they
verify counts, prompt parity, validation and model retention without creating
a Book or spending image-generation credits. Browser QA can additionally use
intercepted API fixtures for the confirmation, review and settings screens.
Real model output quality must be assessed separately through the configured
private bridge.

### Commands

```bash
npm test
npm run typecheck
npm run lint
env -u NODE_OPTIONS npm run build
npx prisma validate
npm run db:deploy
```

When testing against the PVE database, use the dedicated application schema
and do not run destructive cleanup commands against the database. Create a
clearly named disposable book and remove it through the product only after
confirming the delete behavior. If an asset cleanup error is reported, do not
retry against another book until the storage path has been inspected.
