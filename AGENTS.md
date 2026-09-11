# AGENTS.md — KDP Image Variant Studio

## Mission

This repository contains the standalone KDP Image Variant Studio: a private,
single-user production workspace for creating, reviewing and exporting the
image set of coloring books for Amazon KDP.

The product is persistent and book-centered. It is not a one-shot form, not a
fixed-size run and not a 40-subject workflow.

## Read first

Before changing behavior, read these documents in order:

1. `docs/product-spec.md` — authoritative product requirements and definition
   of done;
2. `docs/architecture.md` — runtime boundaries and responsibilities;
3. `docs/continuation-runbook.md` — safe continuation rules;
4. `docs/local-testing.md` or `docs/deploy.md` — depending on the task.

`docs/goal-instructions.md` contains the copy-paste `goal` prompt for a new
Codex session.

## Non-negotiable boundaries

- Keep this repository independent from YYC Studio.
- Do not modify, import or reuse YYC application code, tables, workflows,
  Etsy integrations, ProductJob logic or shared storage.
- Use PostgreSQL on PVE only through the dedicated `kdp_image_studio` schema.
- Keep the OpenAI-compatible local service server-side and private to the PVE
  network; never expose its
  credentials or endpoint to the browser.
- Never introduce a fixed subject count, a 40-subject gate or a 40-image
  preset.
- Preserve imports, prompt revisions, candidates, selections and exports.
  New generation work must not silently replace historical records.
- Whole-book deletion must remain explicit and confirmed.
- Background, frame/cornice and Canva-oriented export are future composition
  extensions. Do not claim Canva compatibility until the actual workflow has
  been tested.

## Product invariants

- A Book can contain any number of Subjects and can receive multiple imports.
- A generation action supports 1–5 variants and can target all, selected,
  missing or attention subjects.
- A Subject can have many prompt revisions and Candidates, but at most one
  current FinalSelection.
- Exports are immutable, versioned snapshots. Partial exports are allowed and
  must report missing subjects.
- PostgreSQL stores workflow state and metadata. Heavy files stay under the
  configured `KDP_STORAGE_ROOT`.
- The web app handles interaction and state changes. The worker handles
  parsing, prompt preparation, image generation, retries, normalization and
  ZIP packaging.

## Repository map

```text
src/app/                 Next.js pages and API routes
src/lib/                 domain services, parser, AI adapters, storage
src/worker/              long-running queue worker
prisma/                  schema and migrations
scripts/                 deployment scripts
docs/                    product, architecture, testing and deployment docs
ecosystem.config.cjs     PM2 web/worker processes
```

## Development rules

- Inspect existing changes before editing and preserve unrelated user work.
- Use `apply_patch` for file edits.
- Do not commit `.env`, OAuth tokens, database passwords, generated storage or
  local test output.
- Keep user-facing language in terms of books, subjects, prompts, candidates,
  final images and exports. Worker/run/lease terminology belongs in code and
  technical documentation only.
- When adding a feature, update the relevant product or deployment document
  and add a test or end-to-end verification path.
- Prefer the smallest reversible implementation when a product decision is
  genuinely unspecified.

## Local commands

Use `env -u NODE_OPTIONS` in this environment when running Next.js/Prisma
commands because the inherited `NODE_OPTIONS` can break the bundled runtime.

```bash
npm install
cp .env.example .env
npm run db:generate
npm run db:deploy
npm test
npm run typecheck
npm run lint
env -u NODE_OPTIONS npm run build
```

For local development, run `npm run local`; it starts the web app and worker
together using the `.env` configuration, whose example defaults to the OpenAI
OAuth bridge and PostgreSQL. Use `AI_PROVIDER=mock` and a project-local
`KDP_STORAGE_ROOT` only for an explicit no-cost dry run. The complete flow is
documented in `docs/local-testing.md`.

Production uses `AI_PROVIDER=openai_oauth_bridge`, PM2 and the deployment flow
in `docs/deploy.md`. Do not replace that setup with Docker unless explicitly
requested.

## Database and migrations

- The existing PVE PostgreSQL service is the database host.
- Prisma migrations are scoped to `kdp_image_studio`.
- Run `npx prisma validate` and `npm run db:deploy` after schema changes.
- Never run destructive database cleanup commands against shared PVE data.
- Use a clearly named disposable Book for end-to-end tests and delete it only
  through the product after confirming the target.

## Handoff expectation

At the end of a task, report:

- what changed;
- which automated checks passed;
- which browser or deployment checks were performed;
- any intentionally deferred capability or test artifact;
- whether a commit or push was performed.
