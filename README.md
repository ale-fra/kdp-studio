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
npm run local -- --hostname 127.0.0.1 --port 3010
```

`npm run local` starts the web app and worker together, forwards any arguments
to Next.js, removes the inherited `NODE_OPTIONS`, and stops both processes when
one exits or you press Ctrl+C. Both processes use the `.env` configuration:
the example defaults to the OpenAI OAuth bridge, PostgreSQL and the writable
project-local `.local-storage` directory. Production keeps its own server-side
storage configuration.

For an explicit deterministic mock dry run, opt in with:

```bash
AI_PROVIDER=mock KDP_STORAGE_ROOT="$PWD/.local-storage" npm run local -- --hostname 127.0.0.1 --port 3010
```

For real generation, keep `AI_PROVIDER=openai_oauth_bridge` and configure the
PostgreSQL URL plus server-side local bridge variables in `.env`. The browser
never calls the bridge.

## Input contract

The web UI accepts general directions plus either a CSV or one subject per
line. CSV headers may include `position`, `subject`, `constraints`, and
`variant_notes`; `subject` is required. Imports append to the selected book,
so a book can be built over multiple sessions with any number of subjects.
Prompt preparation and the first image generation are queued automatically for
newly imported subjects, and support 1–5 variants per subject. The Prompt
studio and Generation tabs remain available for review, retries and explicit
additional batches.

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
