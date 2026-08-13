# KDP Image Variant Studio

Standalone single-user workspace for building persistent coloring-book books,
generating configurable image candidates, selecting one final image per
subject, and exporting versioned book snapshots.

The authoritative product requirements are in
docs/product-spec.md. The product is persistent and book-centered: there is no
fixed subject count, no mandatory batch size, and no one-shot run limit.

Agent and maintenance rules are in [AGENTS.md](AGENTS.md).

This repository is independent from YYC Studio. It has its own Prisma models,
storage root, web process, worker process, and deploy configuration.

## Local setup

```bash
npm install
cp .env.example .env
npm run db:generate
npm run db:deploy
env -u NODE_OPTIONS npm run dev -- --hostname 127.0.0.1 --port 3010
```

In a second terminal, run the worker:

```bash
env -u NODE_OPTIONS npm run worker
```

For a deterministic local dry run, use the mock provider and a project-local
storage directory:

```bash
AI_PROVIDER=mock KDP_STORAGE_ROOT="$PWD/.local-storage" env -u NODE_OPTIONS npm run dev -- --hostname 127.0.0.1 --port 3010
AI_PROVIDER=mock KDP_STORAGE_ROOT="$PWD/.local-storage" env -u NODE_OPTIONS npm run worker
```

For real generation, set `AI_PROVIDER=openai_oauth_bridge` and configure the
server-side local bridge variables. The browser never calls the bridge.

## Input contract

The web UI accepts general directions plus either a CSV or one subject per
line. CSV headers may include `position`, `subject`, `constraints`, and
`variant_notes`; `subject` is required. Imports append to the selected book,
so a book can be built over multiple sessions with any number of subjects.
Prompt preparation and image generation support 1–5 variants per subject.

## Production shape

The production deployment target is a dedicated PVE LXC using an immutable
Git archive release flow and PM2 for `kdp-web` and `kdp-worker`. PostgreSQL
remains on the existing PVE instance but uses a dedicated `kdp_image_studio`
schema and role. The OAuth bridge remains local-only and is never exposed by
the reverse proxy. See [local testing](docs/local-testing.md) and
[deployment](docs/deploy.md).

## Useful commands

```bash
npm run typecheck
npm test
env -u NODE_OPTIONS npm run build
npm run db:deploy
```
