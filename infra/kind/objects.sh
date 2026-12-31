#!/usr/bin/env bash
# The object store beside the Kind cluster (KND-13), as S3 is beside a hosted one.
#   objects.sh start    start it (the cluster must have existed once: it uses Kind's Docker network)
#   objects.sh stop     stop it; its data stays
#   objects.sh check    show that it does what an attached store must (OS-6, OS-10)
# The first start makes the keys: the store's in .env.objects.release, the Worker's and the API's in
# .env.objects.release.worker and .api, which secrets.sh turns into their Secrets. The OBJECTS_*
# variables below give a test a store of its own.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
project=${OBJECTS_PROJECT:-storyhand-release-objects}
settings=${OBJECTS_SETTINGS:-$root/.env.objects.release}
binding="$settings.worker"
api_binding="$settings.api"
container="$project-objects-1"
bucket=storyhand-worker
region=us-east-1
# The period that the Kind environment declares to the Worker (OS-8).
days=$(sed -n 's/^ *payloadExpiry: *\([0-9]*\)d *$/\1/p' "$root/infra/kubernetes/environments/kind.yaml")

# value <file> <key>
value() { sed -n "s/^$2=//p" "$1"; }

compose() {
  docker compose --project-name "$project" --project-directory "$root" --env-file "$settings" \
    -f "$root/compose.objects.yaml" -f "$root/compose.objects.release.yaml" "$@"
}

# Makes the keys, unless all four files that hold them are there. A running container keeps the file
# that it was started with, so new keys need a new container.
fresh=()
make_keys() {
  local identities=".offscreen-dev-runtime/$project/s3.json"
  [ -e "$settings" ] && [ -e "$binding" ] && [ -e "$api_binding" ] && [ -e "$root/$identities" ] && return
  fresh=(--force-recreate)
  local operator operator_secret worker worker_secret api api_secret
  operator=$(openssl rand -hex 16) operator_secret=$(openssl rand -hex 32)
  worker=$(openssl rand -hex 16) worker_secret=$(openssl rand -hex 32)
  api=$(openssl rand -hex 16) api_secret=$(openssl rand -hex 32)
  local own="\"actions\":[\"Read:$bucket\",\"Write:$bucket\",\"List:$bucket\"]"
  (
    umask 077
    mkdir -p "$root/$(dirname "$identities")"
    rm -f "$root/$identities"
    printf '{"identities":[%s,%s,%s]}\n' \
      "{\"name\":\"operator\",\"credentials\":[{\"accessKey\":\"$operator\",\"secretKey\":\"$operator_secret\"}],\"actions\":[\"Admin\",\"Read\",\"Write\",\"List\"]}" \
      "{\"name\":\"worker\",\"credentials\":[{\"accessKey\":\"$worker\",\"secretKey\":\"$worker_secret\"}],$own}" \
      "{\"name\":\"api\",\"credentials\":[{\"accessKey\":\"$api\",\"secretKey\":\"$api_secret\"}],$own}" \
      >"$root/$identities"
    # The store reads it as a user of its own; the folder around it stays the operator's.
    chmod 444 "$root/$identities"
    store=("bucket=$bucket" "region=$region" endpoint=http://storyhand-objects:8333 forcePathStyle=true)
    printf '%s\n' "${store[@]}" "accessKeyId=$worker" "secretAccessKey=$worker_secret" >"$binding"
    printf '%s\n' "${store[@]}" "accessKeyId=$api" "secretAccessKey=$api_secret" >"$api_binding"
    # Written last: its presence says that the keys are complete.
    printf '%s\n' "OBJECT_STORAGE_PORT=${OBJECTS_PORT:-8335}" \
      "OBJECTS_NETWORK=${OBJECTS_NETWORK:-kind}" "OBJECTS_IDENTITIES=./$identities" \
      "OBJECTS_OPERATOR_KEY=$operator" "OBJECTS_OPERATOR_SECRET=$operator_secret" >"$settings"
  )
}

# Runs a command in the store's container and gives up on it after a while (KND-19). The first write
# after a start takes 15 seconds.
in_store() { timeout "${OBJECTS_WAIT:-40}" docker exec -i "$container" "$@"; }

# s3 <operator|worker|api|nobody> <method> <path> [curl arguments] sets $status and $body. The request is
# made inside the store's container; the login goes in on standard input, not as an argument (KND-12).
s3() {
  local who=$1 method=$2 path=$3 login= answer
  shift 3
  case $who in
    operator) login="$(value "$settings" OBJECTS_OPERATOR_KEY):$(value "$settings" OBJECTS_OPERATOR_SECRET)" ;;
    worker) login="$(value "$binding" accessKeyId):$(value "$binding" secretAccessKey)" ;;
    api) login="$(value "$api_binding" accessKeyId):$(value "$api_binding" secretAccessKey)" ;;
  esac
  answer=$(
    { [ -z "$login" ] || printf 'user = "%s"\naws-sigv4 = "aws:amz:%s:s3"\n' "$login" "$region"; } |
      in_store curl --config - --silent --show-error --request "$method" \
        --write-out '\n%{http_code}' "$@" "http://127.0.0.1:8333$path"
  ) || fail "no answer to $method $path"
  status=${answer##*$'\n'}
  body=${answer%$'\n'*}
}

# What the store does with a new object under a key: the seconds it lives, 0 for good.
lifetime() {
  echo "fs.meta.cat /buckets/$bucket/$1" | in_store weed shell |
    sed -n 's/.*"ttlSec": *\([0-9]*\).*/\1/p' || fail "no answer to fs.meta.cat for $1"
}

prepare() {
  s3 operator PUT "/$bucket"
  [[ $status == 200 || $status == 409 ]] || fail "the bucket was not made: $status"
  # The API's login stores, reads and lists as the Worker's does, but deletes nothing (OS-3). The
  # store's actions cannot say that: Write includes deleting.
  s3 operator PUT "/$bucket?policy=" --data-binary \
    "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Deny\",\"Principal\":{\"AWS\":[\"arn:aws:iam::000000000000:user/api\"]},\"Action\":[\"s3:DeleteObject\"],\"Resource\":[\"arn:aws:s3:::$bucket/*\"]}]}"
  [[ $status == 204 ]] || fail "the rule for the API's login was not accepted: $status"
  # One rule, for Temporal's texts only: the images stay until they are deleted (OS-8, OS-9).
  s3 operator PUT "/$bucket?lifecycle=" --header 'Content-Type: application/xml' --data-binary \
    "<LifecycleConfiguration><Rule><ID>temporal-payloads</ID><Filter><Prefix>temporal/</Prefix></Filter><Status>Enabled</Status><Expiration><Days>$days</Days></Expiration></Rule></LifecycleConfiguration>"
  [[ $status == 200 ]] || fail "the expiry rule was not accepted: $status"
  # SeaweedFS keeps such a rule but removes nothing by it, unless each new object gets its lifetime
  # when it is written. So this is set before anything is stored.
  local answer
  answer=$(echo "s3.bucket.lifecycle.fastpath -name $bucket -enable" | in_store weed shell) ||
    fail 'no answer to s3.bucket.lifecycle.fastpath'
  [[ $answer == *enabled* ]] || fail "the store did not take up the expiry rule: $answer"
}

fail() {
  echo "check failed: $*" >&2
  exit 1
}

check() {
  local id key image rules seconds
  id=$(openssl rand -hex 8)
  key="temporal/objects-check/$id" image="image-jobs/objects-check-$id"
  local free=(--header 'If-None-Match: *' --header 'Content-Type: text/plain')

  s3 worker PUT "/$bucket/$key" "${free[@]}" --data-binary first
  [[ $status == 200 ]] || fail "it did not store an object: $status"
  s3 worker GET "/$bucket/$key"
  [[ $status == 200 && $body == first ]] || fail "it did not read the object back: $status"
  s3 worker GET "/$bucket?list-type=2&prefix=temporal%2Fobjects-check%2F"
  [[ $body == *"<Key>$key</Key>"* ]] || fail "it did not list the object: $status"
  s3 worker PUT "/$bucket/$key" "${free[@]}" --data-binary second
  [[ $status == 412 ]] || fail "it did not refuse a taken name: $status"

  s3 worker GET "/$bucket?lifecycle="
  rules=${body//<Rule>/$'\n'}
  [[ $status == 200 && $(grep -c '</Rule>' <<<"$rules") == 1 &&
    $rules == *'<Prefix>temporal/</Prefix>'* && $rules == *"<Days>$days</Days>"* &&
    $rules == *'<Status>Enabled</Status>'* ]] ||
    fail "no rule, alone, expires temporal/ after $days days"
  s3 worker PUT "/$bucket/$image" "${free[@]}" --data-binary picture
  seconds=$(lifetime "$key") || exit 1
  [[ $seconds == $((days * 86400)) ]] || fail "a text does not expire after $days days"
  seconds=$(lifetime "$image") || exit 1
  [[ $seconds == 0 ]] || fail 'an image would expire'

  local ofApi="temporal/objects-check/$id-api"
  s3 api PUT "/$bucket/$ofApi" "${free[@]}" --data-binary first
  [[ $status == 200 ]] || fail "the API's login did not store an object: $status"
  s3 api GET "/$bucket/$key"
  [[ $status == 200 && $body == first ]] || fail "the API's login did not read the Worker's object: $status"
  s3 api DELETE "/$bucket/$key"
  [[ $status == 403 ]] || fail "the API's login may delete: $status"
  s3 api POST "/$bucket?delete=" --data-binary "<Delete><Object><Key>$key</Key></Object></Delete>"
  [[ $body == *"<Code>AccessDenied</Code>"* ]] || fail "the API's login may delete many: $status"
  s3 worker DELETE "/$bucket/$ofApi"

  s3 worker DELETE "/$bucket/$key"
  [[ $status == 204 ]] || fail "it did not delete the object: $status"
  s3 worker GET "/$bucket/$key"
  [[ $status == 404 ]] || fail "a deleted object is still there: $status"
  s3 worker DELETE "/$bucket/$image"
  s3 operator GET "/$bucket?versioning="
  [[ $status == 200 && $body != *'<Status>'* ]] || fail 'it keeps earlier versions'

  s3 operator PUT "/$bucket-not-mine"
  s3 worker GET "/$bucket-not-mine?list-type=2"
  [[ $status == 403 ]] || fail "another's bucket may be read: $status"
  s3 worker PUT "/$bucket-not-mine/$key" --data-binary first
  [[ $status == 403 ]] || fail "another's bucket may be written: $status"
  s3 operator DELETE "/$bucket-not-mine"
  s3 nobody GET "/$bucket?list-type=2"
  [[ $status == 403 ]] || fail "a request without a login is not refused: $status"

  printf '%s\n' 'ok: stores, reads, lists and deletes an object' 'ok: refuses a taken name' \
    'ok: keeps no earlier version of a deleted object' \
    "ok: refuses another's bucket and a request without a login" \
    "ok: lets the API's login store and read, and delete nothing" \
    "ok: ends what is under temporal/ after $days days, and nothing under image-jobs/"
}

case "${1:-}" in
  start)
    [ -n "$days" ] || fail 'the Kind environment declares no payloadExpiry in days'
    make_keys
    compose up --detach --wait "${fresh[@]}"
    prepare
    ;;
  stop) compose stop ;;
  check) check ;;
  *)
    echo "usage: $0 start|stop|check" >&2
    exit 2
    ;;
esac
