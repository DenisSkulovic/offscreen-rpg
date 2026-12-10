#!/usr/bin/env bash
# Disposable native mechanism proof, synthetic public data only. No package install or provider.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
[[ $(pwd -P) == "$root" && $(git branch --show-current) == main ]] || { echo 'STOP: invoke from primary repository root on main' >&2; exit 1; }
case "$(git remote get-url origin)" in
  https://github.com/DenisSkulovic/offscreen-rpg|https://github.com/DenisSkulovic/offscreen-rpg.git|git@github.com:DenisSkulovic/offscreen-rpg.git|ssh://git@github.com/DenisSkulovic/offscreen-rpg.git) ;;
  *) echo 'STOP: unexpected repository'; exit 1;;
esac
git merge-base --is-ancestor 34dfb6e18f49dc8b2e13539ae1a5fc338d375a7b HEAD
base=work/open/domain-capabilities/agent-delegation/prototypes/native-nested
agents=packages/ai/agents
models=packages/ai/models
check() {
  [[ $(git rev-parse "HEAD:$1") == "$2" ]] && git diff --quiet HEAD -- "$1" || { printf 'STOP: changed reviewed source %s\n' "$1" >&2; exit 1; }
}
check "$models/package.json" 538d382e4f40df47349be136ecfcdcfae2854099
check "$models/test/integration/durable/fixture-server.ts" 945a79aa6c598255da860fe33fea3a46559b8aa6
check "$agents/package.json" f24160bd5dea362a0e02f7c42883651ea3c32960
check "$agents/tsconfig.json" 7177e6eb86720ec5519f67261afd5f850dbb6b88
check packages/foundation/config/typescript/base.json b74fa598fbf11c164c34316b36ccd877630cff0a
check "$agents/src/turn/index.ts" e1f1726fadd1d0a5c77ff6c12353cce9ae4eb61f
check "$agents/src/turn/run-turn.ts" f7f62f264c843b6e71644c43402d5fea640da9d4
check "$agents/src/turn/ports.ts" b1a720a122687c985c94ac6d9816f815d98c0da3
check "$agents/src/turn/limits.ts" 8d03d9b73fa1b8b0e214615e0ef41b1e8d5b1e4c
check "$agents/src/turn/outcome.ts" 4de33469ae21fcf15affe30fc010409fdb976642
check "$agents/src/turn/control-tools.ts" 7ee741e984933dfad924cc1116d68dc9345c7b4b
check "$agents/src/context/message-window.ts" 667f428a13545ff1c5fffa531f9dbe7c4dd30652
check "$agents/src/context/assemble-model-context.ts" 8d00ea4481b56d55cde6a7eadf89475afdeabae8
check "$agents/src/composition/manifest.ts" 5266108b9f2b64e2ead58344d06073554847bf02
check "$agents/src/composition/discovery.ts" 11018bb9331edb40092914d70223f29f5c4061f6
cli=${TEMPORAL_CLI:-$(command -v temporal || true)}
[[ -n $cli && -f $cli ]] || { echo 'STOP: use the already installed pinned Temporal CLI via TEMPORAL_CLI'; exit 1; }
cli=$(realpath "$cli")
[[ $(sha256sum "$cli" | cut -d' ' -f1) == 960afddde142595ea4bf6c74f0213b4634a4ef2ef8778c2e930af2cce30d7c8a ]] || { echo 'STOP: CLI digest mismatch'; exit 1; }
node=$(realpath "$(command -v node)")
[[ $("$node" -p 'process.versions.node.split(".")[0]') == 24 ]] || { echo 'STOP: use repository Node 24'; exit 1; }
tsc="$root/$agents/node_modules/typescript/bin/tsc"
[[ -f $tsc && -d $models/node_modules/@temporalio ]] || { echo 'STOP: existing locked dev dependencies required; no install performed'; exit 1; }
scratch=$(mktemp -d "$root/$models/test/integration/.delegation-XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
cp -- "$base/probe.mjs" "$base/flow.ts" "$scratch/"
# Build reviewed Agents using its existing compiler and dist output; native run stays isolated.
timeout --kill-after=10s 240s unshare --user --map-root-user --net -- sh -c '
  set -eu
  ip link set lo up
  env -i "$1" "$2" -p "$3"
  exec env -i TEMPORAL_CLI="$4" "$1" "$5/probe.mjs"
' sh "$node" "$tsc" "$root/$agents/tsconfig.json" "$cli" "$scratch"
