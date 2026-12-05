#!/usr/bin/env bash
# Workspace-reuse probes (E1-E3): isolated install of the pinned Mastra/AI SDK; synthetic files; scripted model;
# local git CLI; no network at test time, no credentials, no provider. Writes receipt/ and observed/ next to this file.
set -euo pipefail
HERE=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
LAB=$(mktemp -d "${TMPDIR:-/tmp}/offscreen-workspace-reuse.XXXXXXXX")
mkdir -p "$LAB/home" "$LAB/tmp" "$LAB/npmrc" && : > "$LAB/npmrc/user" && : > "$LAB/npmrc/global"
cp "$HERE"/*.mjs "$LAB/"
printf '{"name":"offscreen-workspace-reuse","private":true,"type":"module","dependencies":{"@mastra/core":"1.82.0","ai":"7.0.183","zod":"4.6.7"}}\n' > "$LAB/package.json"
CLEAN=(env -i PATH="$PATH" HOME="$LAB/home" TMPDIR="$LAB/tmp" CI=true DO_NOT_TRACK=1 MASTRA_TELEMETRY_DISABLED=1)
(
  cd -- "$LAB"
  "${CLEAN[@]}" npm_config_userconfig="$LAB/npmrc/user" npm_config_globalconfig="$LAB/npmrc/global" npm_config_cache="$LAB/home/npm-cache" \
    npm install --ignore-scripts --no-audit --no-fund --save-exact
  node --version; git --version; sha256sum package-lock.json; npm ls --depth=0
  "${CLEAN[@]}" OBSERVED_DIR="$LAB/observed" timeout 300s node --test --test-concurrency=1 e1-mastra-tools.test.mjs e2-e3-files-git.test.mjs
) 2>&1 | tee "$LAB/receipt.txt"
mkdir -p "$HERE/receipt" "$HERE/observed"
sed "s#$LAB#<LAB>#g" "$LAB/receipt.txt" > "$HERE/receipt/receipt.txt"; cp "$LAB/package-lock.json" "$HERE/receipt/"
for f in "$LAB"/observed/*; do sed "s#$LAB#<LAB>#g" "$f" > "$HERE/observed/$(basename "$f")"; done
