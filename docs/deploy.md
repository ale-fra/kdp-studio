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
do not commit it.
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
chat calls used by import normalization, prompt preparation and Generate more.
This setting is not sent to image generation; image requests use
`OPENAI_OAUTH_IMAGE_MODEL`, `OPENAI_OAUTH_IMAGE_QUALITY` and
`OPENAI_OAUTH_IMAGE_SIZE`.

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

The script archives the commit into an immutable release directory, runs
`npm ci`, generates Prisma, applies migrations, builds Next.js, switches the
`current` symlink and reloads both PM2 processes. A specific commit can be
deployed with `./scripts/deploy.sh <commit>`.

The release order is intentionally migration-before-reload. If a migration or
build fails, the current PM2 release is not switched.

## Caddy

Forward only the private hostname to the web process:

```caddyfile
kdp-studio.home {
    reverse_proxy 127.0.0.1:3010
}
```

The worker has no public port. The bridge/local service remains private to the
PVE network.
