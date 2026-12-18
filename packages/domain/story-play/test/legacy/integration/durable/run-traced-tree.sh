#!/usr/bin/env bash
# Runs traced-tree.integration.ts in one disposable container with no network: its own
# PostgreSQL server and Temporal server, this checkout mounted read-only, a clean
# environment. Needs DOCKER_CONTEXT (a local engine), TEMPORAL_CLI (absolute path) and the
# postgres image already present. Run it from a clean, dedicated, committed Change worktree.
set -euo pipefail

# The Linux client: under WSL the `docker` first on PATH can be the Windows one.
# TRACED_TREE_DOCKER replaces it only so the custody test can use a stub.
docker=${TRACED_TREE_DOCKER:-/usr/bin/docker}
image=postgres:18.7-trixie

package=$(cd "$(dirname "$0")/../../../.." && pwd)
root=$(cd "$package/../../.." && pwd)
temporal=${TEMPORAL_CLI:?TEMPORAL_CLI is required (absolute path to the temporal binary)}
context=${DOCKER_CONTEXT:?DOCKER_CONTEXT is required (a local Docker engine context)}
node=$(readlink -f "$(command -v node)")
node_home=$(dirname "$(dirname "$node")")

refuse() {
  echo "refusing: $*" >&2
  exit 1
}

# Every Docker call, launch and cleanup alike, goes to the one admitted engine.
docker_on_engine() { "$docker" --context "$context" "$@"; }

[[ -z ${DOCKER_HOST:-} ]] || refuse "DOCKER_HOST is set; the engine is chosen only by DOCKER_CONTEXT."

# Same local-engine rule as scripts/dev-actions.sh.
engine=$(timeout --kill-after=5s 15s "$docker" context inspect "$context" \
  --format '{{.Endpoints.docker.Host}}|{{.Endpoints.docker.SkipTLSVerify}}') \
  || refuse "Docker context '$context' is unreadable."
engine_host=${engine%|*}
engine_skip_tls=${engine##*|}
node "$root/infra/development/docker-identity.mjs" engine "$context" "$engine_host" "$engine_skip_tls" \
  >/dev/null 2>&1 || refuse "Docker context '$context' is not a verified local engine."

# Private scratch: holds the container ID file and the Git listing. Removed on exit.
scratch=$(mktemp -d)
cidfile=$scratch/container.id

# Removes only the container this run created: its full ID, read from the ID file Docker wrote.
# If creation failed there is no ID file and nothing is removed. Never removes by name.
cleanup() {
  local id
  if [[ -f $cidfile ]]; then
    id=$(<"$cidfile")
    if [[ $id =~ ^[0-9a-f]{64}$ ]]; then
      docker_on_engine rm --force "$id" >/dev/null 2>&1 || true
    fi
  fi
  rm -rf "$scratch"
}
trap cleanup EXIT

# Ignored paths that may be mounted: dependencies and build outputs this proof needs.
# node_modules: installed dependencies. dist: built workspace packages (turbo). build: this
# package's compiled tests. .turbo: turbo cache. *.tsbuildinfo: incremental compiler state.
# Everything else Git ignores (.env*, data/, saves/, .offscreen-dev-runtime/,
# .offscreen/verification/, .offscreen/qualification/, keys, logs) is refused.
allowed_ignored='^(.*/)?(node_modules|dist|build|\.turbo)/$|\.tsbuildinfo$'

require_clean_checkout() {
  local entry path private
  # Git's NUL-separated listing: nothing staged, modified or untracked, and every ignored
  # path is on the allow list above.
  git -C "$root" status --porcelain=v1 --ignored -z >"$scratch/status"
  while IFS= read -r -d '' entry; do
    if [[ $entry != '!! '* ]]; then
      refuse "the checkout is not clean and committed (${entry:0:2} ${entry:3}). Use a dedicated Change worktree."
    fi
    path=${entry#'!! '}
    [[ $path =~ $allowed_ignored ]] || refuse "ignored path '$path' could expose private runtime data."
  done <"$scratch/status"
  # Environment files, including links to them (.env.example is tracked and allowed).
  private=$(find "$root" -name node_modules -prune -o \
    -name '.env*' ! -name '.env.example' -print -quit)
  [[ -z $private ]] || refuse "$private exists. Run from a clean Change worktree."
}

require_clean_checkout

# The Worker package depends on Story Play and on everything the cases load.
(cd "$root" && pnpm exec turbo run build --filter=@offscreen/worker...)
(cd "$package" && rm -rf build && pnpm exec tsc -p tsconfig.test.json)

inside='
set -e
bin=/usr/lib/postgresql/18/bin
echo fixture-only | "$bin/initdb" -D /tmp/data -A scram-sha-256 --pwfile=/dev/stdin >/dev/null
"$bin/pg_ctl" -D /tmp/data -o "-h 127.0.0.1 -k /tmp" -l /tmp/postgres.log -w start >/dev/null
exec env -i HOME=/tmp \
  DB_TEST_ADMIN_URL=postgres://postgres:fixture-only@127.0.0.1:5432/postgres \
  TEMPORAL_CLI=/opt/temporal \
  /opt/node/bin/node --test build/test/legacy/integration/durable/traced-tree.integration.js
'

# The build may have produced new ignored files; check again right before mounting.
require_clean_checkout

timeout --kill-after=10s 300s "$docker" --context "$context" run --rm --cidfile "$cidfile" \
  --pull=never --network none --user postgres \
  --volume "$root:$root:ro" \
  --volume "$node_home:/opt/node:ro" \
  --volume "$temporal:/opt/temporal:ro" \
  --workdir "$package" \
  "$image" bash -c "$inside"
