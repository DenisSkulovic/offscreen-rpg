#!/usr/bin/env node
/**
 * Packaged web artifact qualification (NEXT-E1-20 T03, Q3).
 *
 * Owner-operated, requires `--confirm-disposable next-e1-artifact` plus separate live permission. Every side
 * effect goes through an injected `deps.run` (docker/git/bash) or injected fs helpers, so the unit tests exercise
 * argv, ownership, parsers and the canary detector without running Docker. Cleanup removes only exact recorded
 * container IDs and the created internal network after verifying the run labels; it never prunes.
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyArtifactDir } from '../../images/release/verify-production-rewrite.mjs';

export const CONFIRM_FLAG = '--confirm-disposable';
export const CONFIRM_VALUE = 'next-e1-artifact';
export const LABEL_KEY = 'offscreen.qualification';
export const RUN_LABEL_KEY = 'offscreen.qualification.run';
export const BINDINGS = Object.freeze({
  a: { namespace: 'next-e1-a', alias: 'game-api.next-e1-a.svc.cluster.local', tag: 'player-tag-a', canary: 'CANARY-A-7f3c1e', cookie: 'synthetic-cookie-a' },
  b: { namespace: 'next-e1-b', alias: 'game-api.next-e1-b.svc.cluster.local', tag: 'player-tag-b', canary: 'CANARY-B-91d2aa', cookie: 'synthetic-cookie-b' },
});
export const TIMEOUTS = Object.freeze({ command: 60_000, build: 900_000, ready: 60_000, request: 10_000 });
export const MIN_MEM_AVAILABLE_GIB = 4;
const RUN_ID = /^[a-z0-9][a-z0-9-]{7,40}$/;
const DOCKER_ID = /^(sha256:)?[0-9a-f]{12,64}$/;
const FIXTURE_PATH = '/fixture/api.mjs';

export class QualificationError extends Error {
  constructor(code) { super(`web e1 artifact qualification: ${code}`); this.code = code; }
}
const fail = (code) => { throw new QualificationError(code); };

/** Refuse without the exact confirmation; no other arguments are accepted. */
export function parseArgs(argv) {
  if (argv.length !== 2 || argv[0] !== CONFIRM_FLAG || argv[1] !== CONFIRM_VALUE) fail('confirmation-required');
  return { confirmed: true };
}

export const newRunId = (random = randomBytes(5).toString('hex'), now = Date.now()) => `e1q-${now.toString(36)}-${random}`;

export function ownedLabels(runId) {
  if (!RUN_ID.test(runId)) fail('invalid-run-id');
  return { [LABEL_KEY]: 'next-e1-artifact', [RUN_LABEL_KEY]: runId };
}
const labelArgs = (runId) => Object.entries(ownedLabels(runId)).flatMap(([k, v]) => ['--label', `${k}=${v}`]);
export const names = (runId) => ({ network: `offscreen-e1q-${runId}`, image: `offscreen-web-e1-qual:${runId}` });

/** Build env: remove API origin/namespace, set only the image tag, add synthetic build-env canaries. */
export function buildInvocation(runId, canaries) {
  return {
    cmd: 'env',
    args: ['-u', 'API_INTERNAL_ORIGIN', '-u', 'API_PROXY_ORIGIN', '-u', 'OFFSCREEN_WEB_API_NAMESPACE', '-u', 'OFFSCREEN_LAB_NEST_ORIGIN',
      `OFFSCREEN_LAB_WEB_IMAGE=${names(runId).image}`,
      `BETTER_AUTH_SECRET=${canaries.betterAuth}`, `GITHUB_CLIENT_SECRET=${canaries.github}`,
      'bash', 'infra/images/release/build-web.sh'],
  };
}

export function fixtureRunArgv({ runId, imageId, network, binding, mode = 'normal', fixtureFile, otherHost = '' }) {
  if (!DOCKER_ID.test(imageId)) fail('invalid-image-id');
  const b = BINDINGS[binding] ?? fail('unknown-binding');
  return ['run', '-d', '--pull', 'never', '--network', network, '--network-alias', b.alias, ...labelArgs(runId),
    '-v', `${fixtureFile}:${FIXTURE_PATH}:ro`, '--entrypoint', 'node', imageId, FIXTURE_PATH,
    `--mode=${mode}`, `--tag=${b.tag}`, `--cookie=${b.cookie}`, `--marker=${b.canary}`, ...(otherHost ? [`--other-host=${otherHost}`] : [])];
}

/** Web container: no published ports; only profile/namespace and synthetic runtime canaries in env. */
export function webRunArgv({ runId, imageId, network, profile = 'release-edge', namespace, canaries }) {
  if (!DOCKER_ID.test(imageId)) fail('invalid-image-id');
  const env = [`OFFSCREEN_WEB_PROFILE=${profile}`, `BETTER_AUTH_SECRET=${canaries.runtimeBetterAuth}`, `GITHUB_CLIENT_SECRET=${canaries.runtimeGithub}`];
  if (namespace !== undefined) env.push(`OFFSCREEN_WEB_API_NAMESPACE=${namespace}`);
  return ['run', '-d', '--pull', 'never', '--network', network, ...labelArgs(runId), ...env.flatMap((e) => ['-e', e]), imageId];
}

export const networkCreateArgv = (runId) => ['network', 'create', '--internal', ...labelArgs(runId), names(runId).network];

/** Script run by `docker exec <web> node --input-type=module -e`; prints one JSON line. */
export function probeScript(cookieValue) {
  const paths = ['/healthz/live', '/healthz/ready', '/sign-in', '/stories', '/api/web/v1/me'];
  return `const out={};const p=${JSON.stringify(paths)};const c=${JSON.stringify(cookieValue)};
for(const u of p){for(const who of ['anon','wrong','right']){const h=who==='right'?{cookie:'offscreen_fixture_session='+c}:who==='wrong'?{cookie:'offscreen_fixture_session=wrong'}:{};
try{const r=await fetch('http://127.0.0.1:3000'+u,{headers:h,redirect:'manual',signal:AbortSignal.timeout(${TIMEOUTS.request})});const t=await r.text();
out[u+'|'+who]={status:r.status,cacheControl:r.headers.get('cache-control')??'',body:t};}catch(e){out[u+'|'+who]={status:0,cacheControl:'',body:''};}}}
console.log(JSON.stringify(out));`;
}

/** Strict parser for the probe output: one JSON object keyed `path|who`. */
export function parseProbeOutput(stdout) {
  const line = String(stdout).trim().split('\n').pop() ?? '';
  let parsed;
  try { parsed = JSON.parse(line); } catch { fail('probe-output-malformed'); }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) fail('probe-output-malformed');
  for (const [k, v] of Object.entries(parsed)) {
    if (!/^\/[^|]*\|(anon|wrong|right)$/.test(k) || !Number.isInteger(v?.status) || typeof v.body !== 'string') fail('probe-output-malformed');
  }
  return parsed;
}

export function parseFixtureCounts(stdout) {
  let c;
  try { c = JSON.parse(String(stdout).trim().split('\n').pop() ?? ''); } catch { fail('counts-malformed'); }
  for (const k of ['me', 'stories', 'drafts', 'unexpected', 'refused']) if (!Number.isInteger(c?.[k]) || c[k] < 0) fail('counts-malformed');
  return c;
}
export const upstreamCalls = (c) => c.me + c.stories + c.drafts + c.unexpected;

/** Canary detector over named byte buffers; returns names of buffers containing a canary (no value echoed). */
export function scanForCanaries(buffers, canaries) {
  const needles = canaries.filter((c) => typeof c === 'string' && c.length >= 8).map((c) => Buffer.from(c));
  if (needles.length === 0) fail('no-canaries');
  return buffers.filter(({ data }) => needles.some((n) => Buffer.from(data).includes(n))).map(({ name }) => name);
}

/** Positive control: the detector must find a canary planted in a synthetic buffer, and miss a clean one. */
export function detectorSelfCheck(canaries) {
  const hit = scanForCanaries([{ name: 'pos', data: Buffer.from(`x${canaries[0]}y`) }], canaries);
  const miss = scanForCanaries([{ name: 'neg', data: Buffer.from('clean') }], canaries);
  if (hit.length !== 1 || miss.length !== 0) fail('detector-control-failed');
}

/** Hash tree entries ([{path, data|linkTarget}]) sorted by relative path; reject unsafe links and escapes. */
export function hashTreeEntries(entries) {
  const h = createHash('sha256');
  for (const e of [...entries].sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0))) {
    if (e.path.startsWith('/') || e.path.split('/').includes('..')) fail('tree-path-escape');
    if (e.linkTarget !== undefined) {
      if (e.linkTarget.startsWith('/') || e.linkTarget.split('/').includes('..')) fail('tree-unsafe-link');
      h.update(`L\0${e.path}\0${e.linkTarget}\0`);
    } else {
      h.update(`F\0${e.path}\0${e.data.length}\0`); h.update(e.data);
    }
  }
  return h.digest('hex');
}

export function readTreeEntries(root) {
  const base = realpathSync(root); const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name); const st = lstatSync(full); const rel = relative(base, full).split(sep).join('/');
      if (st.isSymbolicLink()) out.push({ path: rel, linkTarget: readlinkSync(full) });
      else if (st.isDirectory()) walk(full);
      else if (st.isFile()) out.push({ path: rel, data: readFileSync(full) });
      else fail('tree-unexpected-node');
    }
  };
  walk(base);
  return out;
}

export function parseImageInspect(stdout) {
  let j;
  try { j = JSON.parse(stdout); } catch { fail('inspect-malformed'); }
  const e = Array.isArray(j) ? j[0] : j;
  if (!DOCKER_ID.test(e?.Id ?? '') || !Array.isArray(e?.RootFS?.Layers) || e.RootFS.Layers.length === 0) fail('inspect-malformed');
  return { id: e.Id, layers: [...e.RootFS.Layers] };
}

/** Evaluate one release-edge binding's probe results. Returns a list of failure codes (empty = pass). */
export function evaluateBinding(binding, results, counts, otherBinding) {
  const b = BINDINGS[binding]; const o = BINDINGS[otherBinding]; const f = [];
  const r = (u, w) => results[`${u}|${w}`];
  for (const u of ['/healthz/live', '/healthz/ready']) if (r(u, 'anon')?.status !== 200) f.push(`health:${u}`);
  if (r('/sign-in', 'anon')?.status !== 200) f.push('sign-in-public');
  const priv = r('/stories', 'right');
  if (!priv || priv.status !== 200 || !priv.body.includes(b.canary)) f.push('private-marker-missing');
  if (priv && !/no-store/i.test(priv.cacheControl)) f.push('private-not-no-store');
  for (const [k, v] of Object.entries(results)) if (v.body.includes(o.canary)) f.push(`foreign-marker:${k}`);
  for (const w of ['anon', 'wrong']) if (r('/stories', w)?.body.includes(b.canary)) f.push(`private-leak:${w}`);
  if (r('/sign-in', 'anon')?.body.includes(b.canary)) f.push('public-private-payload');
  if (r('/api/web/v1/me', 'anon')?.status !== 404) f.push('direct-me-not-404');
  if (counts.unexpected !== 0) f.push('unexpected-upstream-path');
  return f;
}

/**
 * Orchestrate. deps: { run(cmd,args,{timeoutMs,cwd}) -> {status,stdout,stderr}, makeTempDir(), copyRoot(dir),
 * readTree(dir), verifyArtifact(nextDir), memAvailableGiB(), runId, canarySeeds, fixtureFile }.
 */
export async function qualify(deps, opts) {
  if (!opts?.confirmed) fail('confirmation-required');
  const runId = deps.runId; ownedLabels(runId);
  const { network, image } = names(runId);
  const canaries = {
    betterAuth: `BA-BUILD-${deps.canarySeeds[0]}`, github: `GH-BUILD-${deps.canarySeeds[1]}`,
    runtimeBetterAuth: `BA-RUN-${deps.canarySeeds[2]}`, runtimeGithub: `GH-RUN-${deps.canarySeeds[3]}`,
  };
  const all = Object.values(canaries);
  detectorSelfCheck(all);
  const run = (cmd, args, o = {}) => deps.run(cmd, args, { timeoutMs: TIMEOUTS.command, ...o });
  const docker = (args, o) => run('docker', args, o);
  const receipt = { runId, failures: [], bindings: {}, invalid: [], controls: {} };
  const owned = { containers: [], network: false };
  const mem = () => { if (deps.memAvailableGiB() < MIN_MEM_AVAILABLE_GIB) fail('memory-floor'); };
  const start = (args) => {
    mem();
    const r = docker(args); if (r.status !== 0) fail('container-start-failed');
    const id = r.stdout.trim(); if (!DOCKER_ID.test(id)) fail('container-id-malformed');
    owned.containers.push(id); return id;
  };
  const stopOne = (id) => { docker(['rm', '-f', id]); owned.containers = owned.containers.filter((c) => c !== id); };
  try {
    const st = run('git', ['status', '--porcelain']); if (st.status !== 0 || st.stdout.trim() !== '') fail('dirty-or-unreadable-head');
    receipt.sourceSha = run('git', ['rev-parse', 'HEAD']).stdout.trim();
    const bi = buildInvocation(runId, canaries);
    mem();
    if (run(bi.cmd, bi.args, { timeoutMs: TIMEOUTS.build }).status !== 0) fail('build-failed');
    const before = parseImageInspect(docker(['image', 'inspect', image]).stdout);
    receipt.image = before;
    const imageId = before.id;

    // Package copy from an owned, never-started container.
    const scratch = deps.makeTempDir();
    const cid = docker(['create', ...labelArgs(runId), imageId]).stdout.trim();
    if (!DOCKER_ID.test(cid)) fail('container-id-malformed');
    owned.containers.push(cid);
    for (const p of ['server.js', '.next', 'public']) {
      if (docker(['cp', `${cid}:/app/apps/web/${p}`, `${scratch}/${p}`]).status !== 0) fail(`copy-failed:${p}`);
    }
    stopOne(cid);
    deps.verifyArtifact(`${scratch}/.next`);
    const entries = deps.readTree(scratch);
    for (const need of ['server.js']) if (!entries.some((e) => e.path === need)) fail('startup-file-missing');
    if (!entries.some((e) => e.path.startsWith('.next/static/'))) fail('static-missing');
    receipt.treeHash = hashTreeEntries(entries);
    const bufs = entries.filter((e) => e.data).map((e) => ({ name: e.path, data: e.data }));
    const buildLeaks = scanForCanaries(bufs, [canaries.betterAuth, canaries.github, canaries.runtimeBetterAuth, canaries.runtimeGithub]);
    if (buildLeaks.length) receipt.failures.push(`artifact-canary:${buildLeaks.length}`);

    if (docker(networkCreateArgv(runId)).status !== 0) fail('network-create-failed');
    owned.network = true;

    for (const [binding, other] of [['a', 'b'], ['b', 'a']]) {
      const b = BINDINGS[binding];
      const api = start(fixtureRunArgv({ runId, imageId, network, binding, fixtureFile: deps.fixtureFile }));
      const web = start(webRunArgv({ runId, imageId, network, namespace: b.namespace, canaries }));
      const probe = docker(['exec', web, 'node', '--input-type=module', '-e', probeScript(b.cookie)], { timeoutMs: TIMEOUTS.ready });
      const results = parseProbeOutput(probe.stdout);
      const counts = parseFixtureCounts(docker(['exec', api, 'node', '--input-type=module', '-e', countsScript()]).stdout);
      const failures = evaluateBinding(binding, results, counts, other);
      const leaks = scanForCanaries(Object.entries(results).map(([name, v]) => ({ name, data: Buffer.from(v.body) })), all);
      if (leaks.length) failures.push(`runtime-secret-leak:${leaks.length}`);
      receipt.bindings[binding] = { failures, counts, imageId };
      receipt.failures.push(...failures.map((x) => `${binding}:${x}`));
      stopOne(web); stopOne(api);
    }

    // Invalid profiles: readiness 503 (or startup refusal) with zero API calls.
    const invalidCases = [
      { name: 'wrong-profile', profile: 'local-compat', namespace: BINDINGS.a.namespace },
      { name: 'missing-namespace', namespace: undefined },
      { name: 'malformed-namespace', namespace: 'Not_A_Namespace!' },
      { name: 'foreign-namespace', namespace: 'next-e1-zzz' },
    ];
    for (const c of invalidCases) {
      const api = start(fixtureRunArgv({ runId, imageId, network, binding: 'a', fixtureFile: deps.fixtureFile }));
      const web = start(webRunArgv({ runId, imageId, network, profile: c.profile, namespace: c.namespace, canaries }));
      const probe = docker(['exec', web, 'node', '--input-type=module', '-e', probeScript(BINDINGS.a.cookie)], { timeoutMs: TIMEOUTS.ready });
      const refused = probe.status !== 0 || ((r) => r === undefined || r.status === 503 || r.status === 0)(safeProbe(probe.stdout)['/healthz/ready|anon']);
      const counts = parseFixtureCounts(docker(['exec', api, 'node', '--input-type=module', '-e', countsScript()]).stdout);
      const ok = refused && upstreamCalls(counts) === 0;
      receipt.invalid.push({ name: c.name, ok });
      if (!ok) receipt.failures.push(`invalid:${c.name}`);
      stopOne(web); stopOne(api);
    }

    // Control modes: redirect to second host and delayed body; no second-host count, no partial private HTML.
    for (const mode of ['redirect', 'delay', 'denied', 'unmarked']) {
      const api = start(fixtureRunArgv({ runId, imageId, network, binding: 'a', mode, otherHost: BINDINGS.b.alias, fixtureFile: deps.fixtureFile }));
      const web = start(webRunArgv({ runId, imageId, network, namespace: BINDINGS.a.namespace, canaries }));
      const probe = docker(['exec', web, 'node', '--input-type=module', '-e', probeScript(BINDINGS.a.cookie)], { timeoutMs: TIMEOUTS.ready });
      const priv = safeProbe(probe.stdout)['/stories|right'];
      const leaked = priv !== undefined && (priv.status === 200 || priv.body.includes(BINDINGS.a.canary));
      receipt.controls[mode] = { ok: !leaked };
      if (leaked) receipt.failures.push(`control:${mode}`);
      stopOne(web); stopOne(api);
    }

    const after = parseImageInspect(docker(['image', 'inspect', image]).stdout);
    if (after.id !== before.id || after.layers.join() !== before.layers.join()) receipt.failures.push('image-identity-changed');
    receipt.pass = receipt.failures.length === 0;
    return receipt;
  } finally {
    receipt.cleanup = cleanup(deps, runId, owned, network);
  }
}

function safeProbe(stdout) { try { return parseProbeOutput(stdout); } catch { return {}; } }
const countsScript = () => `const r=await fetch('http://127.0.0.1:3001/__counts');console.log(await r.text());`;

/** Remove only exact recorded container IDs and the created network, each after label verification. */
export function cleanup(deps, runId, owned, network) {
  const run = (args) => deps.run('docker', args, { timeoutMs: TIMEOUTS.command });
  const want = `${RUN_LABEL_KEY}=${runId}`;
  const removed = []; const refused = [];
  const labelOf = (kind, ref) => {
    const field = kind === 'network' ? '.Labels' : '.Config.Labels';
    const r = run([kind, 'inspect', '--format', `{{index ${field} "${RUN_LABEL_KEY}"}}`, ref]);
    return r.status === 0 ? r.stdout.trim() : null;
  };
  for (const id of [...owned.containers]) {
    if (labelOf('container', id) === runId) { run(['rm', '-f', id]); removed.push(id); } else refused.push(id);
  }
  if (owned.network) {
    if (labelOf('network', network) === runId) { run(['network', 'rm', network]); removed.push(network); } else refused.push(network);
  }
  return { removed, refused, label: want };
}

export function realDeps() {
  return {
    run: (cmd, args, o = {}) => {
      const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: o.timeoutMs, maxBuffer: 64 * 1024 * 1024 });
      return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
    },
    makeTempDir: () => mkdtempSync(join(tmpdir(), 'e1q-')), // mkdtemp creates mode 0700
    readTree: readTreeEntries,
    verifyArtifact: (dir) => verifyArtifactDir(dir, 'release-edge'),
    memAvailableGiB: () => {
      const m = /MemAvailable:\s+(\d+) kB/.exec(readFileSync('/proc/meminfo', 'utf8'));
      return m ? Number(m[1]) / 1024 / 1024 : 0;
    },
    runId: newRunId(),
    canarySeeds: [0, 1, 2, 3].map(() => randomBytes(6).toString('hex')),
    fixtureFile: resolve(fileURLToPath(new URL('./web-e1-artifact-fixture.mjs', import.meta.url))),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const deps = realDeps();
    qualify(deps, opts).then((r) => { console.log(JSON.stringify(r, null, 2)); process.exit(r.pass ? 0 : 1); },
      (e) => { console.error(e instanceof QualificationError ? e.message : 'web e1 artifact qualification: failed'); process.exit(2); });
  } catch (e) { console.error(e instanceof QualificationError ? e.message : 'failed'); process.exit(2); }
}
