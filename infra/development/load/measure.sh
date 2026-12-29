#!/bin/sh
# `pnpm dev:load` (DEV-71): one disposable PostgreSQL, the statements that the integration tests of the
# server packages send to it, and their plans on a database at the design load. Needs Docker.
set -eu
root=$(cd "$(dirname "$0")/../../.." && pwd)
server=storyhand-load-$(printf '%s' "$root" | sha1sum | cut -c1-8)
created=
work=$(mktemp -d)
remove() {
  trap '' INT HUP TERM
  # `setsid`: the terminal's signals do not reach the removal.
  [ -z "$created" ] || setsid -w docker rm -fv "$server" >/dev/null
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
setsid -w docker create --name "$server" --memory 4g --cpus 4 -p 127.0.0.1::5432 \
  -e POSTGRES_PASSWORD=local-test-only postgres:18.7-trixie \
  -c cluster_name="$server" -c fsync=off -c max_connections=300 -c max_wal_size=2GB \
  -c logging_collector=on -c log_destination=jsonlog -c log_directory=/tmp/pglog \
  -c log_filename=statements -c log_rotation_age=0 -c log_rotation_size=0 -c log_statement=all >/dev/null
created=yes
docker start "$server" >/dev/null
tries=0
# Over TCP: during its first start the server listens on its socket only.
until docker exec "$server" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do
  tries=$((tries + 1))
  [ "$tries" -lt 300 ] || { echo 'dev: the database did not start' >&2; exit 1; }
  sleep 0.2
done

port=$(docker port "$server" 5432 | head -1 | sed 's/.*://')
export DB_TEST_ADMIN_URL="postgres://postgres:local-test-only@127.0.0.1:$port/postgres"
export DB_TEST_MIGRATIONS="$root/tools/db-migrations/migrations"
export LOAD_SERVER="$server"
temporal=${XDG_CACHE_HOME:-$HOME/.cache}/storyhand-test/temporal-1.10.1
if [ -x "$temporal" ]; then export TEMPORAL_CLI="$temporal"; fi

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
