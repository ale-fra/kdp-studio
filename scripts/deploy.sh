#!/usr/bin/env bash
set -euo pipefail

APP_ROOT="/opt/kdp-image-variant-studio"
RELEASES_DIR="$APP_ROOT/releases"
CURRENT_LINK="$APP_ROOT/current"
COMMIT="${1:-$(git rev-parse HEAD)}"
ENV_FILE="$APP_ROOT/.env.production"

mkdir -p "$RELEASES_DIR"
RELEASE_DIR="$RELEASES_DIR/$COMMIT"

if [ ! -d "$RELEASE_DIR" ]; then
  mkdir -p "$RELEASE_DIR"
  git archive "$COMMIT" | tar -x -C "$RELEASE_DIR"
fi

cd "$RELEASE_DIR"
run_with_env() {
  env -u NODE_OPTIONS node "$RELEASE_DIR/scripts/production-env.cjs" "$ENV_FILE" "$@"
}

# Parse dotenv as data, validate before migrations, and override stale shell values.
run_with_env
run_with_env npm ci --include=dev
run_with_env npm run db:generate
run_with_env npm run db:deploy
run_with_env npm run build
ln -sfn "$RELEASE_DIR" "$CURRENT_LINK"
KDP_ENV_FILE="$ENV_FILE" run_with_env pm2 startOrReload "$CURRENT_LINK/ecosystem.config.cjs" --update-env
run_with_env node "$CURRENT_LINK/scripts/verify-production.cjs" "$ENV_FILE"
pm2 save
echo "Deployed $COMMIT"
