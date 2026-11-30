#!/usr/bin/env bash
# Read-only metadata and tracked-source inventory; no install/build/live operations.
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$(git branch --show-current)" = main
out="$(mktemp /tmp/offscreen-next-e1-inventory.XXXXXX.txt)"
printf 'Report: %s\n' "$out"
{
  printf '=== SOURCE ===\n'
  git rev-parse HEAD
  git status --short
  node --version
  printf '\n=== INSTALLED METADATA (no package execution) ===\n'
  node --input-type=module <<'NODE'
import { createRequire } from 'node:module';
import { readFileSync, realpathSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
const manifestPath = resolve('apps/web/package.json');
const req = createRequire(manifestPath);
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const pins = {...manifest.dependencies, ...manifest.devDependencies};
const names = ['next','react','react-dom','@tanstack/react-query','better-auth','zod','server-only','@offscreen/game'];
function locate(name, from) {
  try { return from.resolve(`${name}/package.json`); } catch {}
  for (const dir of from.resolve.paths(name) ?? []) {
    const path = join(dir, name, 'package.json');
    if (existsSync(path)) return realpathSync(path);
  }
  return null;
}
function inspect(name, from) {
  const path = locate(name, from);
  if (!path) return {name, status:'NOT INSTALLED'};
  const p = JSON.parse(readFileSync(path,'utf8'));
  return {name, version:p.version, path:realpathSync(path), peers:p.peerDependencies ?? {}, exports: name === '@offscreen/game' ? p.exports : undefined};
}
for (const name of names) {
  const info = inspect(name, req);
  console.log(JSON.stringify({declared:pins[name],...info}));
  if (info.path && ['next','react-dom','@tanstack/react-query','better-auth'].includes(name)) {
    const owner = createRequire(info.path);
    for (const peer of ['react','react-dom','next','@tanstack/query-core']) {
      if (peer in info.peers || (name === '@tanstack/react-query' && peer === '@tanstack/query-core')) console.log(JSON.stringify({from:name,...inspect(peer,owner)}));
    }
  }
}
const next = locate('next',req);
if (next) {
  const root=dirname(next);
  for (const p of ['dist/server/config-shared.d.ts','dist/server/next.d.ts','dist/server/lib/router-utils/filesystem.js','dist/build/index.js','dist/server/lib/start-server.js']) {
    const path=join(root,p);
    if (!existsSync(path)) {console.log(`MISSING ${p}`);continue;}
    const rows=readFileSync(path,'utf8').split('\n');
    const match=rows.flatMap((line,i)=>/agentRules|allowedDevOrigins|outputFileTracingRoot|registerInstrumentation|instrumentationHook|PHASE_PRODUCTION_BUILD|PHASE_PRODUCTION_SERVER|routes-manifest|proxyFile|middlewareFile/.test(line)&&line.length<500?[`${i+1}: ${line.trim()}`]:[]);
    console.log(`NEXT ${p}\n${match.slice(0,30).join('\n')}`);
  }
}
NODE
  printf '\n=== LOCK IMPORTER apps/web ===\n'
  awk '/^  apps\/web:/{p=1} p&&/^  [^ ]/&&!/^  apps\/web:/{exit} p{print}' pnpm-lock.yaml
  scan() {
    local title="$1" pattern="$2"; shift 2
    printf '\n=== %s ===\n' "$title"
    git grep -n -E "$pattern" -- "$@" || { rc=$?; test "$rc" -eq 1; }
  }
  scan 'WEB API PATHS AND TRANSPORT (non-test source)' '/api/|\bfetch\(|new EventSource|createAuthClient|@offscreen/game' apps/web ':!**/*.test.*' ':!**/*.stories.*' ':!**/*.md' ':!**/mockServiceWorker.js'
  scan 'API CONTROLLER PATHS AND AUTH BOUNDARY' '@(Controller|Get|Post|Put|Patch|Delete|Sse)\(|setGlobalPrefix|/api/auth|invalid_origin|x-offscreen-client-ip' apps/api/src ':!**/*.test.*' ':!**/*.md'
  scan 'DEV ACCESS, HEALTH AND CONFIG CALLERS' 'port-forward|nodePort|game-web|API_PROXY_ORIGIN|API_INTERNAL_ORIGIN|/sign-in|assessWebDevServerReadiness' tools/dev-environments/src infra/workloads/chart/templates infra/workloads/profiles Tiltfile ':!**/*.test.*' ':!**/*.md'
  scan 'RELEASE AND LOCAL BUILD/ROUTING CONSUMERS' 'API_PROXY_ORIGIN|API_INTERNAL_ORIGIN|OFFSCREEN_LAB_NEST_ORIGIN|game-edge-routes|lab-edge-routes|next start|next build|verify-production-rewrite|readApiRewriteDestination' infra/images/release infra/environments/release infra/verification/smoke/gateway tools/api-integration scripts package.json turbo.json ':!**/*.md' ':!**/*.test.*'
  scan 'GAME IMPORTS AND PACKAGE EXPORT MANIFESTS' '@offscreen/game' apps/web packages ':!**/*.md' ':!**/*.test.*' ':!**/*.stories.*' ':!**/pnpm-lock.yaml' | awk '/^===|^apps\/web\/|package.json:/'
  printf '\n=== END ===\n'
} > "$out" 2>&1
printf 'Completed metadata inventory: %s (%s lines)\n' "$out" "$(wc -l < "$out")"
printf 'Upload or paste the report; no runtime proof has been run.\n'
