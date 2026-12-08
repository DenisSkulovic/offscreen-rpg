#!/usr/bin/env bash
# LIVE-ACTIVATE-01 native qualification: own disposable PostgreSQL 18, no owner DATABASE_URL.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

START="$(node "$ROOT/infra/development/disposable-postgres-18.mjs" print-start)"
NAME="$(node -e "console.log(JSON.parse(process.argv[1]).name)" "$START")"
ADMIN_URL="$(node -e "console.log(JSON.parse(process.argv[1]).adminUrl)" "$START")"
cleanup() {
  node "$ROOT/infra/development/disposable-postgres-18.mjs" stop "$NAME" || true
}
trap cleanup EXIT

export USAGE_TEST_DISPOSABLE=1
export USAGE_TEST_PG_MAJOR=18
export USAGE_TEST_ADMIN_URL="$ADMIN_URL"
export DB_TEST_ADMIN_URL="$ADMIN_URL"
unset DATABASE_URL

pnpm exec turbo run build --filter=@offscreen/db --filter=@offscreen/usage --filter=@offscreen/story-play --filter=@offscreen/api

pnpm --filter @offscreen/usage exec sh -c 'rm -rf build && tsc -p tsconfig.test.json'

echo "=== Usage live-bootstrap integration ==="
pnpm --filter @offscreen/usage exec node --test --test-concurrency=1 \
  build/test/integration/live-bootstrap.integration.js

echo "=== Usage live-permission integration ==="
pnpm --filter @offscreen/usage exec node --test --test-concurrency=1 \
  build/test/integration/live-permission.integration.js

echo "=== Story Play live-activate qualification ==="
pnpm --filter @offscreen/story-play exec sh -c \
  'rm -rf build && tsc -p tsconfig.test.json && node --test --test-concurrency=1 build/test/integration/live-activate-qualification.integration.js'

echo "LIVE-ACTIVATE-01 qualification PASS"