#!/usr/bin/env bash
# Disposable provider-free design specimen. Invoke only from the primary main checkout.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
[[ $(pwd -P) == "$root" && $(git branch --show-current) == main ]] || { echo 'STOP: invoke from primary repository root on main' >&2; exit 1; }
case "$(git remote get-url origin)" in
  https://github.com/DenisSkulovic/offscreen-rpg|https://github.com/DenisSkulovic/offscreen-rpg.git|git@github.com:DenisSkulovic/offscreen-rpg.git|ssh://git@github.com/DenisSkulovic/offscreen-rpg.git) ;;
  *) echo 'STOP: unexpected repository'; exit 1;;
esac
git merge-base --is-ancestor 7ca6fa023e30446de6ace03bb139139396117bd0 HEAD
base=work/open/domain-capabilities/foundation-integration/prototypes/native-private-payloads
models=packages/ai/models
obj=packages/foundation/object-storage
check() {
  [[ $(git rev-parse "HEAD:$1") == "$2" ]] && git diff --quiet HEAD -- "$1" || { printf 'STOP: changed reviewed source %s\n' "$1" >&2; exit 1; }
}
check "$models/package.json" 538d382e4f40df47349be136ecfcdcfae2854099
check "$models/test/integration/durable/fixture-server.ts" 945a79aa6c598255da860fe33fea3a46559b8aa6
check "$obj/package.json" 3a5646b905e30e2fd609a9f3a80b85ca82ea63c8
check "$obj/tsconfig.json" 808fab58ba34a8fb672d8977ac40e566f44a54f8
check "$obj/src/object-storage.ts" 31c349a68ab693b3e2a7f45d4c678852ed0a4038
check "$obj/src/local-object-storage.ts" 6ae4d2b3b126165ab5e7a917d0dd4bc37e46453b
check "$obj/src/testing.ts" 3c0d595af5e63f6a88d5b2f6b22abad8178367ff
check packages/foundation/config/typescript/base.json b74fa598fbf11c164c34316b36ccd877630cff0a
for file in run.sh probe.mjs flow.ts; do
  git ls-files --error-unmatch "$base/$file" >/dev/null
  git diff --quiet HEAD -- "$base/$file" || { echo 'STOP: dirty specimen'; exit 1; }
done
cli=${TEMPORAL_CLI:-$(command -v temporal || true)}
[[ -n $cli && -f $cli ]] || { echo 'STOP: use the already installed pinned Temporal CLI via TEMPORAL_CLI'; exit 1; }
cli=$(realpath "$cli")
[[ $(sha256sum "$cli" | cut -d' ' -f1) == 960afddde142595ea4bf6c74f0213b4634a4ef2ef8778c2e930af2cce30d7c8a ]] || { echo 'STOP: CLI digest mismatch'; exit 1; }
node=$(realpath "$(command -v node)")
[[ $("$node" -p 'process.versions.node.split(".")[0]') == 24 ]] || { echo 'STOP: use repository Node 24'; exit 1; }
tsc="$root/$obj/node_modules/typescript/bin/tsc"
[[ -f $tsc && -d $models/node_modules/@temporalio ]] || { echo 'STOP: existing locked dev dependencies required; no install performed'; exit 1; }
scratch=$(mktemp -d "$root/$models/test/integration/.fnd05-XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
cp -- "$base/probe.mjs" "$base/flow.ts" "$scratch/"
# Compile the actual reviewed storage fixture to scratch, never to the checkout's dist.
# No package install, no source modification, no access to real Temporal or providers.
# Existing harness checks the network interface set, stripped environment and pinned CLI.
timeout --kill-after=10s 150s unshare --user --map-root-user --net -- sh -c '
  set -eu
  ip link set lo up
  env -i "$1" "$2" -p "$3" --outDir "$4/obj" --declaration false
  exec env -i TEMPORAL_CLI="$5" "$1" "$4/probe.mjs"
' sh "$node" "$tsc" "$root/$obj/tsconfig.json" "$scratch" "$cli"
