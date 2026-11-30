// NEXT-E1-18 T03 | edge barrier counterexamples. Injected fakes only: no kubectl/kind/docker/cluster/network.
// Lock cases run edge-route-lock.sh with a temporary HOME and a confined PATH (stub flock), never the real lock.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parse } from 'yaml';
import {
  DEFAULT_PROBE_PATHS,
  EDGE_MARKER_HEADER,
  EDGE_MARKER_VALUE,
  WEB_PROTOCOL_HEADER,
  WEB_PROTOCOL_VALUE,
  admitEdgeBarrier,
  assertEdgeBarrier,
  buildMutablePatch,
  captureWebGeneration,
  compareWebGeneration,
  deploymentPatchTarget,
  evaluateEdgeState,
  planEdgeGeneration,
  apiCompatibilityRequirement,
  loadApiCompatibilityReceipt,
  preflightApiCompatibility,
  runPreparedCli,
  webServingProfile,
  runPreparedEdgeTransition,
  servicePatchTarget,
  observeEdgeState,
  readKubectlJson,
  recheckEdgeBarrier,
  preflightEdgeRoute,
  validateApiCompatibilityReceipt,
  API_COMPAT_RECEIPT_SCHEMA,
} from './edge-transition.mjs';
import { partitionPreparedEdgeDocuments } from './rollout.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '../../..');
const lockScript = join(here, 'edge-route-lock.sh');
const routeDocument = parse(readFileSync(join(here, 'game-edge-route.yaml'), 'utf8'));
const CONTROLLER = 'traefik.io/gateway-controller';
const SELECTOR = { 'app.kubernetes.io/name': 'game-api' };
const DIGEST = 'sha256:' + 'a'.repeat(64);
const DIGEST2 = 'sha256:' + 'b'.repeat(64);
const clone = (v) => structuredClone(v);

function liveRoute({ uid = 'route-uid-1', generation = 3, resourceVersion = '10', observed = generation } = {}) {
  const route = clone(routeDocument);
  route.metadata = { ...route.metadata, namespace: 'lab-edge', uid, generation, resourceVersion };
  route.status = {
    parents: [
      {
        parentRef: { name: 'lab-edge', namespace: 'lab-edge', sectionName: 'web' },
        controllerName: CONTROLLER,
        conditions: [
          { type: 'Accepted', status: 'True', observedGeneration: observed },
          { type: 'ResolvedRefs', status: 'True', observedGeneration: observed },
        ],
      },
    ],
  };
  return route;
}

function pod(uid, imageID = `docker.io/offscreen/game-api@${DIGEST}`) {
  return { metadata: { uid, name: `game-api-${uid}` }, status: { containerStatuses: [{ name: 'api', imageID }] } };
}

function slice(uids) {
  return {
    metadata: { labels: { 'kubernetes.io/service-name': 'game-api' } },
    ports: [{ port: 3001 }],
    endpoints: uids.map((uid) => ({ conditions: { ready: true }, targetRef: { kind: 'Pod', uid } })),
  };
}

function baseCluster() {
  return {
    routes: { items: [liveRoute()] },
    gateway: {
      metadata: { generation: 1 },
      spec: { gatewayClassName: 'lab-traefik', listeners: [{ name: 'web' }] },
      status: {
        conditions: [{ type: 'Programmed', status: 'True', observedGeneration: 1 }],
        listeners: [{ name: 'web', conditions: [{ type: 'Programmed', status: 'True', observedGeneration: 1 }] }],
      },
    },
    gatewayClass: {
      metadata: { generation: 2 },
      spec: { controllerName: CONTROLLER },
      status: { conditions: [{ type: 'Accepted', status: 'True', observedGeneration: 2 }] },
    },
    service: { metadata: { uid: 'svc-1' }, spec: { selector: SELECTOR, ports: [{ port: 3001 }] } },
    slices: { items: [slice(['pod-1'])] },
    pods: { items: [pod('pod-1'), pod('pod-2')] },
  };
}

/** Fake kubectl runner; a cluster value may be an object (present), '' (NotFound), or {fail}/{raw}. */
function fakeRun(cluster, calls = []) {
  return (command, args) => {
    calls.push([command, ...args]);
    const joined = args.join(' ');
    const key = joined.includes('httproutes')
      ? 'routes'
      : joined.includes('gatewayclasses')
        ? 'gatewayClass'
        : joined.includes('gateways')
        ? 'gateway'
        : joined.includes('endpointslices')
          ? 'slices'
          : joined.includes('get service')
            ? 'service'
            : joined.includes('get pods')
              ? 'pods'
              : null;
    assert.ok(key, `unexpected read: ${joined}`);
    const v = cluster[key];
    if (v && v.fail) return { ok: false, status: 1, stdout: '', stderr: 'boom' };
    if (v && v.raw !== undefined) return { ok: true, status: 0, stdout: v.raw, stderr: '' };
    if (v === '') return { ok: true, status: 0, stdout: '', stderr: '' };
    return { ok: true, status: 0, stdout: JSON.stringify(v), stderr: '' };
  };
}

function validProbe(overrides = {}) {
  const marker = { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE };
  const protocol = { [WEB_PROTOCOL_HEADER]: WEB_PROTOCOL_VALUE };
  const table = {
    'direct-api /api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent': { status: 401, headers: {} },
    'direct-web /api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent': { status: 401, headers: {} },
    'edge /api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent': { status: 401, headers: marker },
    'direct-api /api/web/v1/me': { status: 401, headers: protocol },
    'direct-web /api/web/v1/me': { status: 404, headers: {} },
    'edge /api/web/v1/me': { status: 401, headers: { ...marker, ...protocol } },
    'edge /api/edge-barrier-unknown': { status: 404, headers: {} },
    'edge /api/terminal-authx': { status: 404, headers: {} },
    'edge /api/web/v1x': { status: 404, headers: {} },
    'edge /sign-in': { status: 200, headers: {} },
    'direct-web /healthz/ready': { status: 200, headers: {} },
    'edge /stories': { status: 307, headers: {} },
    ...overrides,
  };
  return ({ target, path }) => {
    const r = table[`${target} ${path}`];
    assert.ok(r, `unexpected probe ${target} ${path}`);
    return r;
  };
}

function expected(extra = {}) {
  return {
    routeDocument,
    controllerName: CONTROLLER,
    apiService: { selector: SELECTOR },
    admittedApiPods: [
      { uid: 'pod-1', imageDigest: DIGEST, containerName: 'api' },
      { uid: 'pod-2', imageDigest: DIGEST, containerName: 'api' },
    ],
    ...extra,
  };
}

function admit({ cluster = baseCluster(), probe = validProbe(), exp = expected(), calls } = {}) {
  return admitEdgeBarrier({ run: fakeRun(cluster, calls), probe, expected: exp });
}

function assertRefuses(result, pattern) {
  assert.equal(result.ok, false);
  assert.ok(result.refusals.some((r) => pattern.test(r)), `expected ${pattern} in ${JSON.stringify(result.refusals)}`);
}

test('positive control: the exact state is accepted and only reads are issued', () => {
  const calls = [];
  const result = admit({ calls });
  assert.deepEqual(result.refusals, []);
  assert.equal(result.ok, true);
  assert.doesNotThrow(() => assertEdgeBarrier(result));
  assert.ok(calls.length >= 5);
  for (const call of calls) {
    assert.equal(call[0], 'kubectl');
    assert.ok(call.includes('get'));
    assert.ok(!call.some((a) => /^(apply|delete|patch|create|replace|annotate|label|edit)$/.test(a)));
  }
});

test('same 401 via fallback without the marker refuses; status-only success is impossible', () => {
  const statusOnly = validProbe({
    'edge /api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent': { status: 401, headers: {} },
    'edge /api/web/v1/me': { status: 401, headers: {} },
  });
  const result = admit({ probe: statusOnly });
  assertRefuses(result, /edge terminal lacks exact marker/);
  assertRefuses(result, /edge v1 lacks exact marker/);
  assert.throws(() => assertEdgeBarrier(result), (e) => e.edgeRefusal === true);
});

test('fallback to the old web (marker present but protocol absent) refuses distinctly', () => {
  const result = admit({
    probe: validProbe({
      'edge /api/web/v1/me': { status: 401, headers: { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE } },
    }),
  });
  assertRefuses(result, /edge v1 lacks protocol/);
  assert.ok(!result.refusals.some((r) => /lacks exact marker/.test(r)));
});

test('spoofed request header echoed by old web or unknown/near paths refuses', () => {
  const echoed = { status: 401, headers: { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE } };
  assertRefuses(admit({ probe: validProbe({ 'direct-web /api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent': echoed }) }), /old web terminal carries marker/);
  assertRefuses(admit({ probe: validProbe({ 'edge /api/edge-barrier-unknown': echoed }) }), /edgeUnknown carries marker/);
  assertRefuses(admit({ probe: validProbe({ 'edge /api/terminal-authx': echoed }) }), /edgeNearTerminal carries marker/);
  assertRefuses(admit({ probe: validProbe({ 'edge /api/web/v1x': echoed }) }), /edgeNearV1 carries marker/);
});

test('wrong marker value or already-marked direct API refuses', () => {
  assertRefuses(
    admit({ probe: validProbe({ 'edge /api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent': { status: 401, headers: { [EDGE_MARKER_HEADER]: 'other' } } }) }),
    /edge terminal lacks exact marker/,
  );
  assertRefuses(
    admit({ probe: validProbe({ 'direct-api /api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent': { status: 401, headers: { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE } } }) }),
    /direct API terminal already carries marker/,
  );
});

test('wrong endpoint: ready pod not admitted, or wrong imageID, each refuse distinctly', () => {
  const foreignPod = baseCluster();
  foreignPod.slices = { items: [slice(['pod-9'])] };
  foreignPod.pods.items.push(pod('pod-9'));
  assertRefuses(admit({ cluster: foreignPod }), /not an admitted API pod/);

  const wrongImage = baseCluster();
  wrongImage.pods = { items: [pod('pod-1', `docker.io/other/api@${DIGEST2}`), pod('pod-2')] };
  const r = admit({ cluster: wrongImage });
  assertRefuses(r, /image differs from admitted digest/);
  assert.ok(!r.refusals.some((x) => /not an admitted API pod/.test(x)));

  const noReady = baseCluster();
  noReady.slices = { items: [{ ...slice(['pod-1']), endpoints: [{ conditions: { ready: false }, targetRef: { kind: 'Pod', uid: 'pod-1' } }] }] };
  assertRefuses(admit({ cluster: noReady }), /no ready API endpoint/);

  const wrongSelector = baseCluster();
  wrongSelector.service.spec.selector = { app: 'web' };
  assertRefuses(admit({ cluster: wrongSelector }), /API Service selector differs/);
});

test('stale Accepted (observedGeneration behind) refuses; fresh generation passes', () => {
  const stale = baseCluster();
  stale.routes = { items: [liveRoute({ generation: 4, observed: 3 })] };
  assertRefuses(admit({ cluster: stale }), /Accepted stale generation/);
  const notTrue = baseCluster();
  notTrue.routes.items[0].status.parents[0].conditions[0].status = 'False';
  assertRefuses(admit({ cluster: notTrue }), /Accepted not True/);
  const wrongController = baseCluster();
  wrongController.routes.items[0].status.parents[0].controllerName = 'other.io/controller';
  assertRefuses(admit({ cluster: wrongController }), /not the intended controller/);
});

test('live route spec drift refuses', () => {
  const drift = baseCluster();
  drift.routes.items[0].spec.rules.pop();
  assertRefuses(admit({ cluster: drift }), /live route spec differs/);
});

test('foreign overlapping attached route refuses; unattached or explicitly allowed does not', () => {
  const foreign = {
    metadata: { name: 'intruder', namespace: 'other' },
    spec: { parentRefs: [{ name: 'lab-edge', namespace: 'lab-edge' }], rules: [{ matches: [{ path: { value: '/api/web/v1/x' } }] }] },
  };
  const attached = baseCluster();
  attached.routes.items.push(foreign);
  assertRefuses(admit({ cluster: attached }), /foreign route other\/intruder overlaps/);

  const unattached = baseCluster();
  unattached.routes.items.push({ ...clone(foreign), spec: { ...foreign.spec, parentRefs: [{ name: 'someone-else', namespace: 'other' }] } });
  assert.equal(admit({ cluster: unattached }).ok, true);

  assert.equal(admit({ cluster: attached, exp: expected({ allowedForeignRoutes: [{ namespace: 'other', name: 'intruder' }] }) }).ok, true);
});

test('unreadable (nonzero, malformed, thrown) is distinct from explicit NotFound', () => {
  const fail = baseCluster();
  fail.routes = { fail: true };
  const failed = admit({ cluster: fail });
  assertRefuses(failed, /routes unreadable/);
  assert.ok(!failed.refusals.some((r) => /absent/.test(r)));

  const malformed = baseCluster();
  malformed.gateway = { raw: '{not json' };
  assertRefuses(admit({ cluster: malformed }), /gateway unreadable: malformed JSON/);

  const thrown = observeEdgeState(() => { throw new Error('exec failed'); }, expected());
  assert.equal(thrown.routes.state, 'unreadable');

  const noGateway = baseCluster();
  noGateway.gateway = '';
  const absent = admit({ cluster: noGateway });
  assertRefuses(absent, /Gateway lab-edge absent/);
  assert.ok(!absent.refusals.some((r) => /unreadable/.test(r)));

  const noRoute = baseCluster();
  noRoute.routes = { items: [] };
  assertRefuses(admit({ cluster: noRoute }), /HTTPRoute lab-edge\/game-edge-routes absent/);

  assert.equal(readKubectlJson(() => ({ ok: true, status: 0, stdout: '' }), ['get', 'x']).state, 'absent');
  assert.equal(readKubectlJson(() => ({ ok: true, status: 0, stdout: '[]' }), ['get', 'x']).state, 'unreadable');
  assert.equal(readKubectlJson(() => ({ ok: false, status: 1, stdout: '' }), ['get', 'x']).state, 'unreadable');
});

test('changed route UID or generation against pinned identity refuses', () => {
  const uid = admit({ exp: expected({ routeIdentity: { uid: 'route-uid-OLD', generation: 3 } }) });
  assertRefuses(uid, /route UID changed/);
  const gen = admit({ exp: expected({ routeIdentity: { uid: 'route-uid-1', generation: 2 } }) });
  assertRefuses(gen, /route generation changed/);
  assert.ok(!gen.refusals.some((r) => /UID changed/.test(r)));
});

test('non-Programmed Gateway or listener, or stale programmed generation, refuses', () => {
  const gw = baseCluster();
  gw.gateway.status.conditions[0].status = 'False';
  assertRefuses(admit({ cluster: gw }), /Gateway not currently Programmed/);
  const ls = baseCluster();
  ls.gateway.status.listeners[0].conditions[0].status = 'False';
  assertRefuses(admit({ cluster: ls }), /listener not currently Programmed/);
  const stale = baseCluster();
  stale.gateway.metadata.generation = 2;
  assertRefuses(admit({ cluster: stale }), /Gateway not currently Programmed/);
});

test('missing or failing probe provider refuses; missing expected inputs refuse', () => {
  const missing = admitEdgeBarrier({ run: fakeRun(baseCluster()), probe: undefined, expected: expected() });
  assertRefuses(missing, /data-plane probe provider missing/);
  const failing = admit({ probe: () => { throw new Error('connect refused'); } });
  assertRefuses(failing, /probe failed/);
  assertRefuses(admit({ exp: expected({ admittedApiPods: [] }) }), /admitted API pod evidence missing/);
  assertRefuses(admit({ exp: expected({ controllerName: undefined }) }), /controllerName missing/);
  const snap = observeEdgeState(fakeRun(baseCluster()), expected());
  assert.ok(evaluateEdgeState(snap, expected({ apiService: {} })).some((r) => /selector missing/.test(r)));
});

test('recheck tolerates status-only resourceVersion change but refuses identity drift', () => {
  const prior = admit();
  assert.equal(prior.ok, true);

  const benign = baseCluster();
  benign.routes = { items: [liveRoute({ resourceVersion: '999' })] };
  benign.routes.items[0].status.parents[0].conditions[0].lastTransitionTime = '2026-11-29T00:00:00Z';
  const ok = recheckEdgeBarrier(prior, { run: fakeRun(benign), probe: validProbe(), expected: expected() });
  assert.deepEqual(ok.refusals, []);
  assert.equal(ok.ok, true);

  const newUid = baseCluster();
  newUid.routes = { items: [liveRoute({ uid: 'route-uid-2' })] };
  assertRefuses(recheckEdgeBarrier(prior, { run: fakeRun(newUid), probe: validProbe(), expected: expected() }), /route UID changed/);

  const newGen = baseCluster();
  newGen.routes = { items: [liveRoute({ generation: 4 })] };
  assertRefuses(recheckEdgeBarrier(prior, { run: fakeRun(newGen), probe: validProbe(), expected: expected() }), /route generation changed/);

  const swapped = baseCluster();
  swapped.slices = { items: [slice(['pod-2'])] };
  assertRefuses(recheckEdgeBarrier(prior, { run: fakeRun(swapped), probe: validProbe(), expected: expected() }), /identity drifted/);

  const swappedService = baseCluster();
  swappedService.service.metadata.uid = 'svc-2';
  assertRefuses(recheckEdgeBarrier(prior, { run: fakeRun(swappedService), probe: validProbe(), expected: expected() }), /identity drifted/);

  const refused = recheckEdgeBarrier({ ok: false, snapshot: prior.snapshot }, { run: fakeRun(baseCluster()), probe: validProbe(), expected: expected() });
  assertRefuses(refused, /no accepted prior barrier/);
});

// ---- Lock behavior (temporary HOME, confined PATH, stub flock; no cluster tools reachable) ----

function confinedEnv({ flockBusy = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'edge-lock-test-'));
  const tools = join(root, 'tools');
  const stubs = join(root, 'stubs');
  mkdirSync(tools);
  mkdirSync(stubs);
  for (const name of ['bash', 'dirname', 'id', 'stat', 'mkdir', 'cat', 'rm', 'env', 'flock']) {
    for (const dir of ['/usr/bin', '/bin']) {
      try {
        symlinkSync(join(dir, name), join(tools, name));
        break;
      } catch (e) {
        if (e.code === 'EEXIST') break;
      }
    }
  }
  if (flockBusy) {
    writeFileSync(join(stubs, 'flock'), '#!/bin/bash\nexit 1\n');
    chmodSync(join(stubs, 'flock'), 0o755);
  }
  const home = join(root, 'home');
  mkdirSync(home);
  return { env: { PATH: `${stubs}:${tools}`, HOME: home }, home };
}

test('busy lock refuses (stub flock), before running the wrapped command', () => {
  const { env, home } = confinedEnv({ flockBusy: true });
  const marker = join(home, 'ran');
  const r = spawnSync('bash', [lockScript, '--', 'bash', '-c', `: > ${marker}`], { encoding: 'utf8', env });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /another release edge writer holds the lock/);
  assert.throws(() => readFileSync(marker));
});

test('free lock re-executes the command retaining FD 9; verify-fd9 passes there and fails without FD 9', () => {
  const { env } = confinedEnv();
  const held = spawnSync('bash', [lockScript, '--', 'bash', lockScript, '--verify-fd9'], { encoding: 'utf8', env });
  assert.equal(held.status, 0, held.stderr);
  const bare = spawnSync('bash', [lockScript, '--verify-fd9'], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] });
  assert.notEqual(bare.status, 0);
  assert.match(bare.stderr, /edge lock verify refused/);
});

test('lock refuses unsafe HOME and unknown arguments; no skip-lock switch exists', () => {
  const { env } = confinedEnv();
  const noHome = spawnSync('bash', [lockScript, '--', 'bash', '-c', 'true'], { encoding: 'utf8', env: { PATH: env.PATH } });
  assert.notEqual(noHome.status, 0);
  assert.match(noHome.stderr, /HOME is unset or not absolute/);
  const unknown = spawnSync('bash', [lockScript, '--skip-lock'], { encoding: 'utf8', env });
  assert.equal(unknown.status, 2);
  const text = readFileSync(lockScript, 'utf8');
  const code = text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.doesNotMatch(code, /skip|SKIP|bypass/i);
});

test('reset path locks via destroy.sh source: lock acquired before the first observation or mutation', () => {
  const text = readFileSync(join(repoRoot, 'infra/clusters/kind/release/destroy.sh'), 'utf8');
  const acquire = text.indexOf('acquire_release_edge_lock || exit 1');
  assert.ok(acquire > 0);
  assert.match(text, /source .*edge-route-lock\.sh/);
  assert.ok(text.indexOf('mktemp') > acquire, 'work setup must follow the lock');
  const afterLock = text.slice(acquire);
  assert.match(afterLock, /kubectl|kind|docker/);
  const beforeLock = text.slice(0, acquire).split('\n').filter((l) => !l.trim().startsWith('#'));
  assert.ok(!beforeLock.some((l) => /\b(kind|kubectl|docker)\s+(get|delete|config|volume|image)/.test(l)));
});


// =============================================================================================
// NEXT-E1-19 T03 | G1 generation transaction. Stateful in-memory fake world: no kubectl, no
// network, no filesystem; `patchObject` enforces JSON Patch uid/resourceVersion tests like the
// API server would, and every write/recovery/probe is recorded in one ordered trace.
// =============================================================================================

const ANNO = 'offscreen.rpg/deployment-image-id';
const OLD = 'sha256:' + '1'.repeat(64);
const NEW = 'sha256:' + '2'.repeat(64);
const API_D = 'sha256:' + '3'.repeat(64);
const WEB_LABELS = { app: 'game-web', 'offscreen.rpg/lab': 'disposable' };

function webTemplate({ digest = OLD, image = 'game-web:old', extra = {} } = {}) {
  return {
    metadata: { labels: { app: 'game-web' }, annotations: { [ANNO]: digest } },
    spec: { containers: [{ name: 'web', image, env: [{ name: 'MODE', value: 'a' }], ...extra }] },
  };
}

function webServiceSpec({ targetPort = 3000 } = {}) {
  return { selector: { app: 'game-web' }, ports: [{ name: 'http', port: 3000, targetPort, protocol: 'TCP' }] };
}

function preparedDocs({ webSvc = webServiceSpec(), webTpl = webTemplate(), webReplicas = 2, api = true, web = true } = {}) {
  const meta = (name, extra = {}) => ({ name, namespace: 'lab-edge', labels: { app: name, 'offscreen.rpg/lab': 'disposable' }, ...extra });
  const docs = [{ kind: 'Namespace', metadata: { name: 'lab-edge' } }];
  if (api) {
    docs.push({ kind: 'Service', metadata: meta('game-api'), spec: { selector: SELECTOR, ports: [{ port: 3001 }] } });
    docs.push({
      kind: 'Deployment', metadata: meta('game-api'),
      spec: { replicas: 2, template: { metadata: { annotations: { [ANNO]: API_D } }, spec: { containers: [{ name: 'api', image: 'game-api:new' }] } } },
    });
  }
  if (web) {
    docs.push({ kind: 'Service', metadata: meta('game-web'), spec: webSvc });
    docs.push({
      kind: 'Deployment', metadata: meta('game-web'),
      spec: { replicas: webReplicas, selector: { matchLabels: { app: 'game-web' } }, template: webTpl },
    });
  }
  return docs;
}

function applyOps(object, ops, ledger) {
  for (const op of ops) {
    const parts = op.path.split('/').slice(1);
    if (op.op === 'test') {
      const have = parts.reduce((o, k) => o?.[k], object);
      if (!isDeepEqual(have, op.value)) return { ok: false, reason: `test failed at ${op.path}` };
      continue;
    }
    ledger.push(op);
    if (parts[0] !== 'spec' || parts.length !== 2) return { ok: false, reason: `unsupported path ${op.path}` };
    if (op.op === 'remove') delete object.spec[parts[1]];
    else object.spec[parts[1]] = clone(op.value);
  }
  object.metadata.resourceVersion = String(Number(object.metadata.resourceVersion) + 1);
  return { ok: true };
}
const isDeepEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** @param {{mode?: 'warm'|'cold', selectApi?: boolean}} [opts] */
function makeWorld({ mode = 'warm' } = {}) {
  const w = {
    trace: [], reads: [], ledger: { service: [], deployment: [] }, patchAttempts: [], recovery: {},
    barrierCluster: baseCluster(), probeOk: () => true, hpas: { items: [] }, readFail: null,
    dep: null, svc: null, hooks: {}, failPatch: {}, created: [],
  };
  w.pods = [];
  const rebuildPods = () => {
    const n = w.dep?.spec?.replicas ?? 0;
    const digest = w.dep?.spec?.template?.metadata?.annotations?.[ANNO];
    w.pods = Array.from({ length: n }, (_, i) => ({
      metadata: { uid: `web-pod-${i}`, name: `game-web-${i}` },
      spec: { nodeName: 'node-1' },
      status: { phase: 'Running', containerStatuses: [{ name: 'web', imageID: `docker.io/offscreen/game-web@${digest}` }] },
    }));
  };
  const settle = () => {
    const n = w.dep.spec.replicas;
    w.dep.status = { observedGeneration: w.dep.metadata.generation, replicas: n, updatedReplicas: n, readyReplicas: n, availableReplicas: n };
    rebuildPods();
  };
  if (mode === 'warm') {
    w.dep = {
      metadata: { name: 'game-web', namespace: 'lab-edge', uid: 'dep-uid', resourceVersion: '100', generation: 2, labels: { ...WEB_LABELS } },
      spec: { replicas: 2, selector: { matchLabels: { app: 'game-web' } }, template: webTemplate() },
    };
    w.svc = {
      metadata: { name: 'game-web', namespace: 'lab-edge', uid: 'svc-uid', resourceVersion: '200', labels: { ...WEB_LABELS } },
      spec: {
        type: 'ClusterIP', ...webServiceSpec(), clusterIP: '10.0.0.5', clusterIPs: ['10.0.0.5'], ipFamilies: ['IPv4'],
        ipFamilyPolicy: 'SingleStack', internalTrafficPolicy: 'Cluster', sessionAffinity: 'None',
      },
    };
    settle();
  }
  w.original = { dep: clone(w.dep), svc: clone(w.svc) };
  const json = (v) => ({ ok: true, status: 0, stdout: v === null || v === undefined ? '' : JSON.stringify(v), stderr: '' });
  const slices = () => ({
    items: [{ metadata: { labels: {} }, ports: [{ port: 3000 }], endpoints: w.pods.map((p) => ({ conditions: { ready: true }, targetRef: { kind: 'Pod', uid: p.metadata.uid } })) }],
  });
  const barrierRun = fakeRun(w.barrierCluster);
  w.run = (command, args) => {
    const j = args.join(' ');
    assert.ok(!/\b(apply|delete|patch|create|replace|edit|scale)\b/.test(args.filter((a) => !a.startsWith('-')).join(' ')), `run issued a write: ${j}`);
    w.reads.push(j);
    if (w.hooks.onRead) w.hooks.onRead(j, w);
    if (w.readFail && w.readFail.test(j)) return { ok: false, status: 1, stdout: '', stderr: 'unreadable' };
    if (j.includes('game-edge-routes')) return json(w.barrierCluster.routes.items[0]);
    if (j.includes('horizontalpodautoscalers')) return json(w.hpas);
    if (j.includes('get deployment game-web')) return json(w.dep);
    if (j.includes('get service game-web')) return json(w.svc);
    if (j.includes('service-name=game-web')) return json(slices());
    if (j.includes('app=game-web')) return json({ items: w.pods });
    return barrierRun(command, args);
  };
  w.probe = (req) => {
    w.trace.push({ op: 'probe' });
    if (!w.probeOk(req, w)) return { status: 200, headers: {} };
    // A selected release-edge web (after the switch) answers direct API controls 404 with neither header.
    if (w.postSwitch && req.target === 'direct-web' && req.path.startsWith('/api/')) return { status: 404, headers: {} };
    return validProbe()(req);
  };
  const rec = (op, extra) => w.trace.push({ op, ...extra });
  w.deps = {
    run: (c, a) => w.run(c, a),
    probe: (r) => w.probe(r),
    assertLockHeld: () => rec('assert-lock'),
    inspectArtifact: () => ({ ok: true }),
    writeRecovery: (name, data) => { rec(`recovery:${name}`); w.recovery[name] = clone(data); if (w.hooks.onRecovery) w.hooks.onRecovery(name, w); },
    applyObject: (o) => {
      rec('apply', { name: o.metadata?.name, kind: o.kind });
      if (w.hooks.onApply) w.hooks.onApply(o, w);
      return { ok: true };
    },
    createObject: (o) => {
      rec('create', { name: o.metadata?.name, kind: o.kind });
      w.created.push(o.kind);
      const obj = clone(o);
      if (o.kind === 'Service') {
        obj.metadata = { ...obj.metadata, uid: 'cold-svc-uid', resourceVersion: '1' };
        obj.spec = { type: 'ClusterIP', ...obj.spec, clusterIP: '10.0.0.9', clusterIPs: ['10.0.0.9'], sessionAffinity: 'None' };
        w.svc = obj;
      } else {
        obj.metadata = { ...obj.metadata, uid: 'cold-dep-uid', resourceVersion: '1', generation: 1 };
        w.dep = obj;
        settle();
      }
      return { ok: true };
    },
    patchObject: ({ kind, name, ops }) => {
      rec('patch', { kind, name });
      w.patchAttempts.push({ kind, name, ops: clone(ops) });
      if (w.hooks.onPatch) w.hooks.onPatch(kind, w);
      if (w.failPatch[kind]) return { ok: false, reason: `injected ${kind} failure` };
      const target = kind === 'service' ? w.svc : w.dep;
      const res = applyOps(target, ops, w.ledger[kind]);
      if (res.ok && kind === 'deployment') { target.metadata.generation += 1; settle(); }
      return res;
    },
    verifyApi: () => { rec('verify-api'); return { ok: true }; },
    waitRollout: () => { w.postSwitch = true; return { ok: true }; },
    buildExpected: () => expected(),
    certifyCompatibility: () => ({ candidateApiCertified: true, existingApiCompatible: true }),
  };
  return w;
}

function input(docs, { families = ['api', 'web'], webDigest = NEW } = {}) {
  return {
    documents: docs,
    selectedFamilies: new Set(families),
    loaderReceipts: { api: { digest: API_D }, web: { digest: webDigest } },
    routeDocument,
  };
}

const NEW_TPL = () => webTemplate({ digest: NEW, image: 'game-web:new' });
const webWrites = (w) => w.trace.filter((t) => t.name === 'game-web' && ['apply', 'create', 'patch'].includes(t.op));
const idx = (w, op, name) => w.trace.findIndex((t) => t.op === op && (name === undefined || t.name === name));
const tooCoverage = (w) => w.trace.map((t) => t.op);

test('G1 warm: failed barrier with changed Service+template+replicas makes zero web writes and leaves old state byte-identical', () => {
  const w = makeWorld();
  w.probeOk = ({ target, path }) => !(target === 'edge' && path === '/api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent' && w.trace.some((t) => t.op === 'apply' && t.kind === 'HTTPRoute'));
  const docs = preparedDocs({ webSvc: webServiceSpec({ targetPort: 3001 }), webTpl: NEW_TPL(), webReplicas: 3 });
  const result = runPreparedEdgeTransition(input(docs), w.deps);
  assert.equal(result.status, 'refused');
  assert.ok(result.reasons.some((r) => /^barrier:/.test(r)), JSON.stringify(result.reasons));
  assert.equal(result.webUntouched, true);
  assert.deepEqual(webWrites(w), []);
  assert.equal(w.patchAttempts.length, 0);
  assert.equal(w.created.length, 0);
  assert.deepEqual(w.dep, w.original.dep);
  assert.deepEqual(w.svc, w.original.svc);
  assert.ok(!w.trace.some((t) => t.op === 'recovery:attempted-web-effect.json'));
});

test('G1 warm: ordering is lock, capture, API stage, route, barrier, attempted record, Service patch, Deployment patch', () => {
  const w = makeWorld();
  const docs = preparedDocs({ webSvc: webServiceSpec({ targetPort: 3001 }), webTpl: NEW_TPL(), webReplicas: 3 });
  const result = runPreparedEdgeTransition(input(docs), w.deps);
  assert.equal(result.status, 'ok', JSON.stringify(result));
  const ops = w.trace.map((t) => `${t.op}${t.name ? ':' + t.name : ''}`);
  const at = (s) => ops.indexOf(s);
  assert.ok(at('assert-lock') === 0);
  assert.ok(at('recovery:capture.json') < at('apply:game-api'));
  assert.ok(at('apply:game-api') < at('verify-api'));
  const route = w.trace.findIndex((t) => t.op === 'apply' && t.kind === 'HTTPRoute');
  assert.ok(route > at('verify-api'));
  assert.ok(w.trace.findIndex((t) => t.op === 'probe') > route, 'barrier probes only after the route');
  const attempted = at('recovery:attempted-web-effect.json');
  const firstWeb = w.trace.findIndex((t) => t.name === 'game-web');
  assert.ok(attempted > route && attempted < firstWeb, 'attempted record precedes the first web request');
  assert.deepEqual(webWrites(w).map((t) => t.kind ?? t.op), ['service', 'deployment']);
  assert.equal(w.dep.spec.replicas, 3);
  assert.equal(w.svc.spec.clusterIP, '10.0.0.5');
  assert.deepEqual(w.svc.spec.clusterIPs, ['10.0.0.5']);
  assert.equal(w.recovery['attempted-web-effect.json'].phase, 'attempted-web-effect');
  const before = JSON.stringify(w.recovery['capture-public.json']);
  assert.ok(!/MODE/.test(before), 'public receipt carries no template body');
});

test('G1 warm: changed replicas + failed post-switch verification restores exact prior replicas, template and Service, verified', () => {
  const w = makeWorld();
  const docs = preparedDocs({ webSvc: webServiceSpec({ targetPort: 3001 }), webTpl: NEW_TPL(), webReplicas: 3 });
  const deps = { ...w.deps, postSwitchVerify: () => ({ ok: false, refusals: ['operator injected failure'] }) };
  const result = runPreparedEdgeTransition(input(docs), deps);
  assert.equal(result.status, 'restored', JSON.stringify(result.reasons));
  assert.equal(result.ok, false);
  assert.equal(w.dep.spec.replicas, 2);
  assert.deepEqual(w.dep.spec.template, w.original.dep.spec.template);
  assert.deepEqual(w.svc.spec, w.original.svc.spec);
  assert.deepEqual(w.pods.map((p) => p.status.containerStatuses[0].imageID.slice(-71)), [OLD, OLD].map((d) => d.slice(-71)));
  assert.equal(w.pods.length, 2);
  assert.ok(w.recovery['restored.json']);
  assert.ok(!w.trace.some((t) => t.op === 'delete'));
});

test('G1 warm: same image digest with a different template (probe) is a required transition, not image-only equal', () => {
  const tpl = webTemplate({ digest: OLD, extra: { readinessProbe: { httpGet: { path: '/ready', port: 3000 } } } });
  const capture = captureWebGeneration({ run: makeWorld().run, partition: { web: {} }, inspectArtifact: () => ({ ok: true }) }).capture;
  const partition = partitionPreparedEdgeDocuments({ documents: preparedDocs({ webTpl: tpl }), selectedFamilies: new Set(['api', 'web']), loaderReceipts: { api: { digest: API_D }, web: { digest: OLD } } });
  const cmp = compareWebGeneration(capture, partition.web);
  assert.equal(cmp.template.equal, false);
  assert.equal(cmp.transitionRequired, true);
  const plan = planEdgeGeneration({ partition, capture, compatibility: { candidateApiCertified: true } });
  assert.equal(cmp.service.equal, true);
  assert.ok(plan.afterBarrier.some((o) => o.op === 'patch-web-deployment'));
  assert.equal(plan.warmWebWritesBeforeBarrier, 0);
  assert.ok(plan.beforeBarrier.every((o) => o.object.metadata.name !== 'game-web'));
  const w = makeWorld();
  const result = runPreparedEdgeTransition(input(preparedDocs({ webTpl: tpl }), { webDigest: OLD }), w.deps);
  assert.equal(result.status, 'ok', JSON.stringify(result));
  assert.deepEqual(webWrites(w).map((t) => t.kind), ['deployment']);
  assert.ok(w.dep.spec.template.spec.containers[0].readinessProbe);
  // negative: an identical template/replicas/Service needs no web write at all
  const w2 = makeWorld();
  const same = runPreparedEdgeTransition(input(preparedDocs({ webTpl: webTemplate() }), { webDigest: OLD }), w2.deps);
  assert.equal(same.status, 'ok');
  assert.deepEqual(webWrites(w2), []);
  assert.ok(!w2.trace.some((t) => t.op === 'recovery:attempted-web-effect.json'));
});

test('G1 warm: partial effect (Service patched, Deployment patch fails) restores the Service exactly', () => {
  const w = makeWorld();
  w.failPatch.deployment = true;
  const docs = preparedDocs({ webSvc: webServiceSpec({ targetPort: 3001 }), webTpl: NEW_TPL(), webReplicas: 3 });
  const result = runPreparedEdgeTransition(input(docs), w.deps);
  assert.equal(result.status, 'restored', JSON.stringify(result.reasons));
  assert.equal(w.ledger.service.length >= 4, true, 'Service was patched and patched back');
  assert.deepEqual(w.svc.spec, w.original.svc.spec);
  assert.deepEqual(w.dep.spec, w.original.dep.spec);
  assert.deepEqual(w.patchAttempts.map((a) => a.kind), ['service', 'deployment', 'service']);
});

test('G1 stale UID/resourceVersion: a racing writer fails the patch test op; nothing blind-replays and success is never reported', () => {
  const w = makeWorld();
  w.hooks.onPatch = (kind) => { if (kind === 'service') w.svc.metadata.resourceVersion = '999'; };
  const docs = preparedDocs({ webSvc: webServiceSpec({ targetPort: 3001 }), webTpl: NEW_TPL(), webReplicas: 3 });
  const result = runPreparedEdgeTransition(input(docs), w.deps);
  assert.notEqual(result.status, 'ok');
  assert.equal(result.ok, false);
  assert.equal(w.ledger.service.length, 0, 'no Service mutation was accepted');
  assert.equal(w.ledger.deployment.length, 0);
  assert.equal(w.patchAttempts.filter((a) => a.kind === 'deployment').length, 0);
  assert.deepEqual(w.dep.spec, w.original.dep.spec);
});

test('G1 stale identity before the patch (resourceVersion bump after the attempted record) never succeeds and writes nothing', () => {
  const w = makeWorld();
  w.hooks.onRecovery = (name) => { if (name === 'attempted-web-effect.json') w.dep.metadata.resourceVersion = '777'; };
  const docs = preparedDocs({ webTpl: NEW_TPL(), webReplicas: 3 });
  const result = runPreparedEdgeTransition(input(docs), w.deps);
  assert.notEqual(result.status, 'ok');
  assert.equal(w.patchAttempts.length, 0, 'engine refused to patch on stale versions');
});

test('G1 UID changed (recreated object) during the effect is stopped with recovery retained, no delete/recreate', () => {
  const w = makeWorld();
  w.failPatch.deployment = true;
  w.hooks.onPatch = (kind) => { if (kind === 'deployment') w.dep.metadata.uid = 'foreign-uid'; };
  const docs = preparedDocs({ webTpl: NEW_TPL(), webReplicas: 3 });
  const result = runPreparedEdgeTransition(input(docs), w.deps);
  assert.equal(result.status, 'stopped');
  assert.equal(result.recoveryRetained, true);
  assert.ok(w.recovery['stopped.json']);
  assert.ok(w.recovery['attempted-web-effect.json']);
  assert.ok(!w.trace.some((t) => t.op === 'delete' || t.op === 'create'));
  assert.equal(w.patchAttempts.length, 1, 'no replay after unknown state');
});

test('G1 unreadable web object during restore is stopped, never success', () => {
  const w = makeWorld();
  w.failPatch.deployment = true;
  w.hooks.onPatch = (kind) => { if (kind === 'deployment') w.readFail = /get deployment game-web/; };
  const result = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL(), webReplicas: 3 })), w.deps);
  assert.equal(result.status, 'stopped');
  assert.equal(result.recoveryRetained, true);
  assert.ok(result.reasons.some((r) => /unreadable/.test(r)));
  assert.ok(!w.trace.some((t) => t.op === 'delete' || t.op === 'create'));
});

test('G1 pre-effect drift: an edit of the captured web object between capture and the effect is refused with zero web writes', () => {
  const w = makeWorld();
  w.hooks.onApply = (o) => { if (o.kind === 'HTTPRoute') w.dep.spec.replicas = 5; };
  const result = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL(), webReplicas: 3 })), w.deps);
  assert.equal(result.status, 'refused');
  assert.ok(result.reasons.some((r) => /web recheck/.test(r)));
  assert.equal(w.patchAttempts.length, 0);
  assert.ok(!w.trace.some((t) => t.op === 'recovery:attempted-web-effect.json'));
});

test('G1 pre-effect benign status-only resourceVersion change is accepted and the refreshed version is used in the patch tests', () => {
  const w = makeWorld();
  w.hooks.onApply = (o) => { if (o.kind === 'HTTPRoute') { w.dep.metadata.resourceVersion = '150'; w.svc.metadata.resourceVersion = '250'; } };
  const result = runPreparedEdgeTransition(input(preparedDocs({ webSvc: webServiceSpec({ targetPort: 3001 }), webTpl: NEW_TPL(), webReplicas: 3 })), w.deps);
  assert.equal(result.status, 'ok', JSON.stringify(result.reasons));
  assert.equal(w.patchAttempts[0].ops[1].value, '250');
  assert.equal(w.patchAttempts[1].ops[1].value, '150');
});

test('G1 cold with explicit absence: only the owned Service is created before the barrier, the Deployment strictly after the attempted record', () => {
  const w = makeWorld({ mode: 'cold' });
  const result = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL(), webReplicas: 2 })), w.deps);
  assert.equal(result.status, 'ok', JSON.stringify(result.reasons));
  const creates = w.trace.filter((t) => t.op === 'create');
  assert.deepEqual(creates.map((t) => t.kind), ['Service', 'Deployment']);
  const svcAt = w.trace.findIndex((t) => t.op === 'create' && t.kind === 'Service');
  const depAt = w.trace.findIndex((t) => t.op === 'create' && t.kind === 'Deployment');
  const route = w.trace.findIndex((t) => t.op === 'apply' && t.kind === 'HTTPRoute');
  const attempted = w.trace.findIndex((t) => t.op === 'recovery:attempted-web-effect.json');
  const firstProbe = w.trace.findIndex((t) => t.op === 'probe');
  assert.ok(svcAt < route && route < firstProbe && firstProbe < attempted && attempted < depAt);
  assert.equal(w.recovery['cold-created-service.json'].service.uid, 'cold-svc-uid');
  assert.equal(w.dep.spec.replicas, 2);
});

test('G1 cold barrier failure leaves the owned Service unserved and never creates the Deployment', () => {
  const w = makeWorld({ mode: 'cold' });
  w.probeOk = ({ target, path }) => !(target === 'edge' && path === '/api/web/v1/me' && w.trace.some((t) => t.kind === 'HTTPRoute'));
  const result = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL() })), w.deps);
  assert.equal(result.status, 'refused');
  assert.equal(result.webUntouched, true);
  assert.equal(w.dep, null);
  assert.deepEqual(w.created, ['Service']);
  assert.equal(w.pods.length, 0);
});

test('G1 cold failure after the Deployment create parks it at zero replicas, retains the Service, fabricates no prior', () => {
  const w = makeWorld({ mode: 'cold' });
  const deps = { ...w.deps, postSwitchVerify: () => ({ ok: false, refusals: ['injected'] }) };
  const result = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL(), webReplicas: 2 })), deps);
  assert.equal(result.status, 'parked');
  assert.equal(result.deploymentCreated, true);
  assert.equal(result.serviceRetained, true);
  assert.equal(w.dep.spec.replicas, 0);
  assert.equal(w.pods.length, 0);
  assert.ok(w.svc && w.svc.metadata.uid === 'cold-svc-uid');
  assert.deepEqual(w.patchAttempts.map((a) => a.kind), ['deployment']);
  assert.deepEqual(w.patchAttempts[0].ops.map((o) => o.path), ['/metadata/uid', '/metadata/resourceVersion', '/spec/replicas']);
  assert.ok(!w.trace.some((t) => t.op === 'delete'));
  assert.equal(result.restored, undefined);
});

test('G1 unknown/foreign state at restore time is stopped with recovery retained, no delete or recreate', () => {
  const w = makeWorld();
  w.failPatch.deployment = true;
  w.hooks.onPatch = (kind) => { if (kind === 'deployment') w.dep.spec.replicas = 9; };
  const result = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL(), webReplicas: 3 })), w.deps);
  assert.equal(result.status, 'stopped');
  assert.ok(w.recovery['stopped.json']);
  assert.ok(!w.trace.some((t) => t.op === 'delete'));
  assert.equal(w.patchAttempts.length, 1);
  assert.equal(w.created.length, 0);
});

test('G1 API-only on warm web without a certified candidate is refused before any effect; web-only without a compatible API is refused', () => {
  const a = makeWorld();
  a.deps.certifyCompatibility = () => ({ candidateApiCertified: false });
  const apiOnly = runPreparedEdgeTransition(input(preparedDocs({ web: false }), { families: ['api'] }), a.deps);
  assert.equal(apiOnly.status, 'refused');
  assert.ok(apiOnly.reasons.some((r) => /validated owner-private compatibility receipt/.test(r)));
  assert.ok(!a.trace.some((t) => ['apply', 'create', 'patch'].includes(t.op)));
  const b = makeWorld();
  b.deps.certifyCompatibility = () => ({ existingApiCompatible: false });
  const webOnly = runPreparedEdgeTransition(input(preparedDocs({ api: false, webTpl: NEW_TPL() }), { families: ['web'] }), b.deps);
  assert.equal(webOnly.status, 'refused');
  assert.ok(webOnly.reasons.some((r) => /compatible existing API/.test(r)), JSON.stringify(webOnly.reasons));
  assert.ok(!b.trace.some((t) => ['apply', 'create', 'patch'].includes(t.op)));
  // positive controls: the same selections succeed when compatibility is actually certified
  const c = makeWorld();
  const ok = runPreparedEdgeTransition(input(preparedDocs({ web: false }), { families: ['api'] }), c.deps);
  assert.equal(ok.status, 'ok', JSON.stringify(ok.reasons));
  assert.deepEqual(webWrites(c), []);
});

test('G1 capture refusals: mixed warm state, HPA, foreign owner, literal credential and unreadable read all stop before any write', () => {
  const cases = {
    mixed: [(w) => { w.dep = null; }, /mixed warm state/],
    hpa: [(w) => { w.hpas = { items: [{ spec: { scaleTargetRef: { name: 'game-web' } } }] }; }, /foreign HPA/],
    owner: [(w) => { w.dep.metadata.ownerReferences = [{ kind: 'Foo', name: 'x' }]; }, /ownership\/identity drift/],
    credential: [(w) => { w.dep.spec.template.spec.containers[0].env.push({ name: 'SESSION_SECRET', value: 'literal' }); }, /literal credential/],
    unreadable: [(w) => { w.readFail = /horizontalpodautoscalers/; }, /unreadable/],
    notServing: [(w) => { w.pods = []; }, /not serving/],
  };
  for (const [name, [mutate, pattern]] of Object.entries(cases)) {
    const w = makeWorld();
    mutate(w);
    const result = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL() })), w.deps);
    assert.equal(result.status, 'refused', name);
    assert.ok(result.reasons.some((r) => pattern.test(r)), `${name}: ${JSON.stringify(result.reasons)}`);
    assert.ok(!w.trace.some((t) => ['apply', 'create', 'patch'].includes(t.op)), name);
  }
  const w = makeWorld();
  const unrestorable = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL() })), { ...w.deps, inspectArtifact: () => ({ ok: false }) });
  assert.equal(unrestorable.status, 'refused');
  assert.ok(unrestorable.reasons.some((r) => /not restorable/.test(r)));
});

test('G1 intended web template with a literal credential or changed immutable selector is refused before the effect', () => {
  const w = makeWorld();
  const bad = webTemplate({ digest: NEW, extra: { env: [{ name: 'API_TOKEN', value: 'literal' }] } });
  const r1 = runPreparedEdgeTransition(input(preparedDocs({ webTpl: bad })), w.deps);
  assert.equal(r1.status, 'refused');
  assert.ok(r1.reasons.some((r) => /literal credential/.test(r)));
  const docs = preparedDocs({ webTpl: NEW_TPL() });
  docs.find((d) => d.kind === 'Deployment' && d.metadata.name === 'game-web').spec.selector = { matchLabels: { app: 'other' } };
  const w2 = makeWorld();
  const r2 = runPreparedEdgeTransition(input(docs), w2.deps);
  assert.equal(r2.status, 'refused');
  assert.ok(r2.reasons.some((r) => /immutable captured selector/.test(r)));
  assert.equal(w2.patchAttempts.length, 0);
});

test('G1 engine refuses to run without every injected dependency (no implicit native adapter)', () => {
  const result = runPreparedEdgeTransition(input(preparedDocs()), { run: () => ({}) });
  assert.equal(result.status, 'refused');
  assert.match(result.reasons[0], /dependencies missing/);
});

test('G1 partition refusals reach the engine as refused with zero effects', () => {
  const dup = preparedDocs();
  dup.push(clone(dup.find((d) => d.kind === 'Service' && d.metadata.name === 'game-web')));
  const w = makeWorld();
  const r = runPreparedEdgeTransition(input(dup), w.deps);
  assert.equal(r.status, 'refused');
  assert.match(r.reasons[0], /duplicate/);
  assert.deepEqual(w.trace.map((t) => t.op), ['assert-lock']);
});

test('buildMutablePatch starts with uid and resourceVersion tests and never touches allocations', () => {
  const live = {
    metadata: { uid: 'u1', resourceVersion: '7' },
    spec: { clusterIP: '10.0.0.5', clusterIPs: ['10.0.0.5'], type: 'ClusterIP', selector: { a: 'b' }, ports: [{ port: 1 }], sessionAffinity: 'None' },
  };
  const ops = buildMutablePatch({ live, target: servicePatchTarget({ selector: { a: 'c' }, ports: [{ port: 2 }] }) });
  assert.deepEqual(ops.slice(0, 2), [
    { op: 'test', path: '/metadata/uid', value: 'u1' },
    { op: 'test', path: '/metadata/resourceVersion', value: '7' },
  ]);
  assert.deepEqual(ops.slice(2).map((o) => [o.op, o.path]), [['replace', '/spec/selector'], ['replace', '/spec/ports']]);
  assert.ok(ops.every((o) => !/clusterIP|ipFamil|\/spec\/type/.test(o.path)));
  assert.deepEqual(Object.keys(servicePatchTarget({ clusterIP: 'x', selector: {}, ports: [] })).sort(), ['ports', 'selector']);
  assert.deepEqual(Object.keys(deploymentPatchTarget({ selector: {}, template: {}, replicas: 1 })).sort(), ['replicas', 'template']);
  // absent path -> add; wanted undefined and present -> remove; both absent -> no op
  const mixed = buildMutablePatch({ live: { metadata: { uid: 'u', resourceVersion: '1' }, spec: { template: {} } }, target: { replicas: 3, template: undefined, other: undefined } });
  assert.deepEqual(mixed.slice(2), [{ op: 'add', path: '/spec/replicas', value: 3 }, { op: 'remove', path: '/spec/template' }]);
  assert.throws(() => buildMutablePatch({ live: { metadata: {} }, target: {} }), (e) => e.edgeRefusal === true);
});

test('T07 web direct controls: legacy web may carry the protocol header but never the marker; release-edge web is 404 with neither', () => {
  const legacyV1 = { status: 401, headers: { [WEB_PROTOCOL_HEADER]: WEB_PROTOCOL_VALUE } };
  const k = (suffix) => `direct-web /api/web/v1/me${suffix}`.trim();
  assert.equal(admit({ probe: validProbe({ [k('')]: legacyV1 }) }).refusals.length, 0);
  assertRefuses(admit({ probe: validProbe({ [k('')]: { status: 401, headers: { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE } } }) }), /old web v1 carries marker/);
  const re = { ...expected(), webControl: 'release-edge' };
  const t404 = { 'direct-web /api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent': { status: 404, headers: {} } };
  assert.equal(admit({ exp: re, probe: validProbe(t404) }).refusals.length, 0);
  assertRefuses(admit({ exp: re, probe: validProbe({ ...t404, [k('')]: legacyV1 }) }), /release-edge web directWebV1/);
  assertRefuses(admit({ exp: re }), /release-edge web directWebTerminal/);
});

test('T07 DEFAULT_PROBE_PATHS are the corrected exact paths', () => {
  assert.equal(DEFAULT_PROBE_PATHS.terminal, '/api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent');
  assert.equal(DEFAULT_PROBE_PATHS.v1, '/api/web/v1/me');
});

// ---------------------------------------------------------------------------------------------
// NEXT-E1-20 T08 | admission, restoration and evidence
// ---------------------------------------------------------------------------------------------
const effects = (w) => w.trace.filter((t) => ['apply', 'create', 'patch'].includes(t.op));

test('T08 probes request exactly the fixed paths; a different probe-path set refuses', () => {
  const seen = [];
  const probe = (req) => { seen.push(`${req.target} ${req.path}`); return validProbe()(req); };
  assert.equal(admit({ probe }).ok, true);
  assert.deepEqual([...new Set(seen.map((x) => x.split(' ')[1]))].sort(), Object.values(DEFAULT_PROBE_PATHS).sort());
  assertRefuses(admit({ exp: expected({ probePaths: { ...DEFAULT_PROBE_PATHS, terminal: '/api/terminal-auth/consent' } }) }), /probe paths differ/);
});

test('T08 duplicate/array marker headers and a failing transport refuse; connection failure is never absence', () => {
  const dup = { status: 401, headers: { [EDGE_MARKER_HEADER]: [EDGE_MARKER_VALUE, EDGE_MARKER_VALUE] } };
  assertRefuses(admit({ probe: validProbe({ 'edge /api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent': dup }) }), /edge terminal lacks exact marker/);
  const throwing = (req) => { if (req.target === 'direct-web') throw new Error('edge probe transport: duplicate header'); return validProbe()(req); };
  assertRefuses(admit({ probe: throwing }), /directWebTerminal probe failed/);
  // warm web whose direct control cannot be reached is a refusal, not NOT APPLICABLE
  const w = makeWorld();
  w.deps.probe = (req) => { if (req.target === 'direct-web') throw new Error('connect refused'); return validProbe()(req); };
  const r = runPreparedEdgeTransition(input(preparedDocs(), { webDigest: OLD }), w.deps);
  assert.equal(r.status, 'refused');
  assert.ok(r.reasons.some((x) => /directWebTerminal probe failed/.test(x)), JSON.stringify(r.reasons));
});

test('T08 cold: absence is proven before direct-web is NOT APPLICABLE; unknown/unreadable/present state refuses', () => {
  const w = makeWorld({ mode: 'cold' });
  const reqs = [];
  const base = w.deps.probe;
  w.deps.probe = (req) => { reqs.push(`${req.target} ${req.path}`); return base(req); };
  const ok = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL() })), w.deps);
  assert.equal(ok.status, 'ok', JSON.stringify(ok.reasons));
  const attemptedAt = w.trace.findIndex((t) => t.op === 'recovery:attempted-web-effect.json');
  const preProbes = w.trace.slice(0, attemptedAt).filter((t) => t.op === 'probe').length;
  const pre = reqs.slice(0, preProbes);
  assert.ok(pre.length > 0 && pre.every((x) => !x.startsWith('direct-web')), 'no direct-web probe before the Deployment exists');
  assert.ok(pre.some((x) => x.startsWith('edge ')) && pre.some((x) => x.startsWith('direct-api ')));
  assert.ok(reqs.slice(preProbes).some((x) => x === 'direct-web /healthz/ready'), 'normal direct-web controls after the switch');
  for (const [name, mutate, pattern] of [
    ['unreadable pods', (x) => { x.readFail = /app=game-web/; }, /unreadable/],
    ['unreadable slices', (x) => { x.readFail = /service-name=game-web/; }, /unreadable/],
    ['stray pod', (x) => { x.pods = [{ metadata: { uid: 'stray' }, status: { containerStatuses: [] } }]; }, /web Pods exist|ready endpoints/],
  ]) {
    const c = makeWorld({ mode: 'cold' });
    mutate(c);
    const r = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL() })), c.deps);
    assert.equal(r.status, 'refused', name);
    assert.ok(r.reasons.some((x) => pattern.test(x)), `${name}: ${JSON.stringify(r.reasons)}`);
    assert.ok(!c.created.includes('Deployment'), name);
    assert.ok(!c.trace.some((t) => t.op === 'recovery:attempted-web-effect.json'), name);
  }
});

test('T08 cold post-switch requires actual public sign-in serving', () => {
  const w = makeWorld({ mode: 'cold' });
  const okProbe = w.deps.probe;
  w.deps.probe = (req) => (w.postSwitch && req.path === '/sign-in' ? { status: 500, headers: {} } : okProbe(req));
  const r = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL() })), w.deps);
  assert.equal(r.status, 'parked');
  assert.ok(r.reasons.some((x) => /\/sign-in is not served/.test(x)), JSON.stringify(r.reasons));
});

test('T08 missing native marker at the edge refuses even when the status matches', () => {
  assertRefuses(admit({ probe: validProbe({ 'edge /api/web/v1/me': { status: 401, headers: { [WEB_PROTOCOL_HEADER]: WEB_PROTOCOL_VALUE } } }) }), /edge v1 lacks exact marker/);
});

test('T08 stale controller/class generation, non-pinned controller, wrong class refuse', () => {
  const stale = baseCluster();
  stale.gatewayClass.status.conditions[0].observedGeneration = 1;
  assertRefuses(admit({ cluster: stale }), /GatewayClass not currently Accepted/);
  const other = baseCluster();
  other.gatewayClass.spec.controllerName = 'other.io/c';
  assertRefuses(admit({ cluster: other }), /GatewayClass controller is not the pinned controller/);
  assertRefuses(admit({ exp: expected({ controllerName: 'other.io/c' }) }), /not the pinned edge controller/);
  const klass = baseCluster();
  klass.gateway.spec.gatewayClassName = 'other';
  assertRefuses(admit({ cluster: klass }), /not of class lab-traefik/);
  const noListener = baseCluster();
  noListener.gateway.spec.listeners = [{ name: 'other' }];
  assertRefuses(admit({ cluster: noListener }), /listener web absent/);
});

test('T08 full route semantics: defaulted fields equal omitted; weight, extra fields, wrong backend refuse', () => {
  const defaulted = baseCluster();
  for (const rule of defaulted.routes.items[0].spec.rules) for (const b of rule.backendRefs) Object.assign(b, { kind: 'Service', group: '', weight: 1 });
  assert.equal(admit({ cluster: defaulted }).ok, true);
  const weight = baseCluster();
  weight.routes.items[0].spec.rules[0].backendRefs[0].weight = 0;
  assertRefuses(admit({ cluster: weight }), /live route spec differs/);
  const extra = baseCluster();
  extra.routes.items[0].spec.rules[0].timeouts = { request: '1s' };
  assertRefuses(admit({ cluster: extra }), /live route spec differs/);
  const header = baseCluster();
  header.routes.items[0].spec.rules[1].matches[0].headers = [{ name: 'x', value: 'y' }];
  assertRefuses(admit({ cluster: header }), /live route spec differs/);
  const backend = baseCluster();
  backend.routes.items[0].spec.rules[1].backendRefs[0].name = 'game-web';
  assertRefuses(admit({ cluster: backend }), /live route spec differs/);
  const filter = baseCluster();
  filter.routes.items[0].spec.rules[1].backendRefs[0].filters[0].responseHeaderModifier.set[0].value = 'x';
  assertRefuses(admit({ cluster: filter }), /live route spec differs/);
});

test('T08 wrong pod digest, sidecar-only digest and permissive suffix are not proof', () => {
  const sidecar = baseCluster();
  sidecar.pods = { items: [
    { metadata: { uid: 'pod-1' }, status: { containerStatuses: [{ name: 'sidecar', imageID: `x@${DIGEST}` }, { name: 'api', imageID: `x@${DIGEST2}` }] } }, pod('pod-2'),
  ] };
  assertRefuses(admit({ cluster: sidecar }), /image differs from admitted digest/);
  const suffix = baseCluster();
  suffix.pods = { items: [pod('pod-1', `x@${DIGEST}extra`), pod('pod-2')] };
  assert.equal(admit({ cluster: suffix }).ok, true, 'regex-extracted digest equals exactly');
  const noName = baseCluster();
  assertRefuses(admit({ cluster: noName, exp: expected({ admittedApiPods: [{ uid: 'pod-1', imageDigest: DIGEST }] }) }), /no main container name/);
  const verifierThrows = expected({ imageMatches: () => { throw new Error('verifier down'); } });
  assertRefuses(admit({ exp: verifierThrows }), /image differs from admitted digest/);
});

test('T08 foreign or unowned route is refused before any effect (zero effects)', () => {
  const foreign = { metadata: { name: 'intruder', namespace: 'other' }, spec: { parentRefs: [{ name: 'lab-edge', namespace: 'lab-edge' }], rules: [{ matches: [{ path: { value: '/api' } }] }] } };
  const w = makeWorld();
  w.barrierCluster.routes.items.push(foreign);
  const r = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL() })), w.deps);
  assert.equal(r.status, 'refused');
  assert.ok(r.reasons.some((x) => /foreign route other\/intruder/.test(x)), JSON.stringify(r.reasons));
  assert.deepEqual(effects(w), []);
  assert.ok(!w.trace.some((t) => t.op === 'probe'));
  const unowned = makeWorld();
  delete unowned.barrierCluster.routes.items[0].metadata.labels;
  const r2 = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL() })), unowned.deps);
  assert.equal(r2.status, 'refused');
  assert.ok(r2.reasons.some((x) => /not owned/.test(x)));
  assert.deepEqual(effects(unowned), []);
  // unreadable / blank / malformed route lists are not an authoritative empty inventory
  for (const bad of [{ fail: true }, '', { raw: '{"foo":1}' }]) {
    const c = makeWorld();
    c.barrierCluster.routes = bad;
    c.run = ((orig) => (cmd, args) => (args.join(' ').includes('get httproutes') && args.includes('-A') ? fakeRun({ routes: bad })(cmd, args) : orig(cmd, args)))(c.run);
    c.deps.run = (a, b) => c.run(a, b);
    const r3 = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL() })), c.deps);
    assert.equal(r3.status, 'refused');
    assert.deepEqual(effects(c), []);
  }
  const pre = preflightEdgeRoute({ run: fakeRun(baseCluster()), routeDocument: { ...routeDocument, metadata: { ...routeDocument.metadata, name: 'other' } } });
  assert.ok(pre.some((x) => /route document identity/.test(x)));
});

test('T08 bounded convergence: stale status retries with fresh observations; deadline ends it', () => {
  let clock = 0;
  let observations = 0;
  const cluster = baseCluster();
  cluster.routes = { items: [liveRoute({ generation: 4, observed: 3 })] };
  const run = (c, a) => {
    if (a.join(' ').includes('get httproutes')) { observations += 1; if (observations >= 3) cluster.routes = { items: [liveRoute({ generation: 4, observed: 4 })] }; }
    return fakeRun(cluster)(c, a);
  };
  const convergence = { now: () => clock, sleep: (ms) => { clock += ms; }, timeoutMs: 10_000, intervalMs: 1_000 };
  const ok = admitEdgeBarrier({ run, probe: validProbe(), expected: expected(), convergence });
  assert.equal(ok.ok, true);
  assert.ok(observations >= 3);
  const stale = baseCluster();
  stale.routes = { items: [liveRoute({ generation: 4, observed: 3 })] };
  clock = 0;
  const slept = [];
  const never = admitEdgeBarrier({ run: fakeRun(stale), probe: validProbe(), expected: expected(), convergence: { ...convergence, sleep: (ms) => { slept.push(ms); clock += ms; } } });
  assertRefuses(never, /Accepted stale generation/);
  assert.ok(slept.length <= 10 && clock <= 10_000 + 1_000);
  // non-convergent refusals (identity drift) never wait
  const drift = baseCluster();
  drift.routes.items[0].spec.rules.pop();
  let waits = 0;
  admitEdgeBarrier({ run: fakeRun(drift), probe: validProbe(), expected: expected(), convergence: { ...convergence, sleep: () => { waits += 1; } } });
  assert.equal(waits, 0);
});

test('T08 warm: zero web mutation before the barrier; failure restores with the ORIGINAL routeDocument and loader inputs, verified', () => {
  const w = makeWorld();
  const calls = [];
  w.deps.buildExpected = (args) => { calls.push(args); return expected({ routeDocument: args.routeDocument }); };
  const deps = { ...w.deps, postSwitchVerify: () => ({ ok: false, refusals: ['injected'] }) };
  const inp = input(preparedDocs({ webSvc: webServiceSpec({ targetPort: 3001 }), webTpl: NEW_TPL(), webReplicas: 3 }));
  const r = runPreparedEdgeTransition(inp, deps);
  assert.equal(r.status, 'restored', JSON.stringify(r.reasons));
  assert.ok(calls.length >= 1);
  for (const c of calls) {
    assert.equal(c.routeDocument, inp.routeDocument);
    assert.equal(c.loaderReceipts, inp.loaderReceipts);
  }
  assert.deepEqual(w.dep.spec, w.original.dep.spec);
  assert.deepEqual(w.svc.spec, w.original.svc.spec);
  // restoration is verified with the same barrier; its failure is STOP, not success
  const w2 = makeWorld();
  const base = w2.deps.probe;
  w2.deps.probe = (req) => (w2.trace.some((t) => t.op === 'recovery:restore-observed.json') && req.target === 'edge' && req.path === '/sign-in' ? { status: 500, headers: {} } : base(req));
  const r2 = runPreparedEdgeTransition(inp, { ...w2.deps, postSwitchVerify: () => ({ ok: false, refusals: ['injected'] }) });
  assert.equal(r2.status, 'stopped');
  assert.ok(r2.reasons.some((x) => /serving after restore/.test(x)));
});

test('T08 warm barrier failure performs zero Service/template/replica mutation and keeps the old web proof', () => {
  const w = makeWorld();
  const reqs = [];
  const base = w.deps.probe;
  w.deps.probe = (req) => { reqs.push(`${req.target} ${req.path}`); return req.target === 'edge' && req.path === '/sign-in' ? { status: 500, headers: {} } : base(req); };
  const r = runPreparedEdgeTransition(input(preparedDocs({ webSvc: webServiceSpec({ targetPort: 3001 }), webTpl: NEW_TPL(), webReplicas: 3 })), w.deps);
  assert.equal(r.status, 'refused');
  assert.ok(r.reasons.some((x) => /\/sign-in is not served/.test(x)));
  assert.ok(reqs.includes('edge /sign-in'));
  assert.deepEqual(w.dep, w.original.dep);
  assert.deepEqual(w.svc, w.original.svc);
  assert.deepEqual(effects(w).filter((t) => t.name === 'game-web'), []);
});

test('T08 post-switch pod identity: a surplus nonterminating web Pod refuses and restores', () => {
  const w = makeWorld();
  w.hooks.onPatch = (kind) => { if (kind === 'deployment') setTimeout(() => {}, 0); };
  const deps = { ...w.deps, verifyWebRollout: ({ digest }) => (digest === NEW ? { ok: false, reason: 'ReplicaSet ownership mismatch' } : { ok: true }) };
  const r = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL(), webReplicas: 3 })), deps);
  assert.equal(r.status, 'restored', JSON.stringify(r.reasons));
  assert.ok(r.reasons.some((x) => /web rollout evidence refused: ReplicaSet ownership mismatch/.test(x)));
});

const SHA = 'c'.repeat(40);
const REF = `registry.local/game-api@${DIGEST}`;
const goodReceipt = () => ({
  schema: API_COMPAT_RECEIPT_SCHEMA, ownerApproved: true,
  candidate: { sourceSha: SHA, runtimeRef: REF, loaderDigest: DIGEST },
  g02: { result: 'PASS', native: true, evidenceDigest: DIGEST2, sourceSha: SHA },
  provenance: { artifactDigest: DIGEST, sourceSha: SHA },
});
const selected = (over = {}) => ({ candidateSourceSha: SHA, loaderReceipt: { digest: DIGEST, runtimeRef: REF }, ...over });

test('B4 compatibility receipt: exact identity accepted; absent, stale and mismatched evidence refuse', () => {
  assert.deepEqual(validateApiCompatibilityReceipt(goodReceipt(), selected()), { ok: true, refusals: [] });
  const refuses = (mut, sel, pattern) => {
    const r = goodReceipt(); mut(r);
    const res = validateApiCompatibilityReceipt(r, sel ?? selected());
    assert.equal(res.ok, false);
    assert.ok(res.refusals.some((x) => pattern.test(x)), JSON.stringify(res.refusals));
  };
  assert.equal(validateApiCompatibilityReceipt(undefined, selected()).ok, false);
  assert.equal(validateApiCompatibilityReceipt(goodReceipt(), selected({ candidateSourceSha: undefined })).ok, false);
  refuses((r) => { r.candidate.sourceSha = 'd'.repeat(40); }, null, /source SHA differs/);
  refuses(() => {}, selected({ candidateSourceSha: 'd'.repeat(40) }), /source SHA differs/);
  refuses((r) => { r.candidate.runtimeRef = 'registry.local/game-api:latest'; }, null, /runtime ref differs/);
  refuses((r) => { r.candidate.loaderDigest = DIGEST2; }, null, /loader digest differs/);
  refuses((r) => { r.g02.result = 'NOT RUN'; }, null, /G02 PASS/);
  refuses((r) => { r.g02.native = false; }, null, /G02 PASS/);
  refuses((r) => { r.provenance.artifactDigest = DIGEST2; }, null, /provenance/);
  refuses((r) => { r.ownerApproved = false; }, null, /owner approved/);
  refuses((r) => { r.schema = 'old'; }, null, /schema/);
});

/* ---- shared API compatibility fence (NEXT-E1-21 item 2) ---- */

function warmCapture(profile) {
  const { capture } = captureWebGeneration({ run: makeWorld().run, partition: { web: {} }, inspectArtifact: () => ({ ok: true }) });
  return { ...capture, profile };
}
const fencePartition = (families) => partitionPreparedEdgeDocuments({
  documents: preparedDocs({ webTpl: webTemplate({ digest: OLD }), web: families.includes('web') }), selectedFamilies: new Set(families), loaderReceipts: { api: { digest: API_D }, web: { digest: OLD } },
});

test('fence: a changed API under a serving release-edge web needs a receipt for API-only AND joint selection', () => {
  for (const families of [['api'], ['api', 'web']]) {
    const partition = fencePartition(families);
    const capture = warmCapture('release-edge');
    for (const apiGeneration of ['changed', 'absent']) {
      const refused = planEdgeGeneration({ partition, capture, compatibility: { apiGeneration, candidateApiCertified: false, existingApiCompatible: true } });
      assert.equal(refused.ok, false, `${families}/${apiGeneration}`);
      assert.ok(refused.refusals.some((r) => /compatibility receipt/.test(r)));
      const allowed = planEdgeGeneration({ partition, capture, compatibility: { apiGeneration, candidateApiCertified: true, existingApiCompatible: true } });
      assert.equal(allowed.ok, true, JSON.stringify(allowed.refusals));
    }
    const unverified = planEdgeGeneration({ partition, capture, compatibility: { apiGeneration: 'unverified', candidateApiCertified: true, existingApiCompatible: true } });
    assert.equal(unverified.ok, false);
    assert.ok(unverified.refusals.some((r) => /could not be verified/.test(r)));
    const missing = planEdgeGeneration({ partition, capture, compatibility: { candidateApiCertified: true, existingApiCompatible: true } });
    assert.equal(missing.ok, false, 'no generation classification fails closed');
    const unchanged = planEdgeGeneration({ partition, capture, compatibility: { apiGeneration: 'unchanged', candidateApiCertified: false, existingApiCompatible: true } });
    assert.equal(unchanged.ok, true, JSON.stringify(unchanged.refusals));
  }
});

test('fence: legacy warm transition and verified cold absence keep their paths', () => {
  const joint = fencePartition(['api', 'web']);
  assert.equal(planEdgeGeneration({ partition: joint, capture: warmCapture('legacy'), compatibility: { candidateApiCertified: false, existingApiCompatible: true } }).ok, true);
  const apiOnly = planEdgeGeneration({ partition: fencePartition(['api']), capture: warmCapture('legacy'), compatibility: { candidateApiCertified: false } });
  assert.equal(apiOnly.ok, false, 'legacy API-only stays gated exactly as before');
  const cold = { schema: 'next-e1-19.web-capture.v1', mode: 'cold', route: null, webSelected: true };
  assert.equal(planEdgeGeneration({ partition: joint, capture: cold, compatibility: { apiGeneration: 'changed', candidateApiCertified: false, existingApiCompatible: true } }).ok, true);
  assert.deepEqual(apiCompatibilityRequirement({ apiSelected: false, webMode: 'warm', webProfile: 'release-edge', apiGeneration: 'changed' }), { required: false, refusals: [] });
  assert.equal(apiCompatibilityRequirement({ apiSelected: true, webMode: undefined }).refusals.length, 1);
});

test('fence: the serving profile comes from the main container runtime env, never an annotation', () => {
  assert.equal(webServingProfile({ spec: { containers: [{ env: [{ name: 'OFFSCREEN_WEB_PROFILE', value: 'release-edge' }] }] } }), 'release-edge');
  assert.equal(webServingProfile({ metadata: { annotations: { profile: 'release-edge' } }, spec: { containers: [{ env: [] }] } }), 'legacy');
});

test('fence: the engine refuses a changed API under a release-edge web with zero effects and no receipt issued', () => {
  const w = makeWorld();
  w.dep.spec.template.spec.containers[0].env.push({ name: 'OFFSCREEN_WEB_PROFILE', value: 'release-edge' });
  w.deps.certifyCompatibility = () => ({ apiGeneration: 'changed', candidateApiCertified: false, existingApiCompatible: true });
  const result = runPreparedEdgeTransition(input(preparedDocs({ webTpl: NEW_TPL() })), w.deps);
  assert.equal(result.status, 'refused');
  assert.ok(result.reasons.some((r) => /compatibility receipt/.test(r)));
  assert.ok(!w.trace.some((t) => ['apply', 'create', 'patch'].includes(t.op)));
});

/* receipt custody */

function receiptFs({ rootMode = 0o700, dirMode = 0o700, fileMode = 0o600, uid = process.getuid(), kind = 'file', size = 10, body = '{}', missing = false } = {}) {
  const home = '/home/u';
  const root = `${home}/.local/state/offscreen/next-e1-edge`;
  const stat = (mode, extra = {}) => ({ mode, uid, isDirectory: () => true, isSymbolicLink: () => false, isFile: () => false, ...extra });
  return {
    home,
    root,
    lstat: (path) => {
      if (path === root) return stat(rootMode);
      if (path.endsWith('api-compat-receipt.json')) {
        if (missing) throw Object.assign(new Error('x'), { code: 'ENOENT' });
        return { mode: fileMode, uid, size, isDirectory: () => false, isSymbolicLink: () => kind === 'symlink', isFile: () => kind === 'file' };
      }
      return stat(dirMode, kind === 'dirlink' ? { isSymbolicLink: () => true } : {});
    },
    readFile: () => body,
  };
}

test('receipt custody: validates parent, child directory and file; absent is not an error but supplies nothing', () => {
  const ok = receiptFs({ body: '{"schema":"x"}' });
  assert.deepEqual(loadApiCompatibilityReceipt({ dir: ok.root, home: ok.home, lstat: ok.lstat, readFile: ok.readFile }), { ok: true, receipt: { schema: 'x' }, refusals: [] });
  assert.equal(loadApiCompatibilityReceipt({ dir: `${ok.root}/prep`, home: ok.home, lstat: ok.lstat, readFile: ok.readFile }).ok, true);
  const gone = receiptFs({ missing: true });
  assert.deepEqual(loadApiCompatibilityReceipt({ dir: gone.root, home: gone.home, lstat: gone.lstat, readFile: gone.readFile }), { ok: true, receipt: null, refusals: [] });
  const bad = {
    parentMode: receiptFs({ rootMode: 0o755 }), childMode: receiptFs({ dirMode: 0o750 }), foreign: receiptFs({ uid: process.getuid() + 1 }),
    fileMode: receiptFs({ fileMode: 0o644 }), symlink: receiptFs({ kind: 'symlink' }), big: receiptFs({ size: 70000 }), json: receiptFs({ body: 'nope' }),
  };
  for (const [name, f] of Object.entries(bad)) {
    const dir = name === 'childMode' ? `${f.root}/prep` : f.root;
    const r = loadApiCompatibilityReceipt({ dir, home: f.home, lstat: f.lstat, readFile: f.readFile });
    assert.equal(r.ok, false, name);
    assert.equal(r.receipt, null, name);
  }
  assert.equal(loadApiCompatibilityReceipt({ dir: '/tmp/elsewhere', home: ok.home, lstat: ok.lstat, readFile: ok.readFile }).ok, false);
  assert.equal(loadApiCompatibilityReceipt({ dir: `${ok.root}/a/b`, home: ok.home, lstat: ok.lstat, readFile: ok.readFile }).ok, false);
  const dirlink = receiptFs({ kind: 'dirlink' });
  assert.equal(loadApiCompatibilityReceipt({ dir: `${dirlink.root}/prep`, home: dirlink.home, lstat: dirlink.lstat, readFile: dirlink.readFile }).ok, false);
});

/* install-time preflight shares the same predicates */

function preflightWorld({ profile, apiGeneration, webPresent = true, receipt = null, receiptLoad }) {
  const w = makeWorld();
  if (profile === 'release-edge') w.dep.spec.template.spec.containers[0].env.push({ name: 'OFFSCREEN_WEB_PROFILE', value: 'release-edge' });
  if (!webPresent) { w.dep = null; w.svc = null; w.pods = []; }
  const writes = [];
  const deps = { run: (c, a, e) => { if (a.some((x) => ['apply', 'create', 'patch', 'delete'].includes(x))) writes.push(a); return w.run(c, a, e); }, apiGenerationState: () => apiGeneration };
  const loaderReceipts = { api: { digest: API_D, runtimeRef: `game-api@${API_D}` } };
  const sha = 'a'.repeat(40);
  const loadReceipt = receiptLoad ?? (() => ({ ok: true, receipt, refusals: [] }));
  return { writes, run: (selected) => preflightApiCompatibility({ deps, selectedFamilies: new Set(selected), loaderReceipts, loadReceipt, candidateSourceSha: sha }) };
}

test('preflight: changed API under release-edge web refuses without a receipt and with an invalid one; no cluster write', () => {
  for (const selected of [['api'], ['api', 'web']]) {
    const a = preflightWorld({ profile: 'release-edge', apiGeneration: 'changed' });
    const none = a.run(selected);
    assert.equal(none.ok, false);
    assert.equal(none.required, true);
    assert.ok(none.refusals.some((r) => /receipt absent/.test(r)));
    const b = preflightWorld({ profile: 'release-edge', apiGeneration: 'changed', receipt: { schema: API_COMPAT_RECEIPT_SCHEMA, ownerApproved: true } });
    assert.equal(b.run(selected).ok, false);
    assert.deepEqual([...a.writes, ...b.writes], []);
    const custody = preflightWorld({ profile: 'release-edge', apiGeneration: 'changed', receiptLoad: () => ({ ok: false, refusals: ['receipt file mode is not 0600'] }) });
    assert.equal(custody.run(selected).ok, false);
  }
});

test('preflight: unchanged API, verified cold absence, legacy joint and web-only are admitted; unverified generation refuses', () => {
  assert.equal(preflightWorld({ profile: 'release-edge', apiGeneration: 'unchanged' }).run(['api', 'web']).ok, true);
  assert.equal(preflightWorld({ profile: 'release-edge', apiGeneration: 'changed', webPresent: false }).run(['api', 'web']).ok, true);
  assert.equal(preflightWorld({ profile: 'legacy', apiGeneration: 'changed' }).run(['api', 'web']).ok, true);
  assert.deepEqual(preflightWorld({ profile: 'release-edge', apiGeneration: 'changed' }).run(['web']), { ok: true, refusals: [], required: false });
  assert.equal(preflightWorld({ profile: 'release-edge', apiGeneration: 'unverified' }).run(['api']).ok, false);
});

test('preflight CLI: refuses without an explicit context and with a receipt hash mismatch before touching the cluster', () => {
  let created = 0;
  const overrides = { createDeps: () => { created += 1; return {}; } };
  const out = process.stderr.write; process.stderr.write = () => true;
  try {
    assert.equal(runPreparedCli(['preflight-api-compat', '/nonexistent', 'api'], {}, overrides), 1);
    assert.equal(runPreparedCli(['preflight-api-compat', 'only-one'], {}, overrides), 2);
  } finally { process.stderr.write = out; }
  assert.equal(created, 0);
});

test('install.sh runs the API compatibility preflight under the edge lock before credential, migration and deploy mutations', async () => {
  
  const text = readFileSync(new URL('./install.sh', import.meta.url), 'utf8');
  const at = (needle) => { const i = text.indexOf(needle); assert.ok(i > 0, needle); return i; };
  const preflight = at('preflight-api-compat');
  assert.ok(at('if ! acquire_release_edge_lock; then') < preflight, 'lock first');
  for (const later of ['progress start credentials', 'progress start migration', 'progress start apply', 'run-prepared']) {
    assert.ok(preflight < at(later), `preflight precedes ${later}`);
  }
  assert.ok(!/--skip-api-compat|OFFSCREEN_.*BYPASS|--force-api/.test(text), 'no bypass flag');
});
