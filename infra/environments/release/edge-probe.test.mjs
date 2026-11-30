import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { DEFAULT_PROBE_PATHS, EDGE_CONTEXT, EDGE_MARKER_HEADER, EDGE_MARKER_VALUE, WEB_PROTOCOL_HEADER, WEB_SERVING_PATHS } from './edge-transition.mjs';
import {
  SYNTHETIC_PROBE_COOKIE, SYNTHETIC_PROBE_TAG, SYNTHETIC_SSE_PATH,
  PROBE_CONTEXT, PROBE_MARKER_HEADER, PROBE_MARKER_VALUE, PROBE_PATHS, PROBE_PROTOCOL_HEADER,
  createNativeEdgeProbe, parseHelperOutput, runForwardProbe, validateProbeRequest,
} from './edge-probe.mjs';

const TERMINAL = DEFAULT_PROBE_PATHS.terminal;
const V1 = DEFAULT_PROBE_PATHS.v1;

test('constants and fixed paths agree with the engine and the corrected defaults', () => {
  assert.equal(PROBE_CONTEXT, EDGE_CONTEXT);
  assert.equal(PROBE_MARKER_HEADER, EDGE_MARKER_HEADER);
  assert.equal(PROBE_MARKER_VALUE, EDGE_MARKER_VALUE);
  assert.equal(PROBE_PROTOCOL_HEADER, WEB_PROTOCOL_HEADER);
  assert.equal(TERMINAL, '/api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent');
  assert.equal(V1, '/api/web/v1/me');
  assert.deepEqual(
    [...PROBE_PATHS].sort(),
    [...Object.values(DEFAULT_PROBE_PATHS), ...Object.values(WEB_SERVING_PATHS), SYNTHETIC_SSE_PATH].sort(),
  );
});

test('web serving paths are allowed on fixed targets but never with a query or suffix', () => {
  for (const path of Object.values(WEB_SERVING_PATHS)) {
    assert.doesNotThrow(() => validateProbeRequest({ target: 'edge', path }));
  }
  assert.throws(() => validateProbeRequest({ target: 'edge', path: '/sign-in?next=/x' }), /path not allowed/);
  assert.throws(() => validateProbeRequest({ target: 'edge', path: '/sign-in/' }), /path not allowed/);
});

test('wrong paths, targets, methods and headers refuse before any process', () => {
  for (const bad of [
    { target: 'edge', path: '/api/terminal-auth/consent' },
    { target: 'edge', path: '/api/web/v1/session' },
    { target: 'edge', path: 'http://example.com/api/web/v1/me' },
    { target: 'other', path: V1 },
    { target: 'edge', path: V1, method: 'POST' },
    { target: 'edge', path: V1, headers: { cookie: 'a=b' } },
    { target: 'edge', path: V1, headers: { authorization: 'Bearer x' } },
    { target: 'edge', path: V1, headers: { [EDGE_MARKER_HEADER]: 'other' } },
  ]) assert.throws(() => validateProbeRequest(bad), /edge probe transport/, JSON.stringify(bad));
  assert.doesNotThrow(() => validateProbeRequest({ target: 'direct-web', path: V1, headers: { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE } }));
  let spawned = 0;
  const probe = createNativeEdgeProbe({ run: () => { throw new Error('no'); }, spawnHelper: () => { spawned += 1; } });
  assert.throws(() => probe({ target: 'edge', path: '/nope' }), /path not allowed/);
  assert.equal(spawned, 0);
});

const pod = (name, over = {}) => ({
  metadata: { name, namespace: 'lab-edge', uid: `uid-${name}`, labels: { app: 'game-api' } },
  status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }], containerStatuses: [{ ready: true }] },
  ...over,
});
function fakeRun(pods, calls = []) {
  return (cmd, args) => {
    calls.push([cmd, ...args]);
    assert.equal(cmd, 'kubectl');
    assert.deepEqual(args.slice(0, 2), ['--context', PROBE_CONTEXT]);
    if (args.includes('service')) return { ok: true, status: 0, stdout: JSON.stringify({ spec: { selector: { app: 'game-api' } } }) };
    return { ok: true, status: 0, stdout: JSON.stringify({ items: pods }) };
  };
}
const goodHelper = (captured = []) => (node, args, opts) => {
  captured.push({ node, args, opts });
  return { status: 0, stdout: `${JSON.stringify({ status: 401, headers: { [PROBE_PROTOCOL_HEADER]: '1' }, headerCounts: { [PROBE_PROTOCOL_HEADER]: 1 } })}\n` };
};

test('direct targets forward to a verified ready pod; unready/terminating/foreign pods are never chosen', () => {
  const captured = [];
  const pods = [
    pod('a-unready', { status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'False' }], containerStatuses: [{ ready: false }] } }),
    pod('b-term', { metadata: { name: 'b-term', namespace: 'lab-edge', uid: 'u', labels: { app: 'game-api' }, deletionTimestamp: 'now' } }),
    pod('c-foreign', { metadata: { name: 'c-foreign', namespace: 'lab-edge', uid: 'u', labels: { app: 'other' } } }),
    pod('d-ready'),
  ];
  const r = createNativeEdgeProbe({ run: fakeRun(pods), spawnHelper: goodHelper(captured) })({ target: 'direct-api', path: V1 });
  assert.equal(r.status, 401);
  const spec = JSON.parse(captured[0].args[2]);
  assert.equal(spec.resource, 'pod/d-ready');
  assert.equal(spec.port, 3001);
  assert.equal(spec.namespace, 'lab-edge');
  assert.equal(captured[0].opts.shell, false);
  assert.deepEqual(Object.keys(captured[0].opts.env).filter((k) => !['PATH', 'HOME', 'KUBECONFIG'].includes(k)), []);
  assert.throws(() => createNativeEdgeProbe({ run: fakeRun([pods[0]]), spawnHelper: goodHelper() })({ target: 'direct-api', path: V1 }), /no ready pod/);
});

test('gateway target is the fixed service on port 80 without reading pods', () => {
  const captured = [];
  const calls = [];
  createNativeEdgeProbe({ run: fakeRun([], calls), spawnHelper: goodHelper(captured) })({ target: 'edge', path: TERMINAL });
  const spec = JSON.parse(captured[0].args[2]);
  assert.deepEqual([spec.namespace, spec.resource, spec.port], ['gateway-system', 'svc/lab-gateway-traefik', 80]);
  assert.equal(calls.length, 0);
});

test('missing or failed transport always refuses with sanitized errors', () => {
  assert.throws(() => createNativeEdgeProbe({})({ target: 'edge', path: V1 }), /transport unavailable/);
  const secret = 'SECRET-TOKEN-xyz';
  for (const res of [{ status: 1, stdout: secret }, { error: new Error(secret) }, { status: 0, stdout: 'not json ' + secret }, { status: 0, stdout: '' }, { status: 0, stdout: 'x'.repeat(10000) }]) {
    assert.throws(() => createNativeEdgeProbe({ run: fakeRun([]), spawnHelper: () => res })({ target: 'edge', path: V1 }), (e) => {
      assert.match(e.message, /^edge probe transport: /);
      assert.ok(!e.message.includes(secret));
      return true;
    });
  }
  assert.throws(() => createNativeEdgeProbe({ run: fakeRun([]), spawnHelper: () => { throw new Error(secret); } })({ target: 'edge', path: V1 }), (e) => !e.message.includes(secret));
  assert.throws(() => createNativeEdgeProbe({ run: () => ({ ok: false, status: 1, stdout: secret }), spawnHelper: goodHelper() })({ target: 'direct-web', path: V1 }), (e) => !e.message.includes(secret));
});

test('helper output with duplicate marker or protocol headers refuses; missing marker stays absent', () => {
  assert.throws(() => parseHelperOutput(JSON.stringify({ status: 401, headers: { [PROBE_MARKER_HEADER]: PROBE_MARKER_VALUE }, headerCounts: { [PROBE_MARKER_HEADER]: 2 } })), /duplicate/);
  const none = parseHelperOutput(JSON.stringify({ status: 401, headers: {}, headerCounts: {} }));
  assert.deepEqual(none.headers, {});
});

// ---- helper core with fake child / HTTP seams ----
function fakeChild({ stdout = 'Forwarding from 127.0.0.1:41234 -> 80\n', stuck = false, exitOnKill = true } = {}) {
  const c = new EventEmitter();
  c.stdout = new EventEmitter();
  c.stderr = new EventEmitter();
  c.exitCode = null;
  c.signalCode = null;
  c.kills = [];
  c.kill = (sig) => {
    c.kills.push(sig);
    if (exitOnKill && !(stuck && sig === 'SIGTERM')) setImmediate(() => { c.signalCode = sig; c.emit('exit', null, sig); });
    return true;
  };
  if (stdout) setImmediate(() => c.stdout.emit('data', Buffer.from(stdout)));
  return c;
}
const spec = (over = {}) => ({ target: 'edge', namespace: 'gateway-system', resource: 'svc/lab-gateway-traefik', port: 80, path: V1, headers: {}, ...over });
const fastTimers = { setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 20)), clearTimeout };

test('port-forward uses loopback ephemeral port, fixed context, and the owned child is closed in finally', async () => {
  const child = fakeChild();
  let seen;
  const r = await runForwardProbe(spec(), {
    spawn: (cmd, args) => { seen = [cmd, args]; return child; },
    httpGet: async ({ port, path }) => { assert.equal(port, 41234); assert.equal(path, V1); return { status: 401, rawHeaders: ['X-Offscreen-Edge-Route', EDGE_MARKER_VALUE, 'Content-Type', 'x'] }; },
    timers: fastTimers,
  });
  assert.deepEqual(seen, ['kubectl', ['--context', PROBE_CONTEXT, '-n', 'gateway-system', 'port-forward', '--address', '127.0.0.1', 'svc/lab-gateway-traefik', ':80']]);
  assert.equal(r.status, 401);
  assert.deepEqual(r.headers, { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE });
  assert.deepEqual(child.kills, ['SIGTERM']);
});

test('child is closed on request failure, duplicate headers, and deadline; never signalled by name', async () => {
  for (const httpGet of [
    async () => { throw new Error('ECONNREFUSED SECRET'); },
    async () => ({ status: 401, rawHeaders: [EDGE_MARKER_HEADER, EDGE_MARKER_VALUE, EDGE_MARKER_HEADER, EDGE_MARKER_VALUE] }),
    async () => ({ status: 401, rawHeaders: [WEB_PROTOCOL_HEADER, '1', 'X-Offscreen-Web-Protocol', '1'] }),
    () => new Promise(() => {}),
  ]) {
    const child = fakeChild();
    await assert.rejects(runForwardProbe(spec(), { spawn: () => child, httpGet, timers: fastTimers, deadlineMs: 50 }), (e) => {
      assert.match(e.message, /^edge probe transport: /);
      assert.ok(!/SECRET/.test(e.message));
      return true;
    });
    assert.deepEqual(child.kills, ['SIGTERM']);
  }
});

test('unready forward (exit before ready, wrong remote, no output, oversized output) refuses and settles', async () => {
  const cases = [
    { make: () => { const c = fakeChild({ stdout: '' }); setImmediate(() => { c.exitCode = 1; c.emit('exit', 1); }); return c; }, re: /exited before ready/, kills: 0 },
    { make: () => fakeChild({ stdout: 'Forwarding from 127.0.0.1:41234 -> 8080\n' }), re: /not ready/ },
    { make: () => fakeChild({ stdout: '' }), re: /deadline/ },
    { make: () => fakeChild({ stdout: 'x'.repeat(100000) }), re: /exceeded bound/ },
    { make: () => fakeChild({ stdout: 'Forwarding from [::1]:41234 -> 80\n' }), re: /deadline/ },
  ];
  for (const { make, re, kills } of cases) {
    const child = make();
    await assert.rejects(runForwardProbe(spec(), { spawn: () => child, httpGet: async () => assert.fail('no request before ready'), timers: fastTimers, deadlineMs: 50 }), re);
    assert.equal(child.kills.length, kills ?? 1);
  }
});

test('child that ignores SIGTERM is killed through the same child object; unsettled child refuses', async () => {
  const stubborn = fakeChild({ stuck: true });
  await assert.rejects(runForwardProbe(spec(), { spawn: () => stubborn, httpGet: async () => { throw new Error('x'); }, timers: fastTimers }), /request failed/);
  assert.deepEqual(stubborn.kills, ['SIGTERM', 'SIGKILL']);
  const immortal = fakeChild({ exitOnKill: false });
  await assert.rejects(runForwardProbe(spec(), { spawn: () => immortal, httpGet: async () => ({ status: 200, rawHeaders: [] }), timers: fastTimers }), /did not settle/);
});

test('helper re-validates the spec: no arbitrary namespace/resource/port/path/headers', async () => {
  let spawned = 0;
  const seams = { spawn: () => { spawned += 1; return fakeChild(); }, timers: fastTimers };
  for (const bad of [
    spec({ namespace: 'kube-system' }), spec({ resource: 'svc/other' }), spec({ port: 8080 }), spec({ path: '/x' }),
    spec({ headers: { cookie: 'x' } }), spec({ target: 'direct-api', namespace: 'lab-edge', resource: 'svc/game-api', port: 3001 }),
    spec({ target: 'direct-api', namespace: 'lab-edge', resource: 'pod/a; rm -rf', port: 3001 }),
  ]) await assert.rejects(runForwardProbe(bad, seams), /edge probe transport/);
  assert.equal(spawned, 0);
});

test('no kill-by-name or port sweep exists in the transport source', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./edge-probe.mjs', import.meta.url), 'utf8');
  assert.ok(!/pkill|killall|fuser|lsof|process\.kill\(|xargs/.test(src));
});

test('only the fixed synthetic invalid credentials are ever admitted; real-looking or free-form values refuse', () => {
  const ok = { cookie: SYNTHETIC_PROBE_COOKIE, 'x-offscreen-owner': SYNTHETIC_PROBE_TAG };
  assert.doesNotThrow(() => validateProbeRequest({ target: 'edge', path: V1, headers: ok }));
  assert.doesNotThrow(() => validateProbeRequest({ target: 'direct-api', path: SYNTHETIC_SSE_PATH, headers: ok }));
  for (const headers of [{ cookie: 'session=real' }, { 'x-offscreen-owner': `v1.player.${'a'.repeat(64)}` }, { authorization: 'Bearer x' }]) {
    assert.throws(() => validateProbeRequest({ target: 'edge', path: V1, headers }), /request header not allowed/);
  }
  assert.throws(() => validateProbeRequest({ target: 'edge', path: '/api/web/v1/stories/x/updates?ownerTag=other' }), /path not allowed/);
  assert.match(SYNTHETIC_PROBE_TAG, /synthetic/);
});
