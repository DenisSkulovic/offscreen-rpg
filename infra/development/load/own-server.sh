#!/bin/sh
# Sourced by `measure.sh`, `money.sh` and `pages.sh`: the memory box, and a disposable PostgreSQL,
# for `pages.sh` also a Redis, of the command's own, removed when the command ends (DEV-71, DEV-76,
# DEV-97). Needs Docker.
# The command gets a memory box of its own, where the computer can make one.
if [ -z "${LOAD_BOXED:-}" ] && systemd-run --user --scope --quiet true 2>/dev/null; then
  LOAD_BOXED=1 exec systemd-run --user --scope --quiet -p CPUQuota=400% -p MemoryMax=4G -p MemorySwapMax=0 sh "$0" "$@"
fi
root=$(cd "$(dirname "$0")/../../.." && pwd)
checkout=$(printf '%s' "$root" | sha1sum | cut -c1-8)
work=$(mktemp -d)
remove() {
  trap '' INT HUP TERM
  # `setsid`: the terminal's signals do not reach the removal.
  # Docker writes the id there, so a container is removed also when the signal came during `create`.
  for made in "$work"/container*; do
    [ ! -s "$made" ] || setsid -w docker rm -fv "$(cat "$made")" >/dev/null || true
  done
  rm -rf "$work"
}
trap remove EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
cd "$root"

# start_server <name> <memory> [server setting]...: the server `$server`, and what names it to tests.
start_server() {
  server=$1
  memory=$2
  shift 2
  # `create` fails where a container of this name exists, so only one of our own is ever removed.
  setsid -w docker create --cidfile "$work/container" --name "$server" --memory "$memory" --cpus 4 \
    -p 127.0.0.1::5432 -e POSTGRES_PASSWORD=local-test-only postgres:18.7-trixie \
    -c cluster_name="$server" "$@" >/dev/null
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
}

# start_redis <name>: a Redis whose one login `load` has the name as its password, and what names it
# to the command.
start_redis() {
  setsid -w docker create --cidfile "$work/container-redis" --name "$1" --memory 256m --cpus 2 \
    -p 127.0.0.1::6379 redis:8.2.11-bookworm@sha256:bb302517211721bf85ae3152b663c848a7cb36e79b02d69239ce20b5ddce95be \
    redis-server --save '' --appendonly no \
    --user default off --user load on ">$1" '~*' '&*' '+@all' >/dev/null
  docker start "$1" >/dev/null
  tries=0
  until docker exec "$1" redis-cli --no-auth-warning --user load --pass "$1" ping 2>/dev/null | grep -qx PONG; do
    tries=$((tries + 1))
    [ "$tries" -lt 300 ] || { echo 'dev: Redis did not start' >&2; exit 1; }
    sleep 0.2
  done
  redis_port=$(docker port "$1" 6379 | head -1 | sed 's/.*://')
  [ -n "$redis_port" ] || { echo 'dev: Docker did not publish the port of Redis' >&2; exit 1; }
  export LOAD_REDIS_SERVER="$1"
  export LOAD_REDIS_URL="redis://load:$1@127.0.0.1:$redis_port"
}
