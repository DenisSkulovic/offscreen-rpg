#!/usr/bin/env bash
# Runs traced-tree.integration.ts in one disposable container with no network: its own
# PostgreSQL server and Temporal server, this checkout mounted read-only, a clean
# environment. Needs TEMPORAL_CLI (absolute path) and the postgres image already present.
set -euo pipefail

# The Linux client: under WSL the `docker` first on PATH can be the Windows one.
docker=/usr/bin/docker
image=postgres:18.7-trixie

package=$(cd "$(dirname "$0")/../../.." && pwd)
root=$(cd "$package/../../.." && pwd)
temporal=${TEMPORAL_CLI:?TEMPORAL_CLI is required (absolute path to the temporal binary)}
node=$(readlink -f "$(command -v node)")
node_home=$(dirname "$(dirname "$node")")

private=$(find "$root" -name node_modules -prune -o \
  -name '.env*' ! -name '.env.example' -print -quit)
if [[ -n $private ]]; then
  echo "refusing: $private exists. Run from a clean Change worktree." >&2
  exit 1
fi

# The Worker package depends on Story Play and on everything the cases load.
(cd "$root" && pnpm exec turbo run build --filter=@offscreen/worker...)
(cd "$package" && rm -rf build && pnpm exec tsc -p tsconfig.test.json)

# Only the container this run names is ever removed.
container="obs-03-traced-tree-$$-$RANDOM"
trap '"$docker" rm --force "$container" >/dev/null 2>&1 || true' EXIT

inside='
set -e
bin=/usr/lib/postgresql/18/bin
echo fixture-only | "$bin/initdb" -D /tmp/data -A scram-sha-256 --pwfile=/dev/stdin >/dev/null
"$bin/pg_ctl" -D /tmp/data -o "-h 127.0.0.1 -k /tmp" -l /tmp/postgres.log -w start >/dev/null
exec env -i HOME=/tmp \
  DB_TEST_ADMIN_URL=postgres://postgres:fixture-only@127.0.0.1:5432/postgres \
  TEMPORAL_CLI=/opt/temporal \
  /opt/node/bin/node --test build/test/integration/durable/traced-tree.integration.js
'

timeout --kill-after=10s 300s "$docker" run --rm --name "$container" \
  --pull=never --network none --user postgres \
  --volume "$root:$root:ro" \
  --volume "$node_home:/opt/node:ro" \
  --volume "$temporal:/opt/temporal:ro" \
  --workdir "$package" \
  "$image" bash -c "$inside"
