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
database URL, bridge token and storage path in that file; do not commit it.
Use the existing PVE PostgreSQL endpoint with a role restricted to the
`kdp_image_studio` schema. The migrations create that schema and only the
application tables inside it. Do not copy the YYC `.env` wholesale: copy only
the database connection and bridge settings needed by this standalone app,
then replace the schema parameter with `kdp_image_studio`.

The local OpenAI OAuth bridge should listen on loopback, for example
`127.0.0.1:10531`. It is not proxied by Caddy. Production should use
`AI_PROVIDER=openai_oauth_bridge`; `AI_PROVIDER=mock` is only for local
verification.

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

The worker has no public port. The bridge remains loopback-only.
