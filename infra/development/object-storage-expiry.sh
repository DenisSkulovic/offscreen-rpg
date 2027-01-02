# Runs in the container of a checkout's object store (DEV-89): what durable execution stores under
# temporal/ lives so many days, and everything else for good. The one argument is the bucket; where it
# is not there, nothing is done. The login is the store's own and stays out of every argument.
set -eu
bucket=$1
days=5

listing=$(echo s3.bucket.list | weed shell)
printf '%s\n' "$listing" | awk '{ print $1 }' | grep -qxF "$bucket" || exit 0

login() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p" /etc/offscreen/s3.json; }
status=$(
  printf 'user = "%s:%s"\naws-sigv4 = "aws:amz:us-east-1:s3"\n' "$(login accessKey)" "$(login secretKey)" |
    curl --config - --silent --show-error --output /dev/null --write-out '%{http_code}' \
      --retry 10 --retry-connrefused --retry-delay 1 --max-time 30 \
      --request PUT --header 'Content-Type: application/xml' --data-binary \
      "<LifecycleConfiguration><Rule><ID>temporal-payloads</ID><Filter><Prefix>temporal/</Prefix></Filter><Status>Enabled</Status><Expiration><Days>$days</Days></Expiration></Rule></LifecycleConfiguration>" \
      "http://127.0.0.1:8333/$bucket?lifecycle="
)
[ "$status" = 200 ] || { echo "the expiry rule was answered with $status" >&2; exit 1; }

# The store keeps such a rule but removes nothing by it, unless each new object gets its lifetime
# when it is written.
answer=$(echo "s3.bucket.lifecycle.fastpath -name $bucket -enable" | weed shell)
case $answer in
  *enabled*) ;;
  *)
    echo "the expiry rule was not taken up: $answer" >&2
    exit 1
    ;;
esac
