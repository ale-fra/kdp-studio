#!/usr/bin/env bash
set -euo pipefail

APP_ROOT="/opt/kdp-image-variant-studio"
RELEASES_DIR="$APP_ROOT/releases"
CURRENT_LINK="$APP_ROOT/current"
COMMIT="${1:-$(git rev-parse HEAD)}"
ENV_FILE="$APP_ROOT/.env.production"

if [ -f "$ENV_FILE" ]; then
  set -a
  . "$ENV_FILE"
  set +a
fi

mkdir -p "$RELEASES_DIR"
RELEASE_DIR="$RELEASES_DIR/$COMMIT"

if [ ! -d "$RELEASE_DIR" ]; then
  mkdir -p "$RELEASE_DIR"
  git archive "$COMMIT" | tar -x -C "$RELEASE_DIR"
fi

cd "$RELEASE_DIR"
npm ci --include=dev
npm run db:generate
npm run db:deploy
npm run build
ln -sfn "$RELEASE_DIR" "$CURRENT_LINK"
pm2 startOrReload "$CURRENT_LINK/ecosystem.config.cjs" --update-env
echo "Deployed $COMMIT"
