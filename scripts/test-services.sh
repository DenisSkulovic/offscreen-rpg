#!/bin/sh
# Disposable services for the integration and end-to-end tests, one set for each checkout: PostgreSQL,
# Redis and S3-compatible storage on loopback, held in memory, and the pinned Temporal CLI. Needs Docker.
#
#   eval "$(scripts/test-services.sh start)"   # replaces an earlier set and prints its variables
#   scripts/test-services.sh stop
#
# A name after the command (`start e2e`) is a set of its own beside the unnamed one: the end-to-end
# tests start and stop theirs themselves.
set -eu
name=storyhand-test-$(cd "$(dirname "$0")/.." && pwd | sha1sum | cut -c1-8)${2:+-$2}
stop() { docker rm -fv "$name-postgres" "$name-redis" "$name-objects" >/dev/null 2>&1 || true; }
port() { docker port "$1" "$2" | head -1 | sed 's/.*://'; }
ready() {
  tries=0
  until "$@" >/dev/null 2>&1; do
    tries=$((tries + 1))
    [ "$tries" -lt 120 ] || { echo "test-services: not ready: $*" >&2; exit 1; }
    sleep 0.5
  done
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
  server -dir=/data -ip.bind=0.0.0.0 -master.volumeSizeLimitMB=64 -s3 >&2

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

# Over TCP: during its first start the server listens on its socket only.
ready docker exec "$name-postgres" pg_isready -h 127.0.0.1 -U postgres
ready docker exec "$name-redis" redis-cli ping
ready docker exec "$name-objects" sh -c 'echo s3.bucket.create -name e2e | weed shell && echo s3.bucket.list | weed shell | grep -q e2e'

redis=$(port "$name-redis" 6379)
objects=http://127.0.0.1:$(port "$name-objects" 8333)
cat <<END
export TEST_CONTAINERS=$name-postgres,$name-redis,$name-objects
export DB_TEST_ADMIN_URL=postgres://postgres:local-test-only@127.0.0.1:$(port "$name-postgres" 5432)/postgres
export CACHE_TEST_ADMIN_URL=redis://127.0.0.1:$redis
export CACHE_TEST_REDIS_URL=redis://e2e:local-test-only@127.0.0.1:$redis
export OBJECT_STORAGE_TEST_ENDPOINT=$objects
export AWS_ACCESS_KEY_ID=local-test-only
export AWS_SECRET_ACCESS_KEY=local-test-only
export AWS_REGION=us-east-1
export E2E_S3_ENDPOINT=$objects
export E2E_S3_BUCKET=e2e
export E2E_S3_ACCESS_KEY_ID=local-test-only
export E2E_S3_SECRET_ACCESS_KEY=local-test-only
export TEMPORAL_CLI=$temporal
END
