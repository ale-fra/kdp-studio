# Production deployment on PVE

The recommended production setup is a dedicated LXC and the PostgreSQL service
already running on PVE. Docker is deliberately not the first deployment
method: PM2 keeps the web process, worker and local OAuth bridge integration
simple while the database remains outside the LXC.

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

From the checked-out repository on the server:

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

Before changing an existing process's database, check both databases for
newer records and retain backups. A database switch does not copy books or
their history. Recovery of books left in the previous database and any new
generation must be handled explicitly and separately.

## Caddy

Forward only the private hostname to the web process:

```caddyfile
kdp-studio.home {
    reverse_proxy 127.0.0.1:3010
}
```

The worker has no public port. The bridge/local service remains private to the
PVE network.
