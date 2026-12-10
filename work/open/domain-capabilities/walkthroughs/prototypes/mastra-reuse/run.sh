#!/usr/bin/env bash
set -euo pipefail
# Deliberately isolated from repo package installation, production data and credentials.
HERE=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
LAB=$(mktemp -d "${TMPDIR:-/tmp}/offscreen-mastra-reuse.XXXXXXXX")
printf 'Disposable specimen directory: %s\n' "$LAB"
mkdir -p "$LAB/home" "$LAB/tmp" "$LAB/npmrc"
# Two distinct empty npm configs: npm refuses to load one path as both user and global config.
: > "$LAB/npmrc/user"
: > "$LAB/npmrc/global"
cp -- "$HERE/specimen.mjs" "$HERE/specimen-extended.mjs" "$LAB/"
cat > "$LAB/package.json" <<'JSON'
{"name":"offscreen-mastra-reuse-specimen","version":"0.0.0","private":true,"type":"module","dependencies":{"@mastra/core":"1.82.0","ai":"7.0.183","zod":"4.6.7"}}
JSON
(
  cd -- "$LAB"
  # Separate HOME/userconfig/cache; no provider credentials are inherited.
  env -i PATH="$PATH" HOME="$LAB/home" TMPDIR="$LAB/tmp" CI=true DO_NOT_TRACK=1 \
    npm_config_userconfig="$LAB/npmrc/user" npm_config_globalconfig="$LAB/npmrc/global" \
    npm_config_registry=https://registry.npmjs.org npm_config_cache="$LAB/home/npm-cache" \
    npm install --ignore-scripts --no-audit --no-fund --save-exact
  node --version
  npm --version
  sha256sum package-lock.json specimen.mjs specimen-extended.mjs
  npm ls --depth=0
  printf '\nProvider-free native tests (only synthetic data):\n'
  env -i PATH="$PATH" HOME="$LAB/home" TMPDIR="$LAB/tmp" CI=true DO_NOT_TRACK=1 \
    MASTRA_TELEMETRY_DISABLED=1 timeout 300s node --test --test-concurrency=1 specimen.mjs specimen-extended.mjs
) 2>&1 | tee "$LAB/receipt.txt"
printf '\nReceipt and exact resolved lockfile: %s\n' "$LAB"
