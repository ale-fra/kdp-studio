# Local testing

This repository is a standalone product. Local development uses the configured
PostgreSQL database, the OpenAI OAuth bridge and the same Prisma schema and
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

## Start the application

From one terminal in the repository root:

```bash
npm run local -- --hostname 127.0.0.1 --port 3010
```

`npm run local` starts the Next.js web app and the worker together. It forwards
arguments after `--` to Next.js, strips the inherited `NODE_OPTIONS`, and
shuts down both child processes when you press Ctrl+C or either process exits.
Both processes inherit `.env`; the example configuration uses
`AI_PROVIDER=openai_oauth_bridge`, PostgreSQL and the configured
`KDP_STORAGE_ROOT` (by default, the writable project-local `.local-storage`).
For a deterministic mock dry run, use:

```bash
AI_PROVIDER=mock KDP_STORAGE_ROOT="$PWD/.local-storage" npm run local -- --hostname 127.0.0.1 --port 3010
```

Open `http://127.0.0.1:3010`. The mock provider is intentional: it exercises
the full queue, persistence, retry, normalization and export path without
spending generation credits. The normal local command exercises the real
bridge configured in `.env`.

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

1. Create a book with general coloring-book directions and a default variant
   count between 1 and 5.
2. Open the book, add the CSV, inspect the preview, edit a row, and append it.
   Confirm that the new subjects enter prompt preparation automatically and
   then receive queued image generation without separate approval/generation
   clicks.
3. Open Prompt studio while the worker runs and inspect the generated prompt
   revisions. Add another small list later and confirm that only the newly
   imported subjects enter the automatic path.
4. Open the review gallery, inspect candidate details/lightbox, and select
   exactly one final image per subject. Generating again must leave older
   candidates available.
5. From a succeeded candidate, click Generate more. In the prompt chat describe
   a concrete change, verify that the working prompt is updated, and confirm
   Generate image with this prompt. Verify that a new candidate appears after
   the worker completes, the prompt revision history has a new `chat` revision,
   and the original candidate remains available.
6. Export before all subjects are complete, then export again after completing
   the remaining subjects. Each export must have a new version and retain the
   earlier ZIP.
7. Preview the same subject list again and confirm that existing duplicates are
   warned about instead of silently replacing anything.
8. Use the explicit whole-book delete action only with a disposable test book.
   The confirmation names the book and warns that subjects, prompt history,
   original/normalized images and ZIP exports will be removed. After confirming,
   verify that the book disappears from the dashboard and its entire directory
   under `KDP_STORAGE_ROOT/books/<book-id>` is gone.

## Automated checks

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
