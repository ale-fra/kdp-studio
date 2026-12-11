# KDP Image Variant Studio

Standalone single-user workspace for building persistent coloring-book books,
generating configurable image candidates, selecting one final image per
subject, and exporting versioned book snapshots.

The authoritative product requirements are in
docs/product-spec.md. The product is persistent and book-centered: there is no
fixed subject count, no mandatory batch size, and no one-shot run limit.

Agent and maintenance rules are in [AGENTS.md](AGENTS.md).

This repository is independent from YYC Studio. It has its own Prisma models,
private MinIO object-storage prefixes, web process, worker process, and deploy
configuration.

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
the example expects PostgreSQL, a pre-provisioned private MinIO bucket, the
private OpenAI-compatible local service and a server-side `tracer.home` endpoint. Production keeps
the same boundaries with its own credentials.

For an explicit deterministic mock dry run, opt in with:

```bash
AI_PROVIDER=mock npm run local -- --hostname 127.0.0.1 --port 3010
```

For real generation, keep `AI_PROVIDER=openai_oauth_bridge` and configure the
PostgreSQL URL, MinIO credentials, `OPENAI_BASE_URL` and `SVG_TRACE_ENDPOINT`
in `.env`. The browser never calls the local service, tracer service or MinIO.

## Input contract

New book creation starts with a source-first page: paste free-form text, an
editorial draft or CSV, then review the interpreted title and subjects before
the Book is created. The original source is preserved with the initial import.
Existing books can still receive appended imports from Book content → Subjects.
The web UI accepts a CSV, one subject per line, or an editorial-order
mega-prompt. Book-level direction is inferred from the book title and the
current subject catalog when prompts are prepared. CSV headers may include `position`, `subject`,
`constraints`, and `variant_notes`; `subject` is required. Editorial-order
Markdown blocks such as `**1. SUBJECT: One large pumpkin**` followed by one or
more instruction lines are parsed into a subject plus local constraints. A
leading Markdown title is retained as import metadata and never overwrites the
book title automatically. When pasted text mixes prose, headings, bullets and
subject data, the server proposes a structured AI interpretation instead of
silently treating every line as a subject; the rows must still be reviewed
before confirmation. Imports append to the selected book, so a book can be built
over multiple sessions with any number of subjects.
Reusable brand/author art-direction profiles are managed from the Brands
section and selected when a book is created. Each book may add a specific
override without changing the shared profile.
Prompt preparation and the first image generation are queued automatically for
newly imported subjects, and support 1–5 variants per subject. The worker
prepares one subject at a time and does not advance to the next subject until
the current image generation and retries are complete. SVG conversion runs in
its own background queue. Prompt studio and Generation remain
available under Book content for review, retries and explicit additional batches.

## Production shape

The production deployment target is a dedicated PVE LXC using an immutable
Git archive release flow and PM2 for `kdp-web` and `kdp-worker`. PostgreSQL
remains on the existing PVE instance but uses the dedicated `kdp_image_studio`
database, schema and role. MinIO stores permanent SVG candidates and ZIP exports; raster
inputs are temporary objects under `staging/` and are removed after conversion.
The OAuth bridge and tracer remain server-side and are never exposed by the
reverse proxy. The currently verified target is PVE 9 host `pve-new`, LXC 229
(`kdp-studio`) at `192.168.68.36`, published as `kdp-studio.home`. See [local testing](docs/local-testing.md) and
[deployment](docs/deploy.md).

## Useful commands

```bash
npm run typecheck
npm test
env -u NODE_OPTIONS npm run build
npm run db:deploy
```

## License

The KDP Image Variant Studio source code is licensed under the
[Apache License, Version 2.0](LICENSE). The bundled Lato fonts are distributed
under the [SIL Open Font License 1.1](assets/fonts/OFL.txt).
