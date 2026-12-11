#!/usr/bin/env node
/**
 * Packaged web artifact qualification (NEXT-E1-20 T03, Q3; fail-closed corrections NEXT-E1-26).
 *
 * Owner-operated, requires `--confirm-disposable next-e1-artifact` plus separate live permission. Every side
 * effect goes through an injected `deps.run` (docker/git/bash) or injected fs helpers, so the unit tests exercise
 * argv, ownership, parsers and the canary detector without running Docker. Cleanup removes only exact recorded
 * container IDs and the created internal network after verifying the run labels; it never prunes. Missing probe
 * output, failed exec, failed removal or uncertain cleanup can never produce a passing receipt.
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyArtifactDir } from '../../images/release/verify-production-rewrite.mjs';
import { COUNT_KEYS } from './web-e1-artifact-fixture.mjs';

export const CONFIRM_FLAG = '--confirm-disposable';
export const CONFIRM_VALUE = 'next-e1-artifact';
export const LABEL_KEY = 'offscreen.qualification';
export const RUN_LABEL_KEY = 'offscreen.qualification.run';
export const BINDINGS = Object.freeze({
  a: {
    namespace: 'next-e1-a',
    alias: 'game-api.next-e1-a.svc.cluster.local',
    tag: `v1.player.${'0a'.repeat(32)}`,
    canary: 'CANARY-A-7f3c1e',
    cookie: 'synthetic-cookie-a',
  },
  b: {
    namespace: 'next-e1-b',
    alias: 'game-api.next-e1-b.svc.cluster.local',
    tag: `v1.player.${'0b'.repeat(32)}`,
    canary: 'CANARY-B-91d2aa',
    cookie: 'synthetic-cookie-b',
  },
});
/** Refused as a dev namespace by `resolveRuntimeBinding` (namespace_foreign); `next-e1-zzz` is a valid release DNS label. */
export const FOREIGN_NAMESPACE = 'offscreen-dev-99';
export const WEB_ALIAS = 'e1q-web';
export const TIMEOUTS = Object.freeze({
  command: 60_000,
  build: 900_000,
  ready: 60_000,
  request: 10_000,
});
export const READY_POLL_MS = 500;
export const MIN_MEM_AVAILABLE_GIB = 4;
const RUN_ID = /^[a-z0-9][a-z0-9-]{7,40}$/;
const DOCKER_ID = /^(sha256:)?[0-9a-f]{12,64}$/;
const FIXTURE_PATH = '/fixture/api.mjs';
const ASSET_PATTERN = `/_next/static/[^"'<> )]+`;
const REDIRECT_STATUS = [301, 302, 303, 307, 308];

const HEALTH = ['/healthz/live', '/healthz/ready', '/sign-in'];
/** Probe plans: ordered `[path, who]` pairs; `who` = anon | wrong | right (fixture cookie) | rsc (right cookie + RSC). */
export const PLANS = Object.freeze({
  health: HEALTH.map((p) => [p, 'anon']),
  full: [
    ...[...HEALTH, '/stories', '/api/web/v1/me'].flatMap((p) =>
      ['anon', 'wrong', 'right'].map((w) => [p, w]),
    ),
    ['/stories', 'rsc'],
  ],
  invalid: [
    ['/healthz/live', 'anon'],
    ['/healthz/ready', 'anon'],
    ['/stories', 'right'],
  ],
  control: [
    ['/healthz/live', 'anon'],
    ['/stories', 'right'],
  ],
});

export class QualificationError extends Error {
  constructor(code) {
    super(`web e1 artifact qualification: ${code}`);
    this.code = code;
  }
}
const fail = (code) => {
  throw new QualificationError(code);
};

/** Refuse without the exact confirmation; no other arguments are accepted. */
export function parseArgs(argv) {
  if (
    argv.length !== 2 ||
    argv[0] !== CONFIRM_FLAG ||
    argv[1] !== CONFIRM_VALUE
  )
    fail('confirmation-required');
  return { confirmed: true };
}

export const newRunId = (
  random = randomBytes(5).toString('hex'),
  now = Date.now(),
) => `e1q-${now.toString(36)}-${random}`;

export function ownedLabels(runId) {
  if (!RUN_ID.test(runId)) fail('invalid-run-id');
  return { [LABEL_KEY]: 'next-e1-artifact', [RUN_LABEL_KEY]: runId };
}
const labelArgs = (runId) =>
  Object.entries(ownedLabels(runId)).flatMap(([k, v]) => [
    '--label',
    `${k}=${v}`,
  ]);
export const names = (runId) => ({
  network: `offscreen-e1q-${runId}`,
  image: `offscreen-web-e1-qual:${runId}`,
});

/** Build env: remove API origin/namespace, set only the image tag, add synthetic build-env canaries. */
export function buildInvocation(runId, canaries) {
  return {
    cmd: 'env',
    args: [
      '-u',
      'API_INTERNAL_ORIGIN',
      '-u',
      'API_PROXY_ORIGIN',
      '-u',
      'OFFSCREEN_WEB_API_NAMESPACE',
      '-u',
      'OFFSCREEN_LAB_NEST_ORIGIN',
      `OFFSCREEN_LAB_WEB_IMAGE=${names(runId).image}`,
      `BETTER_AUTH_SECRET=${canaries.betterAuth}`,
      `GITHUB_CLIENT_SECRET=${canaries.github}`,
      'bash',
      'infra/images/release/build-web.sh',
    ],
  };
}

export function fixtureRunArgv({
  runId,
  imageId,
  network,
  binding,
  mode = 'normal',
  fixtureFile,
  otherHost = '',
}) {
  if (!DOCKER_ID.test(imageId)) fail('invalid-image-id');
  const b = BINDINGS[binding] ?? fail('unknown-binding');
  return [
    'run',
    '-d',
    '--pull',
    'never',
    '--network',
    network,
    '--network-alias',
    b.alias,
    ...labelArgs(runId),
    '-v',
    `${fixtureFile}:${FIXTURE_PATH}:ro`,
    '--entrypoint',
    'node',
    imageId,
    FIXTURE_PATH,
    `--mode=${mode}`,
    `--tag=${b.tag}`,
    `--cookie=${b.cookie}`,
    `--canary=${b.canary}`,
    ...(otherHost ? [`--other-host=${otherHost}`] : []),
  ];
}

/** Web container: no published ports; only profile/namespace and synthetic runtime canaries in env. */
export function webRunArgv({
  runId,
  imageId,
  network,
  profile = 'release-edge',
  namespace,
  canaries,
}) {
  if (!DOCKER_ID.test(imageId)) fail('invalid-image-id');
  const env = [
    `OFFSCREEN_WEB_PROFILE=${profile}`,
    `BETTER_AUTH_SECRET=${canaries.runtimeBetterAuth}`,
    `GITHUB_CLIENT_SECRET=${canaries.runtimeGithub}`,
  ];
  if (namespace !== undefined)
    env.push(`OFFSCREEN_WEB_API_NAMESPACE=${namespace}`);
  return [
    'run',
    '-d',
    '--pull',
    'never',
    '--network',
    network,
    '--network-alias',
    WEB_ALIAS,
    ...labelArgs(runId),
    ...env.flatMap((e) => ['-e', e]),
    imageId,
  ];
}

/** Idle owned container on the internal network used only to reach the web alias like a sibling peer. */
export function peerRunArgv({ runId, imageId, network }) {
  if (!DOCKER_ID.test(imageId)) fail('invalid-image-id');
  return [
    'run',
    '-d',
    '--pull',
    'never',
    '--network',
    network,
    ...labelArgs(runId),
    '--entrypoint',
    'node',
    imageId,
    '-e',
    'setInterval(() => { void 0; }, 1_000_000)',
  ];
}

export const networkCreateArgv = (runId) => [
  'network',
  'create',
  '--internal',
  ...labelArgs(runId),
  names(runId).network,
];

/**
 * Script run by `docker exec <container> node --input-type=module -e`; prints one JSON line
 * `{results, assets}`. A failed fetch is recorded as status 0, never skipped, so the parser sees a complete plan.
 */
export function probeScript(
  cookieValue,
  plan,
  { host = '127.0.0.1:3000', assets = false } = {},
) {
  return `const plan=${JSON.stringify(plan)};const c=${JSON.stringify(cookieValue)};const base='http://'+${JSON.stringify(host)};
const hdr=(w)=>w==='right'||w==='rsc'?{cookie:'offscreen_fixture_session='+c,...(w==='rsc'?{rsc:'1'}:{})}:w==='wrong'?{cookie:'offscreen_fixture_session=wrong'}:{};
const grab=async(u,h)=>{const t0=performance.now();try{const r=await fetch(base+u,{headers:h,redirect:'manual',signal:AbortSignal.timeout(${TIMEOUTS.request})});const body=await r.text();
return{status:r.status,cacheControl:r.headers.get('cache-control')??'',location:r.headers.get('location')??'',body,ms:Math.round(performance.now()-t0)};}
catch{return{status:0,cacheControl:'',location:'',body:'',ms:Math.round(performance.now()-t0)};}};
const results={};for(const [u,w] of plan)results[u+'|'+w]=await grab(u,hdr(w));
const assets={};if(${assets}){const urls=new Set();for(const k of ['/stories|right','/sign-in|anon'])for(const m of (results[k]?.body??'').matchAll(new RegExp(${JSON.stringify(ASSET_PATTERN)},'g')))urls.add(m[0]);
for(const u of [...urls].slice(0,60))assets[u]=await grab(u,{});}
console.log(JSON.stringify({results,assets}));`;
}

const countsScript = () =>
  `try{const r=await fetch('http://127.0.0.1:3001/__counts',{signal:AbortSignal.timeout(2000)});console.log(await r.text());}catch{console.log('null');}`;
const statusScript = (url) =>
  `try{const r=await fetch(${JSON.stringify(url)},{redirect:'manual',signal:AbortSignal.timeout(2000)});console.log(JSON.stringify({status:r.status}));}catch{console.log(JSON.stringify({status:0}));}`;

const validEntry = (v) =>
  v !== null &&
  typeof v === 'object' &&
  Number.isInteger(v.status) &&
  typeof v.body === 'string' &&
  typeof v.cacheControl === 'string' &&
  typeof v.location === 'string' &&
  Number.isInteger(v.ms);

/** Strict parser for the probe output: exactly the planned `path|who` keys, each complete. */
export function parseProbeOutput(stdout, plan) {
  const line = String(stdout).trim().split('\n').pop() ?? '';
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch {
    fail('probe-output-malformed');
  }
  const { results, assets } = parsed ?? {};
  if (results === null || typeof results !== 'object' || Array.isArray(results))
    fail('probe-output-malformed');
  if (assets === null || typeof assets !== 'object' || Array.isArray(assets))
    fail('probe-output-malformed');
  const want = plan.map(([p, w]) => `${p}|${w}`).sort();
  if (JSON.stringify(Object.keys(results).sort()) !== JSON.stringify(want))
    fail('probe-output-incomplete');
  for (const v of [...Object.values(results), ...Object.values(assets)])
    if (!validEntry(v)) fail('probe-output-malformed');
  return { results, assets };
}

export function parseFixtureCounts(stdout) {
  let c;
  try {
    c = JSON.parse(String(stdout).trim().split('\n').pop() ?? '');
  } catch {
    fail('counts-malformed');
  }
  for (const k of COUNT_KEYS)
    if (!Number.isInteger(c?.[k]) || c[k] < 0) fail('counts-malformed');
  return c;
}
export const upstreamCalls = (c) =>
  COUNT_KEYS.reduce(
    (n, k) => (k === 'refused' || k === 'delayed' ? n : n + c[k]),
    0,
  );
/** Every request the host answered, whatever its class (used for a host that must stay untouched). */
export const totalRequests = (c) => c.me + c.stories + c.drafts + c.unexpected;

/** Canary detector over named byte buffers; returns names of buffers containing a needle (no value echoed). */
export function scanForCanaries(buffers, canaries) {
  const needles = canaries
    .filter((c) => typeof c === 'string' && c.length >= 8)
    .map((c) => Buffer.from(c));
  if (needles.length === 0) fail('no-canaries');
  return buffers
    .filter(({ data }) => needles.some((n) => Buffer.from(data).includes(n)))
    .map(({ name }) => name);
}

/** Positive control: every needle must be found when planted in a synthetic buffer; a clean buffer must stay clean. */
export function detectorSelfCheck(canaries) {
  for (const needle of canaries) {
    if (
      scanForCanaries(
        [{ name: 'pos', data: Buffer.from(`x${needle}y`) }],
        [needle],
      ).length !== 1
    )
      fail('detector-control-failed');
  }
  if (
    scanForCanaries([{ name: 'neg', data: Buffer.from('clean') }], canaries)
      .length !== 0
  )
    fail('detector-control-failed');
}

/** Hash tree entries ([{path, data|linkTarget}]) sorted by relative path; reject unsafe links and escapes. */
export function hashTreeEntries(entries) {
  const h = createHash('sha256');
  for (const e of [...entries].sort((x, y) =>
    x.path < y.path ? -1 : x.path > y.path ? 1 : 0,
  )) {
    if (e.path.startsWith('/') || e.path.split('/').includes('..'))
      fail('tree-path-escape');
    if (e.linkTarget !== undefined) {
      if (
        e.linkTarget.startsWith('/') ||
        e.linkTarget.split('/').includes('..')
      )
        fail('tree-unsafe-link');
      h.update(`L\0${e.path}\0${e.linkTarget}\0`);
    } else {
      h.update(`F\0${e.path}\0${e.data.length}\0`);
      h.update(e.data);
    }
  }
  return h.digest('hex');
}

export function readTreeEntries(root) {
  const base = realpathSync(root);
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      const st = lstatSync(full);
      const rel = relative(base, full).split(sep).join('/');
      if (st.isSymbolicLink())
        out.push({ path: rel, linkTarget: readlinkSync(full) });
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
  try {
    j = JSON.parse(stdout);
  } catch {
    fail('inspect-malformed');
  }
  const e = Array.isArray(j) ? j[0] : j;
  if (
    !DOCKER_ID.test(e?.Id ?? '') ||
    !Array.isArray(e?.RootFS?.Layers) ||
    e.RootFS.Layers.length === 0
  )
    fail('inspect-malformed');
  return { id: e.Id, layers: [...e.RootFS.Layers] };
}

/** Evaluate one release-edge binding's complete probe. Returns a list of failure codes (empty = pass). */
export function evaluateBinding(binding, probe, counts, otherBinding) {
  const b = BINDINGS[binding];
  const o = BINDINGS[otherBinding];
  const f = [];
  const r = (u, w) => probe.results[`${u}|${w}`];
  for (const u of ['/healthz/live', '/healthz/ready'])
    if (r(u, 'anon')?.status !== 200) f.push(`health:${u}`);
  if (r('/sign-in', 'anon')?.status !== 200) f.push('sign-in-public');
  const priv = r('/stories', 'right');
  if (priv?.status !== 200 || !priv.body.includes(b.canary))
    f.push('private-marker-missing');
  if (priv && !/no-store/i.test(priv.cacheControl))
    f.push('private-not-no-store');
  const rsc = r('/stories', 'rsc');
  if (rsc?.status !== 200 || !rsc.body.includes(b.canary))
    f.push('rsc-marker-missing');
  for (const w of ['anon', 'wrong']) {
    const x = r('/stories', w);
    if (
      !x ||
      !REDIRECT_STATUS.includes(x.status) ||
      !x.location.includes('/sign-in')
    )
      f.push(`unauthenticated-not-refused:${w}`);
    if (x?.body.includes(b.canary)) f.push(`private-leak:${w}`);
  }
  for (const [k, v] of Object.entries(probe.results))
    if (v.body.includes(o.canary) || v.body.includes(o.tag))
      f.push(`foreign-marker:${k}`);
  if (r('/sign-in', 'anon')?.body.includes(b.canary))
    f.push('public-private-payload');
  for (const w of ['anon', 'wrong', 'right'])
    if (r('/api/web/v1/me', w)?.status !== 404)
      f.push(`direct-me-not-404:${w}`);
  const assetList = Object.values(probe.assets);
  if (assetList.length === 0) f.push('assets-missing');
  if (assetList.some((a) => a.status !== 200)) f.push('asset-fetch-failed');
  // Successful private SSR must have actually reached the upstream: bootstrap and both lists.
  for (const k of ['me', 'stories', 'drafts'])
    if (!(counts[k] >= 1)) f.push(`upstream-count-missing:${k}`);
  if (counts.unexpected !== 0) f.push('unexpected-upstream-path');
  if (counts.delayed !== 0) f.push('unexpected-delayed-upstream');
  return f;
}

/** Invalid binding: live, readiness exactly 503, no private content, no upstream request of any kind. */
export function evaluateInvalid(probe, counts) {
  const f = [];
  const r = (u, w) => probe.results[`${u}|${w}`];
  if (r('/healthz/live', 'anon')?.status !== 200) f.push('not-live');
  if (r('/healthz/ready', 'anon')?.status !== 503) f.push('ready-not-503');
  if (r('/stories', 'right')?.body.includes(BINDINGS.a.canary))
    f.push('private-leak');
  if (totalRequests(counts) !== 0) f.push('upstream-called');
  return f;
}

const CONTROL_EXPECTATIONS = Object.freeze({
  redirect: { lists: false },
  denied: { lists: false },
  unmarked: { lists: false },
  ownerless: { lists: false },
  delay: { lists: true },
});

/**
 * Control upstream: bounded refusal with complete output and no private content. `other` are the counts of the
 * second host (redirect only), which must stay exactly zero.
 */
export function evaluateControl(mode, probe, counts, other) {
  const f = [];
  const r = (u, w) => probe.results[`${u}|${w}`];
  const priv = r('/stories', 'right');
  const exp = CONTROL_EXPECTATIONS[mode];
  if (r('/healthz/live', 'anon')?.status !== 200) f.push('not-live');
  if (!priv || priv.status <= 0) f.push('no-response');
  if (priv?.body.includes(BINDINGS.a.canary)) f.push('private-leak');
  if (priv?.location.includes(BINDINGS.b.alias)) f.push('followed-redirect');
  if (!(counts.me >= 1)) f.push('upstream-not-reached');
  if (!exp.lists && (counts.stories !== 0 || counts.drafts !== 0))
    f.push('lists-after-refused-bootstrap');
  if (mode === 'delay') {
    if (!(counts.delayed >= 1)) f.push('delay-not-exercised');
    if (priv && priv.ms >= TIMEOUTS.request) f.push('refusal-not-bounded');
  } else if (counts.delayed !== 0) f.push('unexpected-delay');
  if (mode === 'redirect') {
    if (!other) f.push('redirect-target-not-observed');
    else if (totalRequests(other) !== 0) f.push('redirect-target-requested');
  }
  return f;
}

const dockerRunner = (deps) => (args, o) =>
  deps.run('docker', args, { timeoutMs: TIMEOUTS.command, ...o });

/** Verify the run label on one resource; null when it cannot be read (uncertain, treated as not owned). */
function labelOf(deps, kind, ref) {
  const field = kind === 'network' ? '.Labels' : '.Config.Labels';
  const r = dockerRunner(deps)([
    kind,
    'inspect',
    '--format',
    `{{index ${field} "${RUN_LABEL_KEY}"}}`,
    ref,
  ]);
  return r.status === 0 ? r.stdout.trim() : null;
}

/** The single container removal path (also used mid-run): label-verified, exit status checked. */
export function removeContainer(deps, runId, id) {
  if (labelOf(deps, 'container', id) !== runId) return 'refused';
  return dockerRunner(deps)(['rm', '-f', id]).status === 0
    ? 'removed'
    : 'failed';
}

/**
 * Remove only exact recorded container IDs and the created network, each after label verification. Anything
 * refused or failed stays in `owned` custody and makes `ok` false; there is no prune and no name-based removal.
 */
export function cleanup(deps, runId, owned, network) {
  const removed = [];
  const refused = [];
  const failed = [];
  for (const id of [...owned.containers]) {
    const s = removeContainer(deps, runId, id);
    if (s === 'removed') {
      removed.push(id);
      owned.containers = owned.containers.filter((c) => c !== id);
    } else (s === 'refused' ? refused : failed).push(id);
  }
  if (owned.network && owned.containers.length === 0) {
    if (labelOf(deps, 'network', network) !== runId) refused.push(network);
    else if (dockerRunner(deps)(['network', 'rm', network]).status !== 0)
      failed.push(network);
    else {
      removed.push(network);
      owned.network = false;
    }
  }
  const custody = [...owned.containers, ...(owned.network ? [network] : [])];
  return {
    removed,
    refused,
    failed,
    custody,
    ok: refused.length === 0 && failed.length === 0 && custody.length === 0,
    label: `${RUN_LABEL_KEY}=${runId}`,
  };
}

/**
 * Orchestrate. deps: { run(cmd,args,{timeoutMs,cwd}) -> {status,stdout,stderr}, sleep(ms), makeTempDir(), readTree(dir),
 * verifyArtifact(nextDir), memAvailableGiB(), runId, canarySeeds, fixtureFile }.
 * An operational failure (exec, parse, readiness, start) is recorded as `fatal:<code>` and the receipt cannot pass.
 */
export async function qualify(deps, opts) {
  if (!opts?.confirmed) fail('confirmation-required');
  const runId = deps.runId;
  ownedLabels(runId);
  const { network, image } = names(runId);
  const canaries = {
    betterAuth: `BA-BUILD-${deps.canarySeeds[0]}`,
    github: `GH-BUILD-${deps.canarySeeds[1]}`,
    runtimeBetterAuth: `BA-RUN-${deps.canarySeeds[2]}`,
    runtimeGithub: `GH-RUN-${deps.canarySeeds[3]}`,
  };
  const secrets = Object.values(canaries);
  const bindingA = BINDINGS.a;
  const bindingB = BINDINGS.b;
  const identifiers = [
    bindingA.cookie,
    bindingB.cookie,
    bindingA.tag,
    bindingB.tag,
    bindingA.canary,
    bindingB.canary,
  ];
  detectorSelfCheck([...secrets, ...identifiers]);
  const run = (cmd, args, o = {}) =>
    deps.run(cmd, args, { timeoutMs: TIMEOUTS.command, ...o });
  const docker = dockerRunner(deps);
  const receipt = {
    runId,
    failures: [],
    bindings: {},
    invalid: [],
    controls: {},
    health: {},
    scans: {},
    pass: false,
  };
  const owned = { containers: [], network: false };
  const diagnostics = [];
  const publicBuffers = [];
  const authorizedBuffers = { a: [], b: [] };
  const mem = () => {
    if (deps.memAvailableGiB() < MIN_MEM_AVAILABLE_GIB) fail('memory-floor');
  };
  let imageId;

  const start = (args) => {
    mem();
    const r = docker(args);
    if (r.status !== 0) fail('container-start-failed');
    const id = r.stdout.trim();
    if (!DOCKER_ID.test(id)) fail('container-id-malformed');
    owned.containers.push(id);
    const inspected = docker(['inspect', '--format', '{{.Image}}', id]);
    if (
      imageId !== undefined &&
      (inspected.status !== 0 || inspected.stdout.trim() !== imageId)
    )
      fail('container-image-mismatch');
    return id;
  };
  const stopOne = (id) => {
    const s = removeContainer(deps, runId, id);
    if (s === 'removed')
      owned.containers = owned.containers.filter((c) => c !== id);
    else receipt.failures.push(`container-${s}`); // stays in custody; final cleanup retries and reports
  };
  const exec = (id, script, code, timeoutMs = TIMEOUTS.ready) => {
    const r = docker(
      ['exec', id, 'node', '--input-type=module', '-e', script],
      { timeoutMs },
    );
    if (r.status !== 0 || String(r.stdout).trim() === '') fail(code);
    return r.stdout;
  };
  const waitFor = (id, script, accept, code) => {
    for (let i = 0; i < Math.ceil(TIMEOUTS.ready / READY_POLL_MS); i += 1) {
      const r = docker(
        ['exec', id, 'node', '--input-type=module', '-e', script],
        { timeoutMs: 5_000 },
      );
      if (r.status === 0 && accept(String(r.stdout))) return;
      deps.sleep(READY_POLL_MS);
    }
    fail(code);
  };
  const liveOk = (out) => {
    try {
      return JSON.parse(out.trim().split('\n').pop()).status === 200;
    } catch {
      return false;
    }
  };
  const countsOk = (out) => {
    try {
      parseFixtureCounts(out);
      return true;
    } catch {
      return false;
    }
  };
  const startFixture = (binding, mode = 'normal', otherHost = '') => {
    const id = start(
      fixtureRunArgv({
        runId,
        imageId,
        network,
        binding,
        mode,
        otherHost,
        fixtureFile: deps.fixtureFile,
      }),
    );
    waitFor(id, countsScript(), countsOk, 'fixture-not-ready');
    return id;
  };
  const startWeb = (namespace, profile) => {
    const id = start(
      webRunArgv({ runId, imageId, network, profile, namespace, canaries }),
    );
    waitFor(
      id,
      statusScript('http://127.0.0.1:3000/healthz/live'),
      liveOk,
      'web-not-live',
    );
    return id;
  };
  const probe = (id, cookie, plan, o) =>
    parseProbeOutput(
      exec(id, probeScript(cookie, plan, o), 'probe-exec-failed'),
      plan,
    );
  const readCounts = (id) =>
    parseFixtureCounts(exec(id, countsScript(), 'counts-exec-failed'));
  const captureLogs = (id, name) => {
    const r = docker(['logs', id]);
    if (r.status !== 0) fail('logs-unreadable');
    diagnostics.push({
      name,
      data: Buffer.from(`${r.stdout}\n${r.stderr ?? ''}`),
    });
  };
  const bufferize = (prefix, results, into) =>
    into.push(
      ...Object.entries(results).map(([k, v]) => ({
        name: `${prefix}:${k}`,
        data: Buffer.from(v.body),
      })),
    );
  /** Authorized positive controls (binding right/rsc) stay separate; everything else must hold no private canary. */
  const sortProbe = (prefix, p, binding) => {
    for (const [k, v] of Object.entries(p.results)) {
      const authorized =
        binding !== undefined && (k.endsWith('|right') || k.endsWith('|rsc'));
      (authorized ? authorizedBuffers[binding] : publicBuffers).push({
        name: `${prefix}:${k}`,
        data: Buffer.from(v.body),
      });
    }
    bufferize(`${prefix}:asset`, p.assets, publicBuffers);
  };

  try {
    const st = run('git', ['status', '--porcelain']);
    if (st.status !== 0 || st.stdout.trim() !== '')
      fail('dirty-or-unreadable-head');
    const head = run('git', ['rev-parse', 'HEAD']);
    if (head.status !== 0) fail('head-unreadable');
    receipt.sourceSha = head.stdout.trim();
    const bi = buildInvocation(runId, canaries);
    mem();
    if (run(bi.cmd, bi.args, { timeoutMs: TIMEOUTS.build }).status !== 0)
      fail('build-failed');
    const before = parseImageInspect(
      docker(['image', 'inspect', image]).stdout,
    );
    receipt.image = before;
    imageId = before.id;

    // Package copy from an owned, never-started container.
    const scratch = deps.makeTempDir();
    const created = docker(['create', ...labelArgs(runId), imageId]);
    const cid = created.stdout.trim();
    if (created.status !== 0 || !DOCKER_ID.test(cid))
      fail('container-id-malformed');
    owned.containers.push(cid);
    for (const p of ['server.js', '.next', 'public']) {
      if (
        docker(['cp', `${cid}:/app/apps/web/${p}`, `${scratch}/${p}`])
          .status !== 0
      )
        fail(`copy-failed:${p}`);
    }
    stopOne(cid);
    deps.verifyArtifact(`${scratch}/.next`);
    const entries = deps.readTree(scratch);
    for (const need of ['server.js'])
      if (!entries.some((e) => e.path === need)) fail('startup-file-missing');
    if (!entries.some((e) => e.path.startsWith('.next/static/')))
      fail('static-missing');
    receipt.treeHash = hashTreeEntries(entries);
    const treeLeaks = scanForCanaries(
      entries
        .filter((e) => e.data)
        .map((e) => ({ name: e.path, data: e.data })),
      [...secrets, ...identifiers],
    );
    if (treeLeaks.length)
      receipt.failures.push(`artifact-canary:${treeLeaks.length}`);

    const net = docker(networkCreateArgv(runId));
    if (net.status !== 0) fail('network-create-failed');
    owned.network = true;

    // Public and local health while the upstream is absent (no fixture exists yet).
    {
      const web = startWeb(bindingA.namespace);
      const local = probe(web, bindingA.cookie, PLANS.health);
      const peer = start(peerRunArgv({ runId, imageId, network }));
      const pub = probe(peer, bindingA.cookie, PLANS.health, {
        host: `${WEB_ALIAS}:3000`,
      });
      const bad = [];
      for (const [name, p] of [
        ['local', local],
        ['public', pub],
      ]) {
        for (const [k, v] of Object.entries(p.results))
          if (v.status !== 200) bad.push(`${name}:${k}`);
        bufferize(`absent-${name}`, p.results, publicBuffers);
      }
      receipt.health = {
        upstreamAbsent: { ok: bad.length === 0, failures: bad },
      };
      receipt.failures.push(...bad.map((x) => `health-absent:${x}`));
      captureLogs(web, 'web-absent-logs');
      stopOne(peer);
      stopOne(web);
    }

    for (const [binding, other] of [
      ['a', 'b'],
      ['b', 'a'],
    ]) {
      const b = BINDINGS[binding];
      const api = startFixture(binding);
      const web = startWeb(b.namespace);
      const p = probe(web, b.cookie, PLANS.full, { assets: true });
      const counts = readCounts(api);
      const failures = evaluateBinding(binding, p, counts, other);
      sortProbe(`binding-${binding}`, p, binding);
      captureLogs(web, `web-${binding}-logs`);
      const inspected = docker(['inspect', '--format', '{{.Image}}', web]);
      if (inspected.status !== 0 || inspected.stdout.trim() !== imageId)
        failures.push('web-image-identity');
      receipt.bindings[binding] = {
        failures,
        counts,
        imageId,
        assets: Object.keys(p.assets).length,
      };
      receipt.failures.push(...failures.map((x) => `${binding}:${x}`));
      stopOne(web);
      stopOne(api);
    }

    // Invalid profiles: live, readiness exactly 503, zero upstream requests of any kind.
    const invalidCases = [
      {
        name: 'wrong-profile',
        profile: 'local-compat',
        namespace: bindingA.namespace,
      },
      { name: 'missing-namespace', namespace: undefined },
      { name: 'malformed-namespace', namespace: 'Not_A_Namespace!' },
      { name: 'foreign-namespace', namespace: FOREIGN_NAMESPACE },
    ];
    for (const c of invalidCases) {
      const api = startFixture('a');
      const web = startWeb(c.namespace, c.profile);
      const p = probe(web, bindingA.cookie, PLANS.invalid);
      const counts = readCounts(api);
      const failures = evaluateInvalid(p, counts);
      sortProbe(`invalid-${c.name}`, p);
      captureLogs(web, `web-invalid-${c.name}-logs`);
      receipt.invalid.push({
        name: c.name,
        ok: failures.length === 0,
        failures,
      });
      receipt.failures.push(...failures.map((x) => `invalid:${c.name}:${x}`));
      stopOne(web);
      stopOne(api);
    }

    // Control upstreams: bounded refusal, no partial private content; redirect target host must stay untouched.
    for (const mode of Object.keys(CONTROL_EXPECTATIONS)) {
      const api = startFixture(
        'a',
        mode,
        mode === 'redirect' ? bindingB.alias : '',
      );
      const target = mode === 'redirect' ? startFixture('b') : undefined;
      const web = startWeb(bindingA.namespace);
      const p = probe(web, bindingA.cookie, PLANS.control);
      const counts = readCounts(api);
      const targetCounts = target ? readCounts(target) : undefined;
      const failures = evaluateControl(mode, p, counts, targetCounts);
      sortProbe(`control-${mode}`, p);
      captureLogs(web, `web-control-${mode}-logs`);
      receipt.controls[mode] = {
        ok: failures.length === 0,
        failures,
        counts,
        ...(targetCounts ? { targetCounts } : {}),
      };
      receipt.failures.push(...failures.map((x) => `control:${mode}:${x}`));
      stopOne(web);
      if (target) stopOne(target);
      stopOne(api);
    }

    // Leak scans. Public/foreign responses, static assets and diagnostics must hold none of the synthetic secret,
    // credential, identifier or private-payload canaries. Authorized positive responses (separate) may carry only
    // their own binding's payload: no secret, cookie, or the other binding's identity.
    const everything = [...secrets, ...identifiers];
    const publicLeaks = scanForCanaries(
      [...publicBuffers, ...diagnostics],
      everything,
    );
    if (publicLeaks.length)
      receipt.failures.push(`public-or-diagnostic-leak:${publicLeaks.length}`);
    const authorizedLeaks = [
      ['a', bindingB],
      ['b', bindingA],
    ].reduce(
      (n, [bd, foreign]) =>
        n +
        scanForCanaries(authorizedBuffers[bd], [
          ...secrets,
          bindingA.cookie,
          bindingB.cookie,
          foreign.canary,
          foreign.tag,
        ]).length,
      0,
    );
    if (authorizedLeaks)
      receipt.failures.push(`authorized-leak:${authorizedLeaks}`);
    receipt.scans = {
      buffers: publicBuffers.length + diagnostics.length,
      authorizedBuffers:
        authorizedBuffers.a.length + authorizedBuffers.b.length,
      publicLeaks: publicLeaks.length,
    };

    const after = parseImageInspect(docker(['image', 'inspect', image]).stdout);
    if (after.id !== before.id || after.layers.join() !== before.layers.join())
      receipt.failures.push('image-identity-changed');
    receipt.completed = true;
  } catch (e) {
    if (!(e instanceof QualificationError)) throw e;
    receipt.failures.push(`fatal:${e.code}`);
  } finally {
    receipt.cleanup = cleanup(deps, runId, owned, network);
  }
  receipt.pass =
    receipt.completed === true &&
    receipt.failures.length === 0 &&
    receipt.cleanup.ok === true;
  return receipt;
}

export function realDeps() {
  return {
    run: (cmd, args, o = {}) => {
      const r = spawnSync(cmd, args, {
        encoding: 'utf8',
        timeout: o.timeoutMs,
        maxBuffer: 64 * 1024 * 1024,
      });
      return {
        status: r.status ?? 1,
        stdout: r.stdout ?? '',
        stderr: r.stderr ?? '',
      };
    },
    sleep: (ms) =>
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
    makeTempDir: () => mkdtempSync(join(tmpdir(), 'e1q-')), // mkdtemp creates mode 0700
    readTree: readTreeEntries,
    verifyArtifact: (dir) => verifyArtifactDir(dir, 'release-edge'),
    memAvailableGiB: () => {
      const m = /MemAvailable:\s+(\d+) kB/.exec(
        readFileSync('/proc/meminfo', 'utf8'),
      );
      return m ? Number(m[1]) / 1024 / 1024 : 0;
    },
    runId: newRunId(),
    canarySeeds: [0, 1, 2, 3].map(() => randomBytes(6).toString('hex')),
    fixtureFile: resolve(
      fileURLToPath(new URL('./web-e1-artifact-fixture.mjs', import.meta.url)),
    ),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const deps = realDeps();
    qualify(deps, opts).then(
      (r) => {
        console.log(JSON.stringify(r, null, 2));
        process.exit(r.pass ? 0 : 1);
      },
      (e) => {
        console.error(
          e instanceof QualificationError
            ? e.message
            : 'web e1 artifact qualification: failed',
        );
        process.exit(2);
      },
    );
  } catch (e) {
    console.error(e instanceof QualificationError ? e.message : 'failed');
    process.exit(2);
  }
}
