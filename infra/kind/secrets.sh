#!/usr/bin/env bash
# Creates the Secrets the release definition expects in the Kind environment (KUB-28), once:
# an existing Secret is never replaced, so passwords survive reruns. Run after the `base`
# release has created the namespaces:
#   helmfile --file infra/kubernetes/helmfile.yaml.gotmpl --environment kind apply --selector name=base
#   GITHUB_CLIENT_ID=... GITHUB_CLIENT_SECRET=... infra/kind/secrets.sh
# A hosted environment creates the same Secrets, with the same keys, from its own secret store.
set -euo pipefail

cluster=$(sed -n 's/^name: //p' "$(dirname "$0")/cluster.yaml")
context="kind-${cluster}"
: "${GITHUB_CLIENT_ID:?set GITHUB_CLIENT_ID (the GitHub OAuth app of this environment)}"
: "${GITHUB_CLIENT_SECRET:?set GITHUB_CLIENT_SECRET}"

random() { openssl rand -hex 32; }

# create <namespace> <name> <type> key=value...
create() {
  local namespace=$1 name=$2 type=$3
  shift 3
  if kubectl --context "$context" --namespace "$namespace" get secret "$name" >/dev/null 2>&1; then
    echo "secret/$name exists in $namespace; unchanged"
    return
  fi
  local args=()
  for pair in "$@"; do args+=("--from-literal=$pair"); done
  kubectl --context "$context" --namespace "$namespace" create secret generic "$name" \
    --type "$type" "${args[@]}"
}

# Database roles: the operator reads username and password; the applications read uri, and Temporal the
# password (PG-4).
for login in game_migrate:storyhand game_runtime:storyhand temporal:temporal; do
  role=${login%:*} namespace=${login#*:}
  database=$namespace # each has its database named after it
  name="postgres-${role//_/-}"
  if kubectl --context "$context" --namespace postgres get secret "$name" >/dev/null 2>&1; then
    password=$(kubectl --context "$context" --namespace postgres get secret "$name" \
      -o jsonpath='{.data.password}' | base64 -d)
  else
    password=$(random)
  fi
  create postgres "$name" kubernetes.io/basic-auth "username=$role" "password=$password"
  # The connection Secret of the release definition (PG-6), encrypted (PG-15).
  create "$namespace" "$name" Opaque host=postgres-rw.postgres.svc port=5432 "dbname=$database" \
    "user=$role" "password=$password" \
    "uri=postgresql://${role}:${password}@postgres-rw.postgres.svc:5432/${database}?sslmode=no-verify"
done

# The users of Redis (RDS-2), and for each program its address (WL-35). A read that fails stops here:
# with a wrong password nothing would fail later, and each copy of the API would count by itself.
users=$(kubectl --context "$context" --namespace redis get secret redis-users --ignore-not-found -o name)
redis() {
  if [ -z "$users" ]; then random; return; fi
  kubectl --context "$context" --namespace redis get secret redis-users -o jsonpath="{.data.$1}" | base64 -d
}
api=$(redis api)
worker=$(redis worker)
probe=$(redis probe)
: "${api:?redis-users has no api}" "${worker:?redis-users has no worker}" "${probe:?redis-users has no probe}"
create redis redis-users Opaque "api=$api" "worker=$worker" "probe=$probe"
create storyhand redis-api Opaque "uri=redis://api:${api}@redis.redis.svc:6379"
create storyhand redis-worker Opaque "uri=redis://worker:${worker}@redis.redis.svc:6379"

# The message broker's users (MQ-3): the file that it loads, the password of its release test, and for
# each program its address. As for Redis, passwords that exist are read. Everything goes to kubectl on
# standard input (KND-12).
broker_users=$(kubectl --context "$context" --namespace rabbitmq get secret rabbitmq-definitions-users --ignore-not-found -o name)
broker() {
  if [ -z "$broker_users" ]; then random; return; fi
  kubectl --context "$context" --namespace rabbitmq get secret rabbitmq-definitions-users -o jsonpath="{.data.$1}" | base64 -d
}
# create_read <namespace> <name>, with a key=value line for each key on standard input.
create_read() {
  if kubectl --context "$context" --namespace "$1" get secret "$2" >/dev/null 2>&1; then
    echo "secret/$2 exists in $1; unchanged"
    cat >/dev/null
    return
  fi
  kubectl --context "$context" --namespace "$1" create secret generic "$2" --from-env-file=/dev/stdin
}
api=$(broker api)
worker=$(broker billing-worker)
smoke=$(broker smoke)
: "${api:?rabbitmq-definitions-users has no api}" "${worker:?rabbitmq-definitions-users has no billing-worker}" \
  "${smoke:?rabbitmq-definitions-users has no smoke}"
create_read rabbitmq rabbitmq-definitions-users <<END
users.json={"users":[{"name":"api","password":"$api","tags":[]},{"name":"billing-worker","password":"$worker","tags":[]},{"name":"smoke","password":"$smoke","tags":["management"]}]}
api=$api
billing-worker=$worker
smoke=$smoke
END
for program in api billing-worker; do
  password=$api
  [ "$program" = api ] || password=$worker
  create_read storyhand "rabbitmq-$program" <<END
uri=amqp://${program}:${password}@rabbitmq.rabbitmq.svc:5672/billing
END
done

create storyhand storyhand-authn Opaque \
  "BETTER_AUTH_SECRET=$(random)" \
  "GITHUB_CLIENT_ID=$GITHUB_CLIENT_ID" \
  "GITHUB_CLIENT_SECRET=$GITHUB_CLIENT_SECRET"

# The Worker's settings (WL-26), of which the API's story routes read the keys and the writer route
# (WL-28). A release refuses scripted writing, and nothing here may cost money: the live route names the
# model stand-in of the cluster (WL-46, KND-18), and its key is none. It is read from standard input
# (KND-12).
if kubectl --context "$context" --namespace storyhand get secret storyhand-worker >/dev/null 2>&1; then
  echo "secret/storyhand-worker exists in storyhand; unchanged"
else
  payload_key=$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')
  kubectl --context "$context" --namespace storyhand create secret generic storyhand-worker \
    --from-env-file=/dev/stdin <<END
PAYLOAD_CODEC_KEYS={"current":{"id":"kind","key":"$payload_key"},"previous":[]}
WRITER_ROUTES={"live":{"supplier":"openrouter","providerId":"e2e-provider","modelId":"e2e/scripted","endpoint":"http://model-stand-in.storyhand.svc:8080/api/v1/chat/completions","unitPrices":{"inputMicrousdPerMillionTokens":"150000","outputMicrousdPerMillionTokens":"600000"},"maxOutputTokensPerStep":8192,"capMicrousd":{"setup":"100000","opening":"100000","continuation":"100000"}}}
MODELS_API_KEY=no-supplier-on-kind
END
fi

# The logins of the Worker and the API to the object store beside the cluster (OS-4), as objects.sh
# made them. Each is read from its file, so no value is an argument.
settings="${OBJECTS_SETTINGS:-$(cd "$(dirname "$0")/../.." && pwd)/.env.objects.release}"
for program in worker api; do
  binding="$settings.$program" name="object-storage-$program"
  login=$(kubectl --context "$context" --namespace storyhand get secret "$name" \
    --ignore-not-found -o jsonpath='{.data.accessKeyId}' | base64 -d)
  if [ -n "$login" ]; then
    if [ -f "$binding" ] && [ "$login" != "$(sed -n 's/^accessKeyId=//p' "$binding")" ]; then
      echo "secret/$name holds a login that the store no longer has: delete it and run this again" >&2
      exit 1
    fi
    echo "secret/$name exists in storyhand; unchanged"
  elif [ -f "$binding" ]; then
    kubectl --context "$context" --namespace storyhand create secret generic "$name" \
      --from-env-file=/dev/stdin <"$binding"
  else
    echo 'run infra/kind/objects.sh start first' >&2
    exit 1
  fi
done
