# Runs in the container of an object store, a checkout's (DEV-89) or the one beside the Kind cluster
# (KND-13): what durable execution stores under temporal/ lives so many days, and everything else for
# good. Arguments: the bucket, where it is not there nothing is done; the days. STORE_WAIT is the
# seconds that the store has to answer each request. The login is the store's first identity, and stays
# out of every argument.
set -eu
bucket=$1
days=$2
wait=${STORE_WAIT:-40}

fail() {
  echo "$*" >&2
  exit 1
}

# in_shell <command> sets $answer to what `weed shell` says.
in_shell() { answer=$(echo "$1" | timeout "$wait" weed shell) || fail "no answer to $1"; }

in_shell s3.bucket.list
printf '%s\n' "$answer" | awk '{ print $1 }' | grep -qxF "$bucket" || exit 0

login() { grep -o "\"$1\":\"[^\"]*\"" /etc/offscreen/s3.json | head -n 1 | cut -d '"' -f 4; }
path="/$bucket?lifecycle="
status=$(
  printf 'user = "%s:%s"\naws-sigv4 = "aws:amz:us-east-1:s3"\n' "$(login accessKey)" "$(login secretKey)" |
    timeout "$wait" curl --config - --silent --show-error --output /dev/null --write-out '%{http_code}' \
      --retry 30 --retry-connrefused --retry-delay 1 \
      --request PUT --header 'Content-Type: application/xml' --data-binary \
      "<LifecycleConfiguration><Rule><ID>temporal-payloads</ID><Filter><Prefix>temporal/</Prefix></Filter><Status>Enabled</Status><Expiration><Days>$days</Days></Expiration></Rule></LifecycleConfiguration>" \
      "http://127.0.0.1:8333$path"
) || fail "no answer to PUT $path"
[ "$status" = 200 ] || fail "the expiry rule was not accepted: $status"

# The store keeps such a rule but removes nothing by it, unless each new object gets its lifetime
# when it is written. So this is set before anything is stored.
in_shell "s3.bucket.lifecycle.fastpath -name $bucket -enable"
case $answer in
  *enabled*) ;;
  *) fail "the store did not take up the expiry rule: $answer" ;;
esac
