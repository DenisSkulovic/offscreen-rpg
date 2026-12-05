#!/usr/bin/env bash
# Integrated miniature Storyteller comparison: isolated install, D0 then D1. Synthetic data, scripted provider,
# no credentials, no network at test time. TEMPORAL_CLI must point at the repository's pinned CLI (digest checked).
set -euo pipefail
HERE=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
LAB=$(mktemp -d "${TMPDIR:-/tmp}/offscreen-integrated.XXXXXXXX")
printf 'Disposable lab: %s\n' "$LAB"
mkdir -p "$LAB/home" "$LAB/tmp" "$LAB/npmrc" && : > "$LAB/npmrc/user" && : > "$LAB/npmrc/global"
cp -r "$HERE"/{shared,a-mastra,b-direct,d1,test,run-mission.mjs} "$LAB/"
cat > "$LAB/package.json" <<'JSON'
{"name":"offscreen-integrated-specimen","private":true,"type":"module","dependencies":{"@mastra/core":"1.82.0","ai":"7.0.183","zod":"4.6.7","@temporalio/activity":"1.24.0","@temporalio/client":"1.24.0","@temporalio/testing":"1.24.0","@temporalio/worker":"1.24.0","@temporalio/workflow":"1.24.0"}}
JSON
CLEAN=(env -i PATH="$PATH" HOME="$LAB/home" TMPDIR="$LAB/tmp" CI=true DO_NOT_TRACK=1 MASTRA_TELEMETRY_DISABLED=1)
(
  cd -- "$LAB"
  "${CLEAN[@]}" npm_config_userconfig="$LAB/npmrc/user" npm_config_globalconfig="$LAB/npmrc/global" \
    npm_config_registry=https://registry.npmjs.org npm_config_cache="$LAB/home/npm-cache" \
    npm install --ignore-scripts --no-audit --no-fund --save-exact
  node --version; sha256sum package-lock.json; npm ls --depth=0
  printf '\n== D0: no durable engine, real SIGKILL + restart\n'
  "${CLEAN[@]}" timeout 900s node --test --test-concurrency=4 test/outcomes.test.mjs
  printf '\n== D1: one Temporal Activity per mission run\n'
  "${CLEAN[@]}" TEMPORAL_CLI="${TEMPORAL_CLI:?set TEMPORAL_CLI}" timeout 900s node --test --test-concurrency=1 test/d1.test.mjs
) 2>&1 | tee "$LAB/receipt.txt"
printf '\nReceipt: %s/receipt.txt\n' "$LAB"
