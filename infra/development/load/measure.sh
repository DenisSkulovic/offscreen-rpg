#!/bin/sh
# `pnpm dev:load` (DEV-71): one disposable PostgreSQL, the statements that the integration tests of the
# server packages send to it, and their plans on a database at the design load. Needs Docker.
set -eu
# The tests and the script get a memory box of their own, where the computer can make one.
if [ -z "${LOAD_BOXED:-}" ] && systemd-run --user --scope --quiet true 2>/dev/null; then
  LOAD_BOXED=1 exec systemd-run --user --scope --quiet -p CPUQuota=400% -p MemoryMax=4G -p MemorySwapMax=0 sh "$0"
fi
# The durable tests need the Temporal CLI that the test services download.
temporal=$(ls "${XDG_CACHE_HOME:-$HOME/.cache}"/storyhand-test/temporal-*[0-9] 2>/dev/null | sort -V | tail -1)
[ -n "$temporal" ] || { echo 'dev: run "scripts/test-services.sh start" and then "stop" once: the Temporal CLI is missing' >&2; exit 1; }
export TEMPORAL_CLI="$temporal"
# The tests get no service of the caller's.
unset CACHE_TEST_ADMIN_URL CACHE_TEST_REDIS_URL OBJECT_STORAGE_TEST_ENDPOINT \
  AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE AWS_REGION
root=$(cd "$(dirname "$0")/../../.." && pwd)
server=storyhand-load-$(printf '%s' "$root" | sha1sum | cut -c1-8)
work=$(mktemp -d)
remove() {
  trap '' INT HUP TERM
  # `setsid`: the terminal's signals do not reach the removal.
  # Docker writes the id there, so a container is removed also when the signal came during `create`.
  [ ! -s "$work/container" ] || setsid -w docker rm -fv "$(cat "$work/container")" >/dev/null
  rm -rf "$work"
}
trap remove EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

cd "$root"
started=$(date +%s)
echo 'dev: this takes several minutes and about 10 GB of disk, all removed at the end' >&2
pnpm exec turbo run build --filter=@offscreen/db... >&2
# `create` fails where a container of this name exists, so only one of our own is ever removed.
setsid -w docker create --cidfile "$work/container" --name "$server" --memory 4g --cpus 4 -p 127.0.0.1::5432 \
  -e POSTGRES_PASSWORD=local-test-only postgres:18.7-trixie \
  -c cluster_name="$server" -c fsync=off -c max_connections=300 -c max_wal_size=2GB \
  -c logging_collector=on -c log_destination=jsonlog -c log_directory=/tmp/pglog \
  -c log_filename=statements -c log_rotation_age=0 -c log_rotation_size=0 -c log_statement=all >/dev/null
docker start "$server" >/dev/null
tries=0
# Over TCP: during its first start the server listens on its socket only.
until docker exec "$server" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do
  tries=$((tries + 1))
  [ "$tries" -lt 300 ] || { echo 'dev: the database did not start' >&2; exit 1; }
  sleep 0.2
done

port=$(docker port "$server" 5432 | head -1 | sed 's/.*://')
# Without one the address would mean port 5432, where another database may listen.
[ -n "$port" ] || { echo 'dev: Docker did not publish the port of the database' >&2; exit 1; }
export DB_TEST_ADMIN_URL="postgres://postgres:local-test-only@127.0.0.1:$port/postgres"
export DB_TEST_MIGRATIONS="$root/tools/db-migrations/migrations"
export LOAD_SERVER="$server"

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
