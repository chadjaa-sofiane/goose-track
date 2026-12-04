#!/bin/sh
# Dev-container entrypoint for the client (see docker-compose.yaml).
# Keeps the anonymous /app/node_modules volume in sync with package.json;
# no-op when nothing changed.
set -e
cd /app

echo "[client] syncing dependencies"
bun install --no-save

exec "$@"
