# Local testing

This repository is a standalone product. Local testing uses the same Prisma
schema and worker flow as production; only the provider and storage location
are changed for a safe deterministic dry run.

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

Open two terminals from the repository root.

Terminal 1 — web app:

```bash
AI_PROVIDER=mock KDP_STORAGE_ROOT="$PWD/.local-storage" env -u NODE_OPTIONS npm run dev -- --hostname 127.0.0.1 --port 3010
```

Terminal 2 — worker:

```bash
AI_PROVIDER=mock KDP_STORAGE_ROOT="$PWD/.local-storage" env -u NODE_OPTIONS npm run worker
```

Open `http://127.0.0.1:3010`. The mock provider is intentional: it exercises
the full queue, persistence, retry, normalization and export path without
spending generation credits. To exercise the real bridge, use the same two
commands with `AI_PROVIDER=openai_oauth_bridge` and a reachable local bridge.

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
3. Prepare prompts, inspect the generated revision history, and approve the
   prompt set.
4. Generate candidates for all subjects or only a selected/missing subset.
5. Open the review gallery, inspect candidate details/lightbox, and select
   exactly one final image per subject. Generating again must leave older
   candidates available.
6. Export before all subjects are complete, then export again after completing
   the remaining subjects. Each export must have a new version and retain the
   earlier ZIP.
7. Preview the same subject list again and confirm that existing duplicates are
   warned about instead of silently replacing anything.
8. Use the explicit whole-book delete action only with a disposable test book.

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
confirming the delete behavior.
