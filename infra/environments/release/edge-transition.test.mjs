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
  EDGE_MARKER_HEADER,
  EDGE_MARKER_VALUE,
  WEB_PROTOCOL_HEADER,
  WEB_PROTOCOL_VALUE,
  admitEdgeBarrier,
  assertEdgeBarrier,
  evaluateEdgeState,
  observeEdgeState,
  readKubectlJson,
  recheckEdgeBarrier,
} from './edge-transition.mjs';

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
  return { metadata: { uid, name: `game-api-${uid}` }, status: { containerStatuses: [{ imageID }] } };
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
      spec: { listeners: [{ name: 'web' }] },
      status: {
        conditions: [{ type: 'Programmed', status: 'True', observedGeneration: 1 }],
        listeners: [{ name: 'web', conditions: [{ type: 'Programmed', status: 'True', observedGeneration: 1 }] }],
      },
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
    'direct-api /api/terminal-auth/consent': { status: 401, headers: {} },
    'direct-web /api/terminal-auth/consent': { status: 401, headers: {} },
    'edge /api/terminal-auth/consent': { status: 401, headers: marker },
    'direct-api /api/web/v1/session': { status: 401, headers: protocol },
    'direct-web /api/web/v1/session': { status: 404, headers: {} },
    'edge /api/web/v1/session': { status: 401, headers: { ...marker, ...protocol } },
    'edge /api/edge-barrier-unknown': { status: 404, headers: {} },
    'edge /api/terminal-authx': { status: 404, headers: {} },
    'edge /api/web/v1x': { status: 404, headers: {} },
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
      { uid: 'pod-1', imageDigest: DIGEST },
      { uid: 'pod-2', imageDigest: DIGEST },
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
    'edge /api/terminal-auth/consent': { status: 401, headers: {} },
    'edge /api/web/v1/session': { status: 401, headers: {} },
  });
  const result = admit({ probe: statusOnly });
  assertRefuses(result, /edge terminal lacks exact marker/);
  assertRefuses(result, /edge v1 lacks exact marker/);
  assert.throws(() => assertEdgeBarrier(result), (e) => e.edgeRefusal === true);
});

test('fallback to the old web (marker present but protocol absent) refuses distinctly', () => {
  const result = admit({
    probe: validProbe({
      'edge /api/web/v1/session': { status: 401, headers: { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE } },
    }),
  });
  assertRefuses(result, /edge v1 lacks protocol/);
  assert.ok(!result.refusals.some((r) => /lacks exact marker/.test(r)));
});

test('spoofed request header echoed by old web or unknown/near paths refuses', () => {
  const echoed = { status: 401, headers: { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE } };
  assertRefuses(admit({ probe: validProbe({ 'direct-web /api/terminal-auth/consent': echoed }) }), /old web terminal carries marker/);
  assertRefuses(admit({ probe: validProbe({ 'edge /api/edge-barrier-unknown': echoed }) }), /edgeUnknown carries marker/);
  assertRefuses(admit({ probe: validProbe({ 'edge /api/terminal-authx': echoed }) }), /edgeNearTerminal carries marker/);
  assertRefuses(admit({ probe: validProbe({ 'edge /api/web/v1x': echoed }) }), /edgeNearV1 carries marker/);
});

test('wrong marker value or already-marked direct API refuses', () => {
  assertRefuses(
    admit({ probe: validProbe({ 'edge /api/terminal-auth/consent': { status: 401, headers: { [EDGE_MARKER_HEADER]: 'other' } } }) }),
    /edge terminal lacks exact marker/,
  );
  assertRefuses(
    admit({ probe: validProbe({ 'direct-api /api/terminal-auth/consent': { status: 401, headers: { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE } } }) }),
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
