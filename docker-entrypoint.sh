#!/bin/sh
set -e

if [ "${AUTO_MIGRATE:-false}" = "true" ]; then
  echo "[entrypoint] Running database migrations..."
  node /app/dist-scripts/migrate.cjs
fi

if [ "${AUTO_SEED:-false}" = "true" ]; then
  echo "[entrypoint] Running idempotent database seed..."
  node /app/dist-scripts/seed.cjs
fi

echo "[entrypoint] Starting ERO Live Auction Marketplace server on ${HOSTNAME:-0.0.0.0}:${PORT:-3000}..."
exec node /app/server.js
