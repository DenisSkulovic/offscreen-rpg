#!/usr/bin/env bash
# Metadata and tracked source only; no package execution or live resources.
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$(git branch --show-current)" = main
out=$(mktemp /tmp/offscreen-next-e1-planner.XXXXXX.txt)
{
  git rev-parse HEAD
  git status --short
  node --version
  printf '\n=== native Better Auth API pin (metadata and relevant declarations/source) ===\n'
  node --input-type=module <<'NODE'
import { createRequire } from 'node:module';
import { readFileSync, realpathSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
const req = createRequire(resolve('apps/api/package.json'));
let p;
try { p=req.resolve('better-auth/package.json'); } catch { for (const dir of req.resolve.paths('better-auth') ?? []) { const f=join(dir,'better-auth','package.json'); if(existsSync(f)){p=realpathSync(f);break;} } }
if (!p) throw new Error('better-auth not installed; no install authorized');
const meta=JSON.parse(readFileSync(p,'utf8')); console.log(JSON.stringify({version:meta.version,path:p}));
if(meta.version!=='1.7.5') throw new Error('Unexpected installed pin');
const files=[];
function walk(dir) { for(const e of readdirSync(dir,{withFileTypes:true})) {const f=join(dir,e.name); if(e.isDirectory()) walk(f); else if(e.isFile()&&/\.(?:mjs|js|d\.mts|d\.ts)$/.test(e.name)&&!f.endsWith('.map')) files.push(f);}}
walk(join(dirname(p),'dist'));
for(const file of files.filter(f=>/[/\\](?:session|sign-out|to-auth-endpoints|index|api)(?:[.-]|[/\\])/.test(f))) {
  const s=readFileSync(file,'utf8').split('\n'); const found=new Set();
  s.forEach((l,i)=>{if(/(?:getSession|signOut|asResponse|returnHeaders|disableRefresh|getSetCookie|success:\s*true)/.test(l)&&l.length<500)for(let j=Math.max(0,i-2);j<=Math.min(s.length-1,i+3);j++)found.add(j);});
  if(found.size) {console.log('FILE',file); for(const i of [...found].sort((a,b)=>a-b).slice(0,180))console.log(`${i+1}: ${s[i].slice(0,500)}`); if(found.size>180)console.log('TRUNCATED relevant lines',found.size);}
}
NODE
  scan() { local title=$1 pat=$2; shift 2; printf '\n=== %s ===\n' "$title"; git grep -I -n -E "$pat" -- "$@" || { rc=$?; test "$rc" -eq 1; }; }
  scan 'WEB CALLERS AND FIXTURES' '/api/|\bfetch\(|new EventSource|\.send\(|authClient\.|readStorySnapshot\(|submitStoryJson\(|allocateStorySnapshotEpoch\(|writeStorySnapshot\(|clearStorySnapshotEpochs\(|QueryClientProvider|AuthenticatedQueryProvider|AdminQueryProvider|sessionStorage\.' apps/web ':!**/mockServiceWorker.js' ':!**/*.md'
  scan 'AUTH AND LAB ADMISSION' 'requireUser\(|requireStoryPlayer\(|requireStaffActor\(|requireAuthProof\(|requireCapability\(|IdentityResolver|identity:|terminalPairingHmacSecret|createLabApp\(|createApp\(' apps/api tools/api-lab tools/api-integration ':!**/*.md'
  scan 'RELEASE ROUTE AND BUILD WRITERS' 'game-edge-routes|lab-edge-routes|game-edge-route.yaml|API_PROXY_ORIGIN|API_INTERNAL_ORIGIN|OFFSCREEN_LAB_NEST_ORIGIN|release-service-origin|readApiRewriteDestination|verify-production-rewrite|next (start|build|dev|typegen)|/sign-in|assessWebDevServerReadiness' infra tools scripts apps/web package.json turbo.json Tiltfile ':!**/*.md' ':!**/mockServiceWorker.js' ':!**/package-lock.json'
  scan 'LOG CUSTODY' 'originalUrl|request\.url|req\.url|accessLog|accesslog|ownerTag' apps/api tools/api-lab packages/runtime-logging infra/platform/gateway infra/platform/observability ':!**/*.md' ':!**/vendor/**' ':!**/*.tgz'
} > "$out" 2>&1
printf 'Planner report: %s (%s lines)\n' "$out" "$(wc -l < "$out")"
printf 'No runtime or package code executed. Return report to planner.\n'
