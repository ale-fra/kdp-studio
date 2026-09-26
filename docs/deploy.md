# Production deployment on PVE

The recommended production setup is a dedicated LXC and the PostgreSQL service
already running on PVE. Docker is deliberately not the first deployment
method: PM2 keeps the web process, worker and local OAuth bridge integration
simple while the database remains outside the LXC.

## Current production target

The live deployment verified on 2026-09-16 is:

- PVE 9 host `pve-new`, LXC 229 (`kdp-studio`), internal address
  `192.168.68.36`.
- Application root `/opt/kdp-image-variant-studio`, with immutable release
  directories under `releases/` and `current` pointing to the active release.
- `pm2-kdp-studio.service`, running both PM2 processes as user `kdp-studio`
  with `PM2_HOME=/home/kdp-studio/.pm2`.
- Caddy hostname `kdp-studio.home`, forwarding to the web process on port
  `3010`; the worker has no public port.

The `yyc-studio` host is the separate YYC LXC and must not be used for this
application. Keep its storage, database and process manager independent.

## One-time server setup

```bash
sudo mkdir -p /opt/kdp-image-variant-studio/{releases} /var/lib/kdp-image-variant-studio
cd /opt/kdp-image-variant-studio
git clone <standalone-repository-url> source
cd source
```

Create `/opt/kdp-image-variant-studio/.env.production` on the server. Keep the
database URL, bridge token, MinIO credentials and tracer settings in that file;
do not commit it. Use Node.js 24 LTS for deployment and both PM2 processes.
The file is parsed as dotenv data with Node's `parseEnv`, never executed by a
shell. Quote JSON with single quotes around the complete value, for example:

```dotenv
SVG_TRACE_OPTIONS_JSON='{"threshold":128,"turdsize":2,"alphamax":1,"opttolerance":0.2,"turnpolicy":4,"opticurve":1}'
```

Do not backslash-escape the double quotes inside this single-quoted value.
Use the existing PVE PostgreSQL endpoint with the dedicated database
`kdp_image_studio`, the `kdp_image_studio` schema and its dedicated application
role. The migrations create that schema and only the application tables inside
it. Do not point this app at `yesyoucutter_automation` or copy the YYC `.env`
wholesale: copy only the database connection and bridge settings needed by this
standalone app, then use `?schema=kdp_image_studio`.

The app connects server-side to the private OpenAI-compatible local service
with `OPENAI_BASE_URL` (the current PVE endpoint is
`http://openai-oauth.home/v1`, verified from CT 228). It is not proxied by
Caddy and is never called by the browser. Production should use
`AI_PROVIDER=openai_oauth_bridge`; `AI_PROVIDER=mock` is only for local
verification. `OPENAI_OAUTH_BASE_URL` remains a legacy fallback for existing
environments.

Set `OPENAI_OAUTH_REASONING_EFFORT` (for example `medium`) for the server-side
chat calls used by import normalization, prompt preparation and Improve image.
This setting is not sent to image generation; image requests use
`OPENAI_OAUTH_IMAGE_MODEL`, `OPENAI_OAUTH_IMAGE_QUALITY` and
`OPENAI_OAUTH_IMAGE_SIZE`.

Cover-style extraction reads Brand references from private object storage and
sends bounded, normalized image data to the bridge's Responses endpoint. The
browser still never calls the bridge or MinIO, and the bridge does not need to
download a URL from the application.

Provision the MinIO bucket named by `KDP_STORAGE_BUCKET` before the first
release. Keep it private, non-versioned and accessible to the web/worker role
for `PutObject`, `GetObject`, `HeadObject`, `ListObjectsV2` and deletes. Set
`KDP_STORAGE_ENDPOINT`, `KDP_STORAGE_REGION`, `KDP_STORAGE_ACCESS_KEY`,
`KDP_STORAGE_SECRET_KEY` and `KDP_STORAGE_FORCE_PATH_STYLE` in the production
environment. Add an external lifecycle rule that expires objects below
`<KDP_STORAGE_PREFIX>/staging/` after 24 hours.

Set `SVG_TRACE_ENDPOINT` to the server-side tracer URL, plus
`SVG_TRACE_TIMEOUT_MS`, `SVG_TRACE_CONCURRENCY`, `SVG_TRACE_MAX_ATTEMPTS`,
`SVG_TRACE_INPUT_WIDTH`, `SVG_TRACE_INPUT_HEIGHT` and
`SVG_TRACE_OPTIONS_JSON`. The default temporary tracer canvas is 1024 × 1328;
it is independent from the final KDP canvas. The tracer is called only by
`kdp-worker`; it is not published through Caddy.

## Release deployment

When the production host has a checked-out copy of this repository, the
standard release command is:

```bash
git pull --ff-only
./scripts/deploy.sh
```

The script archives the commit into an immutable release directory, validates
the production configuration, runs `npm ci --include=dev`, generates Prisma,
applies migrations, builds Next.js, switches the
`current` symlink and reloads both PM2 processes. A specific commit can be
deployed with `./scripts/deploy.sh <commit>`.

The release order is intentionally migration-before-reload. If a migration or
build fails, the current PM2 release is not switched.

The current `kdp-studio` installation is deployed from the workstation rather
than from a repository checkout inside the LXC. For that target, transfer the
selected commit as a Git archive to a new release directory on `pve-new` and
LXC 229, then run the same release steps as the `kdp-studio` user:

```bash
git archive <commit> | ssh pve-new \
  "pct exec 229 -- tar -x -C /opt/kdp-image-variant-studio/releases/<commit>"
```

After extracting and setting ownership, the target-specific sequence is:

1. Validate `.env.production` with `scripts/production-env.cjs`.
2. Run `npm ci --include=dev`, `npm run db:generate`,
   `npm run db:deploy` and `npm run build` in the new release directory.
3. Point `/opt/kdp-image-variant-studio/current` at the new release.
4. Run `pm2 startOrReload .../current/ecosystem.config.cjs --update-env` and
   `pm2 save` with `PM2_HOME=/home/kdp-studio/.pm2`.
5. Run `scripts/verify-production.cjs` before treating the release as live.

Do not copy `.env.production` into the archive or transfer it through Git.
The release directory is switched only after validation, migrations and the
build succeed. If any step fails, leave `current` and the running PM2 release
unchanged.

Both PM2 app definitions load the complete production environment explicitly.
This is required: PM2 6.0.8 can retain old process variables when an ecosystem
reload supplies only a partial `env`, even with `--update-env`. Settings removed
from the file are cleared for the application keys listed in `.env.example`.
Deployment commands use the same parser and the file overrides inherited
shell values. A missing image model, the wrong database/schema, or malformed
SVG options stops deployment before migrations or reload. The worker also
validates SVG settings before claiming any image-generation work.

After reload, `scripts/verify-production.cjs` checks the actual Linux process
environment and working directory of both PM2 processes, confirms the database
used by a live SQL query through `/api/health`, and checks process stability.
It reports variable names on mismatch without exposing credentials. PM2 state
is saved only after verification succeeds. To repeat the read-only check:

```bash
node scripts/verify-production.cjs /opt/kdp-image-variant-studio/.env.production
```

The health endpoint returns HTTP 503 for an unexpected production database or
invalid SVG configuration. HTTP 200 alone does not prove that the tracer can
convert images: validate the raster-to-SVG adapter separately with a synthetic
PNG before resuming a failed book. This does not require an OpenAI image call.
Do not retry a failed book as part of configuration verification.

### Verified release: 2026-09-16

Commit `50cdb4d4034262ba9f87c03d5c3bf09b5a05d1dd` is active in the target
LXC. Local checks passed before transfer: 102 tests, typecheck, lint and the
production build. The release also passed remote environment validation,
Prisma generation/migration checks, the production build and
`verify-production.cjs` for both PM2 processes. The public health check returned
HTTP 200 with the dedicated database, storage, SVG configuration, worker and
`openai-oauth-bridge` provider healthy. The Brands and Book Cover screens were
also checked through `https://kdp-studio.home`.

The existing 1×1 red cover candidate from the earlier local `AI_PROVIDER=mock`
run was intentionally preserved and was not regenerated during this release.
It is historical test data, not evidence of a production bridge image result;
trigger an explicit cover generation when a real image is required.

Before changing an existing process's database, check both databases for
newer records and retain backups. A database switch does not copy books or
their history. Recovery of books left in the previous database and any new
generation must be handled explicitly and separately.

## Caddy

### API migration release

The bounded API change requires migrations
`20260916010000_bounded_api_operations` and `20260916011000_cursor_indexes`,
followed by Prisma generation and a coordinated web/worker reload through the
normal release script. These additive migrations preserve existing history.
They can be applied before the new processes start; schema migration alone is
not a deployment. New queued exports and cover styles need the updated worker.
The migrated UI uses section endpoints and the former full-book GET returns
410. See [API contracts](api-contracts.md) and the local acceptance path before
releasing. The verified release above describes the earlier production code.

### Cover snapshot and series-layout release

Apply `20260920150000_cover_design_snapshots`, regenerate Prisma, and include
`assets/fonts/` with its license in the release. Reload web and worker together
through the existing PM2 release flow. The migration only adds nullable JSON,
artifact-path fields and a variant number; existing covers and selections remain.
New cover requests use `queued_v2` and `running_v2`; older workers intentionally
leave them untouched. A schema-only update does not activate the new UI or queue.
No provider settings or credentials should be exposed to the browser.

Before releasing, verify a multi-image edit request through the configured private
bridge: selected references must precede the subject drawing and the requested
model, cover quality and portrait size must be accepted. Returned image dimensions
are recorded independently. Missing model/quality metadata must not be presented
as proof that the upstream provider honored those settings. Full-wrap KDP PDF,
bleed/spine calculation and Canva import remain outside this release.

Forward only the private hostname to the web process:

```caddyfile
kdp-studio.home {
    encode gzip
    request_body {
        max_size 51MiB
    }
    reverse_proxy 127.0.0.1:3010
}
```

The worker has no public port. The bridge/local service remains private to the
PVE network.

The 51 MiB request limit includes multipart framing; the application enforces
a 50 MiB limit per reference file and checks the streamed body before parsing.
Validate/reload the proxy separately when deploying its configuration.
