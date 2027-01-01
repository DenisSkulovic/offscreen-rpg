#!/bin/sh
# Disposable services for the integration and end-to-end tests, one set for each checkout: PostgreSQL,
# Redis, RabbitMQ and S3-compatible storage on loopback, held in memory, and the pinned Temporal CLI.
# Needs Docker.
#
#   eval "$(scripts/test-services.sh start)"   # replaces an earlier set and prints its variables
#   scripts/test-services.sh stop
#
# A name after the command (`start e2e`) is a set of its own beside the unnamed one: the end-to-end
# tests start and stop theirs themselves.
set -eu
name=storyhand-test-$(cd "$(dirname "$0")/.." && pwd | sha1sum | cut -c1-8)${2:+-$2}
stop() { docker rm -fv "$name-postgres" "$name-redis" "$name-rabbitmq" "$name-objects" >/dev/null 2>&1 || true; }
port() { docker port "$1" "$2" | head -1 | sed 's/.*://'; }
# The port to name in a variable. Without this check a lost answer leaves it empty, and a client then
# takes the default port, where a developer's own service may listen.
named() {
  found=$(port "$1" "$2")
  [ -n "$found" ] || { echo "test-services: Docker does not tell the port of $1" >&2; exit 1; }
  echo "$found"
}
ready() {
  tries=0
  until "$@" >/dev/null 2>&1; do
    tries=$((tries + 1))
    [ "$tries" -lt 300 ] || { echo "test-services: not ready: $*" >&2; exit 1; }
    sleep 0.2
  done
}
# Docker Desktop now and then never forwards a published port to this machine, or forgets to publish it.
# A restart gets another port, and an empty service again.
published() {
  for attempt in 1 2 3; do
    if [ "$attempt" -gt 1 ]; then
      echo "test-services: the port of $1 does not answer; restarting it" >&2
      docker restart -t 0 "$1" >&2
    fi
    tries=0
    while [ "$tries" -lt 25 ]; do
      ! bash -c ": </dev/tcp/127.0.0.1/$(port "$1" "$2")" 2>/dev/null || return 0
      tries=$((tries + 1))
      sleep 0.2
    done
  done
  echo "test-services: Docker does not publish the port of $1" >&2
  exit 1
}
case ${1:-} in
stop) stop; exit 0 ;;
start) ;;
*) echo 'usage: scripts/test-services.sh start|stop [name]' >&2; exit 2 ;;
esac

stop
# The images of the development services (compose*.yaml). The suites create server-wide roles and
# refuse a server that already has them, so start a new set after an interrupted run.
docker run -d --name "$name-postgres" -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql \
  -e POSTGRES_PASSWORD=local-test-only postgres:18.7-trixie \
  -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=300 >&2
docker run -d --name "$name-redis" -p 127.0.0.1::6379 redis:8.2.11-bookworm@sha256:bb302517211721bf85ae3152b663c848a7cb36e79b02d69239ce20b5ddce95be \
  redis-server --save '' --appendonly no \
  --user e2e on '>local-test-only' '~*' '&*' '+@all' >&2
docker run -d --name "$name-objects" -p 127.0.0.1::8333 --tmpfs /data \
  chrislusf/seaweedfs@sha256:4b42c212543a0acd4c0e675215ecdcaf62a186ef98def76c7e12701871222d15 \
  mini -dir=/data -ip.bind=0.0.0.0 -bucket=e2e >&2

# The broker with the release's topology file. Its users all have the password local-test-only: the two
# of the topology (tagged, so that a test can act as them through the management interface) and
# `test`, which makes a virtual host for each test file. Its files are copied in, not mounted: a Docker
# client outside the Linux file system cannot mount them.
docker create --name "$name-rabbitmq" -p 127.0.0.1::5672 -p 127.0.0.1::15672 \
  --user rabbitmq --hostname rabbitmq \
  rabbitmq:4.4.2-management-alpine@sha256:83234e1db7e689cc6cdc0bc1f2d05ca73262f172d5755964d02231332a996794 >/dev/null
root=$(cd "$(dirname "$0")/.." && pwd)
users=infra/development/rabbitmq-test-users.json
settings=infra/development/rabbitmq.conf
topology=infra/kubernetes/platform/rabbitmq/chart/definitions/topology.json
# The pipe below hides a failure of tar, which would leave a broker without its topology.
for file in "$users" "$settings" "$topology"; do
  [ -r "$root/$file" ] || { echo "test-services: $file is missing" >&2; exit 1; }
done
definitions=etc/rabbitmq/definitions
tar -C "$root" --owner=0 --group=0 --mode=a+rX \
  --transform "s|^$users|$definitions/10-users.json|" \
  --transform "s|^$topology|$definitions/20-topology.json|" \
  --transform "s|^$settings|etc/rabbitmq/conf.d/20-definitions.conf|" \
  -c "$users" "$settings" "$topology" |
  docker cp - "$name-rabbitmq:/"
docker start "$name-rabbitmq" >&2

# The Temporal CLI of the development server's image, used only with the digest the suites pin too.
temporal=${XDG_CACHE_HOME:-$HOME/.cache}/storyhand-test/temporal-1.10.1
verified() {
  echo "960afddde142595ea4bf6c74f0213b4634a4ef2ef8778c2e930af2cce30d7c8a  $1" | sha256sum --check --status
}
if ! { [ -x "$temporal" ] && verified "$temporal"; }; then
  mkdir -p "$(dirname "$temporal")"
  holder=$(docker create temporalio/temporal:1.10.1@sha256:b228dadf9cdb6c7c02a1394b89dd76f827aac9760e458fce42f0899a10141225)
  docker cp -L "$holder:/usr/local/bin/temporal" "$temporal.new" >&2
  docker rm "$holder" >/dev/null
  verified "$temporal.new" || { echo 'test-services: the Temporal CLI is not the pinned one' >&2; exit 1; }
  chmod +x "$temporal.new"
  mv "$temporal.new" "$temporal"
fi

published "$name-postgres" 5432
published "$name-redis" 6379
published "$name-rabbitmq" 5672
published "$name-rabbitmq" 15672
published "$name-objects" 8333
# Over TCP: during its first start the server listens on its socket only.
ready docker exec "$name-postgres" pg_isready -h 127.0.0.1 -U postgres
ready docker exec "$name-redis" redis-cli ping
ready docker exec "$name-rabbitmq" rabbitmq-diagnostics -q check_port_connectivity
# A write: the storage answers seconds before it can keep a file.
ready docker exec "$name-objects" curl -fsS -X PUT -d ready http://127.0.0.1:8333/e2e/ready

postgres=$(named "$name-postgres" 5432)
redis=$(named "$name-redis" 6379)
objects=$(named "$name-objects" 8333)
amqp=$(named "$name-rabbitmq" 5672)
management=$(named "$name-rabbitmq" 15672)
cat <<END
export TEST_CONTAINERS=$name-postgres,$name-redis,$name-rabbitmq,$name-objects
export DB_TEST_ADMIN_URL=postgres://postgres:local-test-only@127.0.0.1:$postgres/postgres
export DB_TEST_MIGRATIONS=tools/db-migrations/migrations
export CACHE_TEST_ADMIN_URL=redis://127.0.0.1:$redis
export CACHE_TEST_REDIS_URL=redis://e2e:local-test-only@127.0.0.1:$redis
export RABBITMQ_TEST_URL=amqp://test:local-test-only@127.0.0.1:$amqp
export RABBITMQ_TEST_ADMIN_URL=http://test:local-test-only@127.0.0.1:$management
export OBJECT_STORAGE_TEST_ENDPOINT=http://127.0.0.1:$objects
export AWS_ACCESS_KEY_ID=local-test-only
export AWS_SECRET_ACCESS_KEY=local-test-only
export AWS_REGION=us-east-1
export E2E_S3_ENDPOINT=http://127.0.0.1:$objects
export E2E_S3_BUCKET=e2e
export E2E_S3_ACCESS_KEY_ID=local-test-only
export E2E_S3_SECRET_ACCESS_KEY=local-test-only
export TEMPORAL_CLI=$temporal
END
