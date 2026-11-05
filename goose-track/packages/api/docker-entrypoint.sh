#!/bin/sh
# Dev-container entrypoint for the API (see docker-compose.yaml).
#
# The source tree is bind-mounted over /app while /app/node_modules lives in an
# anonymous volume. That volume is created from the image once and then
# *reused* across rebuilds, so after adding dependencies the container would
# otherwise boot with stale node_modules. Syncing here (no-op when already up
# to date) avoids that whole class of "works after docker compose down -v".
set -e
cd /app

if [ ! -f private-key.pem ] || [ ! -f public-key.pem ]; then
  echo "[api] JWT key pair not found - generating packages/api/*.pem"
  bun scripts/generateKeys.js
fi

echo "[api] syncing dependencies"
bun install --no-save

exec "$@"
