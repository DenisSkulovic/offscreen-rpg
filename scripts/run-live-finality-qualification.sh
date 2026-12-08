#!/usr/bin/env bash
# LIVE-FINALITY-01 native qualification: disposable PostgreSQL 18, no owner DATABASE_URL.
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

pnpm exec turbo run build --filter=@offscreen/models --filter=@offscreen/db --filter=@offscreen/usage --filter=@offscreen/story-play

echo "=== Models OpenRouter finality ==="
pnpm --filter @offscreen/models exec node --test test/integration/openrouter-generation.test.ts test/integration/live-receipt.test.ts

echo "=== Story Play live-finality qualification ==="
pnpm --filter @offscreen/story-play exec sh -c \
  'rm -rf build && tsc -p tsconfig.test.json && node --test --test-concurrency=1 \
    build/test/integration/live-finality-qualification.integration.js \
    build/test/integration/live-finality-reconcile.integration.js'

echo "=== Usage reconcile-held-generation qualification ==="
pnpm --filter @offscreen/usage exec sh -c \
  'rm -rf build && tsc -p tsconfig.test.json && node --test --test-concurrency=1 \
    build/test/integration/reconcile-held-generation.integration.js'

echo "LIVE-FINALITY-01 qualification PASS"