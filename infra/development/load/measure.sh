#!/bin/sh
# `pnpm dev:load` (DEV-71): one disposable PostgreSQL, the statements that the integration tests of the
# server packages send to it, and their plans on a database at the design load. Needs Docker.
set -eu
# shellcheck source=infra/development/load/own-server.sh
. "$(dirname "$0")/own-server.sh"
# The durable tests need the Temporal CLI that the test services download.
temporal=$(ls "${XDG_CACHE_HOME:-$HOME/.cache}"/storyhand-test/temporal-*[0-9] 2>/dev/null | sort -V | tail -1)
[ -n "$temporal" ] || { echo 'dev: run "scripts/test-services.sh start" and then "stop" once: the Temporal CLI is missing' >&2; exit 1; }
export TEMPORAL_CLI="$temporal"
# The tests get no service of the caller's.
unset CACHE_TEST_ADMIN_URL CACHE_TEST_REDIS_URL OBJECT_STORAGE_TEST_ENDPOINT \
  AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE AWS_REGION
started=$(date +%s)
echo 'dev: this takes several minutes and about 10 GB of disk, all removed at the end' >&2
pnpm exec turbo run build --filter=@offscreen/db... >&2
start_server "storyhand-load-$checkout" 4g -c fsync=off -c max_connections=300 -c max_wal_size=2GB \
  -c logging_collector=on -c log_destination=jsonlog -c log_directory=/tmp/pglog \
  -c log_filename=statements -c log_rotation_age=0 -c log_rotation_size=0 -c log_statement=all

echo 'dev: recording the statements of the integration tests' >&2
# A test that fails here (some need storage or Redis) loses statements, not the measurement.
pnpm exec turbo run test:integration --filter='...@offscreen/db' --filter='!./apps/*' --filter='!./packages/web/*' \
  --filter='!@offscreen/infra-development' \
  --concurrency=1 --continue --output-logs=errors-only >"$work/tests.log" 2>&1 ||
  { echo 'dev: some tests failed, so some statements may be missing:' >&2; grep -E 'Tasks:|Failed:' "$work/tests.log" >&2; }
docker exec "$server" psql -q -U postgres -c "ALTER SYSTEM SET log_statement = 'none'" -c 'SELECT pg_reload_conf()' >/dev/null
docker exec "$server" cat /tmp/pglog/statements.json >"$work/statements.jsonl"
docker exec "$server" rm /tmp/pglog/statements.json

node infra/development/load/measure.ts "$work/statements.jsonl"
echo "dev: took $((($(date +%s) - started) / 60)) min $((($(date +%s) - started) % 60)) s"
