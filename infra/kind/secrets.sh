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

create storyhand storyhand-authn Opaque \
  "BETTER_AUTH_SECRET=$(random)" \
  "GITHUB_CLIENT_ID=$GITHUB_CLIENT_ID" \
  "GITHUB_CLIENT_SECRET=$GITHUB_CLIENT_SECRET"

# The Worker's login to the object store beside the cluster (OS-4), as objects.sh made it. It is read
# from its file, so no value is an argument.
binding="${OBJECTS_SETTINGS:-$(cd "$(dirname "$0")/../.." && pwd)/.env.objects.release}.worker"
if kubectl --context "$context" --namespace storyhand get secret object-storage-worker >/dev/null 2>&1; then
  echo "secret/object-storage-worker exists in storyhand; unchanged"
elif [ -f "$binding" ]; then
  kubectl --context "$context" --namespace storyhand create secret generic object-storage-worker \
    --from-env-file=/dev/stdin <"$binding"
else
  echo 'run infra/kind/objects.sh start first' >&2
  exit 1
fi
