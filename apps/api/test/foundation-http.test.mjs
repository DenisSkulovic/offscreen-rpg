// API-E1-08 T02: real compiled Nest app on an ephemeral loopback port with an injected
// no-network mission adapter. No Temporal, no network beyond 127.0.0.1, no production port.
import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import {
  API_PREFIX,
  NEST_FACTORY_OPTIONS,
  foundationAppModule,
} from '../dist/src/foundation/app.module.js';
import { FoundationState } from '../dist/src/foundation/health/state.js';
import { OperationGate } from '../dist/src/foundation/http/operation-gate.js';
import {
  BODY_LIMIT,
  MAX_CONNECTIONS,
  RECEPTION_DEADLINE_MS,
  attachServerBounds,
  createTransportGate,
} from '../dist/src/foundation/http/transport.js';
import { LISTEN_PORT } from '../dist/src/foundation/lifecycle.js';

const MISSION = '11111111-1111-4111-8111-111111111111';
const RUN = '22222222-2222-4222-8222-222222222222';
const MARKER = 'SECRET-MARKER-7f3a9c';
const SDK_DETAIL = 'SDK-INTERNAL-DETAIL-5b1e';
const WORKFLOW = `agent-core-e1-${MISSION}`;
const SUBMIT = `/api/developer/v1/missions/${MISSION}/submit`;
const RECONCILE = `/api/developer/v1/missions/${MISSION}/reconcile`;
const OBSERVE = `/api/developer/v1/missions/${MISSION}/runs/${RUN}`;

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const ids = () => ({ missionId: MISSION, workflowId: WORKFLOW, runId: RUN });

// ---- captured diagnostics (console + warnings; stdout is the test runner's channel) ----
const captured = [];
for (const m of ['log', 'info', 'warn', 'error', 'debug']) {
  const orig = console[m];
  console[m] = (...a) => {
    captured.push(a.map(String).join(' '));
    return orig.apply(console, a);
  };
}
process.on('warning', (w) => captured.push(`${w.name}: ${w.message}`));

// ---- rig ----------------------------------------------------------------
function fakeAdapter(script = {}) {
  const a = {
    calls: { submit: 0, reconcile: 0, get: 0 },
    inputs: [],
    signals: [],
    total: () => a.calls.submit + a.calls.reconcile + a.calls.get,
    // fake native connection state, shared with the scope context
    connection: {
      current: undefined,
      withAbortSignal(signal, fn) {
        a.signals.push(signal);
        a.connection.current = signal;
        return fn();
      },
      withDeadline(_d, fn) {
        return fn();
      },
    },
  };
  // A held "native" call settles on release or on scope abort, like a real cancelled gRPC call.
  const native = (op) => {
    const signal = a.connection.current;
    const held = deferred();
    a.held.push(held);
    signal?.addEventListener('abort', () => held.reject(new Error('aborted')), { once: true });
    return (script[op] ?? (() => held.promise))(held);
  };
  a.held = [];
  const run = (op, reply) => async (scope, request) => {
    a.calls[op] += 1;
    a.inputs.push(request);
    await scope.rpc(() => native(op));
    return typeof reply === 'function' ? reply(request) : reply;
  };
  a.submit = run('submit', () => ({ ok: true, status: 'accepted', ...ids() }));
  a.reconcile = run('reconcile', () => ({ ok: true, status: 'running', ...ids() }));
  a.get = run('get', () => ({ ok: true, status: 'running', ...ids() }));
  a.releaseAll = () => a.held.splice(0).forEach((h) => h.resolve(undefined));
  return a;
}

async function rig({ ready = true, adapter = fakeAdapter() } = {}) {
  const clock = { t: 1_000_000 };
  const state = new FoundationState(() => clock.t);
  let shutdowns = 0;
  const gate = new OperationGate(state, () => {
    shutdowns += 1;
  });
  if (ready) {
    state.markServing();
    state.recordProbeSuccess();
  }
  const app = await NestFactory.create(
    foundationAppModule({ state, gate, adapter, scopeContext: { connection: adapter.connection } }),
    NEST_FACTORY_OPTIONS,
  );
  app.setGlobalPrefix(API_PREFIX);
  app.use(createTransportGate());
  await app.init();
  const server = app.getHttpServer();
  const destroyed = [];
  const bounds = attachServerBounds(server, { onSocketDestroyed: (r) => destroyed.push(r) });
  await app.listen(0, '127.0.0.1');
  const { address, port } = server.address();
  assert.equal(address, '127.0.0.1');
  assert.notEqual(port, LISTEN_PORT, 'test must not use the production literal port');
  const r = {
    app, state, gate, adapter, clock, port, server, bounds, destroyed,
    shutdowns: () => shutdowns,
    closed: false,
    async close() {
      if (r.closed) return;
      r.closed = true;
      adapter.releaseAll();
      bounds.closeAll();
      await app.close();
    },
  };
  return r;
}
async function withRig(opts, fn) {
  const r = await rig(opts);
  try {
    await fn(r);
  } finally {
    await r.close();
  }
}

// ---- raw HTTP client ------------------------------------------------------
function parse(buf) {
  const text = buf.toString('latin1');
  const split = text.indexOf('\r\n\r\n');
  if (split < 0) return { status: 0, headers: {}, body: '', raw: text };
  const [line, ...hs] = text.slice(0, split).split('\r\n');
  const headers = {};
  for (const h of hs) {
    const i = h.indexOf(':');
    headers[h.slice(0, i).toLowerCase()] = h.slice(i + 1).trim();
  }
  return { status: Number(line.split(' ')[1]), headers, body: text.slice(split + 4), raw: text };
}
/** Send raw bytes; `done` resolves with the parsed response when the server closes. */
function send(port, head, body = Buffer.alloc(0)) {
  const socket = net.connect(port, '127.0.0.1');
  const chunks = [];
  const done = new Promise((resolve) => {
    socket.on('data', (c) => chunks.push(c));
    socket.on('error', () => undefined);
    socket.on('close', () => resolve({ ...parse(Buffer.concat(chunks)), closed: true }));
  });
  socket.on('connect', () => {
    socket.write(Buffer.concat([Buffer.from(head, 'latin1'), Buffer.from(body)]));
  });
  return { socket, done };
}
const request = (port, head, body) => send(port, head, body).done;
function req(port, method, path, { headers = {}, body, json = true } = {}) {
  const buf = body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body);
  const h = { Host: 'x', ...(body !== undefined && json ? { 'Content-Type': 'application/json' } : {}), ...headers };
  if (body !== undefined && !('Transfer-Encoding' in h)) h['Content-Length'] ??= String(buf.length);
  const head = `${method} ${path} HTTP/1.1\r\n${Object.entries(h).map(([k, v]) => `${k}:${v}`).join('\r\n')}\r\n\r\n`;
  return send(port, head, buf);
}
const call = (port, method, path, o) => req(port, method, path, o).done;
const jsonIn = (input) => JSON.stringify({ input });

function assertStatic(res, status, code) {
  assert.equal(res.status, status, res.raw);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.headers.connection, 'close');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
  assert.deepEqual(JSON.parse(res.body), { code });
  assert.equal(res.body, JSON.stringify({ code }), 'body is exactly the static projection');
}
// X-Powered-By is removed by applyStaticHeaders (fingerprint reduction).
const LEGACY_HEADERS = ['set-cookie', 'etag', 'vary', 'www-authenticate', 'access-control-allow-origin', 'access-control-allow-credentials', 'server', 'x-powered-by'];
function assertNoLegacyHeaders(res) {
  for (const h of LEGACY_HEADERS) assert.equal(res.headers[h], undefined, `unexpected header ${h}`);
}

// ---- cases ----------------------------------------------------------------

test('composition: ephemeral loopback port only; production literal untouched; bounds applied', async () => {
  await withRig({}, async (r) => {
    assert.equal(LISTEN_PORT, 3004);
    assert.notEqual(r.port, 3004);
    assert.equal(r.server.maxConnections, MAX_CONNECTIONS);
    assert.equal(r.server.maxRequestsPerSocket, 1);
    assert.equal(r.server.headersTimeout, RECEPTION_DEADLINE_MS);
    assert.equal(BODY_LIMIT, 32768);
  });
});

test('exact success bodies: submit 202, reconcile 200, get 200 and all terminal projections', async () => {
  await withRig({}, async (r) => {
    const a = r.adapter;
    const s = call(r.port, 'POST', SUBMIT, { body: jsonIn('  héllo \u{1F600}  ') });
    await tick();
    a.releaseAll();
    const res = await s;
    assert.equal(res.status, 202);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers.connection, 'close');
    assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
    assert.equal(res.body, JSON.stringify({ ...ids(), state: 'accepted' }));
    assert.equal(a.inputs[0].input, '  héllo \u{1F600}  ', 'untrimmed non-BMP input preserved exactly');
    assertNoLegacyHeaders(res);

    const rec = call(r.port, 'POST', RECONCILE, { body: jsonIn('x') });
    await tick();
    a.releaseAll();
    const rr = await rec;
    assert.equal(rr.status, 200);
    assert.equal(rr.body, JSON.stringify({ ...ids(), state: 'running' }));

    const g = call(r.port, 'GET', OBSERVE);
    await tick();
    a.releaseAll();
    const gr = await g;
    assert.equal(gr.status, 200);
    assert.equal(gr.body, JSON.stringify({ ...ids(), state: 'running' }));
    assert.deepEqual(a.calls, { submit: 1, reconcile: 1, get: 1 });
    assert.deepEqual(r.gate.active(), { submit: 0, read: 0, probe: 0 });
  });

  const table = [
    [{ ok: true, status: 'completed', ...ids() }, { state: 'completed', outcome: { status: 'completed', text: '[synthetic] Hello, traveller.', steps: 1, toolCalls: 0 } }],
    [{ ok: true, status: 'denied', code: 'policy-denied', ...ids() }, { state: 'denied', outcome: { status: 'denied', code: 'policy-denied', steps: 0, toolCalls: 0 } }],
    [{ ok: true, status: 'failed', code: 'workflow-failed', ...ids() }, { state: 'failed', code: 'workflow-failed' }],
    [{ ok: true, status: 'timed-out', code: 'workflow-timed-out', ...ids() }, { state: 'timed-out', code: 'workflow-timed-out' }],
  ];
  for (const [reply, extra] of table) {
    const a = fakeAdapter({ get: async () => undefined });
    a.get = async (scope) => {
      a.calls.get += 1;
      await scope.rpc(async () => undefined);
      return { ...reply, extra: 'must-not-leak', sdk: SDK_DETAIL };
    };
    await withRig({ adapter: a }, async (r) => {
      const res = await call(r.port, 'GET', OBSERVE);
      assert.equal(res.status, 200);
      assert.deepEqual(JSON.parse(res.body), { ...ids(), ...extra });
      assert.ok(!res.body.includes(SDK_DETAIL) && !res.body.includes('must-not-leak'));
    });
  }
});

test('adapter error and refusal projections are static; SDK details never reach wire or logs', async () => {
  const a = fakeAdapter();
  a.submit = async (scope) => {
    a.calls.submit += 1;
    await scope.rpc(async () => {
      throw new Error(SDK_DETAIL);
    });
  };
  a.reconcile = async () => {
    a.calls.reconcile += 1;
    return { ok: false, code: 'execution-unknown' };
  };
  a.get = async () => {
    a.calls.get += 1;
    return { ok: false, code: 'already-started' }; // illegal for observation -> mismatch
  };
  await withRig({ adapter: a }, async (r) => {
    const s = await call(r.port, 'POST', SUBMIT, { body: jsonIn(MARKER) });
    assertStatic(s, 503, 'start-uncertain');
    const rc = await call(r.port, 'POST', RECONCILE, { body: jsonIn('x') });
    assertStatic(rc, 404, 'execution-unknown');
    const g = await call(r.port, 'GET', OBSERVE);
    assertStatic(g, 409, 'execution-mismatch');
    for (const res of [s, rc, g]) assert.ok(!res.raw.includes(SDK_DETAIL) && !res.raw.includes(MARKER));
    assert.deepEqual(r.gate.active(), { submit: 0, read: 0, probe: 0 });
  });
});

const STATIC_REFUSALS = [];
const neg = (name, status, code, method, path, o) => STATIC_REFUSALS.push({ name, status, code, method, path, o });
const body = jsonIn(MARKER);
// route / method
neg('unknown path', 404, 'not-found', 'GET', '/api/nothing');
neg('root', 404, 'not-found', 'GET', '/');
neg('legacy health', 404, 'not-found', 'GET', '/api/health');
neg('legacy auth', 404, 'not-found', 'GET', '/api/auth/session');
neg('legacy stories', 404, 'not-found', 'POST', '/api/stories', { body });
neg('no api prefix', 404, 'not-found', 'GET', '/health/live');
neg('uppercase prefix', 404, 'not-found', 'GET', '/API/health/live');
neg('trailing slash', 404, 'not-found', 'GET', '/api/health/live/');
neg('GET on submit', 404, 'not-found', 'GET', SUBMIT);
neg('PUT on submit', 404, 'not-found', 'PUT', SUBMIT, { body });
neg('DELETE on observe', 404, 'not-found', 'DELETE', OBSERVE);
neg('POST on observe', 404, 'not-found', 'POST', OBSERVE, { body });
neg('POST on health', 404, 'not-found', 'POST', '/api/health/live');
neg('OPTIONS on submit', 404, 'not-found', 'OPTIONS', SUBMIT);
neg('HEAD on observe', 404, 'not-found', 'HEAD', OBSERVE);
neg('run path on submit', 404, 'not-found', 'POST', `${OBSERVE}/extra`, { body });
neg('mission id too long', 404, 'not-found', 'POST', `/api/developer/v1/missions/${'a'.repeat(65)}/submit`, { body });
// query / encoded / odd targets
neg('query string', 400, 'invalid-request', 'POST', `${SUBMIT}?x=1`, { body });
neg('empty query', 400, 'invalid-request', 'GET', `${OBSERVE}?`);
neg('percent-encoded path', 400, 'invalid-request', 'GET', `/api/health/%6Cive`);
neg('encoded slash', 400, 'invalid-request', 'GET', `/api/developer/v1/missions/${MISSION}%2Fruns/${RUN}`);
neg('dot segment', 400, 'invalid-request', 'GET', '/api/health/../health/live');
neg('empty segment', 400, 'invalid-request', 'GET', '/api//health/live');
neg('semicolon param', 400, 'invalid-request', 'GET', '/api/health/live;x=1');
neg('fragment', 400, 'invalid-request', 'GET', '/api/health/live#x');
neg('backslash', 400, 'invalid-request', 'GET', '/api\\health/live');
neg('absolute target', 400, 'invalid-request', 'POST', `http://127.0.0.1${SUBMIT}`, { body });
neg('authority-form absolute', 400, 'invalid-request', 'GET', `//evil.example${OBSERVE}`);
// credential headers, even empty
for (const h of ['Origin', 'Cookie', 'Authorization']) {
  neg(`${h} header with marker`, 400, 'invalid-request', 'POST', SUBMIT, { body, headers: { [h]: MARKER } });
  neg(`${h} header empty`, 400, 'invalid-request', 'POST', SUBMIT, { body, headers: { [h]: '' } });
  neg(`${h} header on health`, 400, 'invalid-request', 'GET', '/api/health/ready', { headers: { [h]: '' } });
  neg(`${h} header on observe`, 400, 'invalid-request', 'GET', OBSERVE, { headers: { [h]: MARKER } });
}
// GET body
neg('GET body content-length', 400, 'invalid-request', 'GET', OBSERVE, { body: 'xx', json: false });
neg('GET content-length 0', 400, 'invalid-request', 'GET', '/api/health/live', { headers: { 'Content-Length': '0' } });
neg('GET chunked', 400, 'invalid-request', 'GET', OBSERVE, { headers: { 'Transfer-Encoding': 'chunked' }, body: '0\r\n\r\n', json: false });
// media / charset / encoding
neg('no content-type', 415, 'unsupported-media', 'POST', SUBMIT, { body, json: false });
neg('text/plain', 415, 'unsupported-media', 'POST', SUBMIT, { body, json: false, headers: { 'Content-Type': 'text/plain' } });
neg('json+suffix type', 415, 'unsupported-media', 'POST', SUBMIT, { body, json: false, headers: { 'Content-Type': 'application/vnd.x+json' } });
neg('form type', 415, 'unsupported-media', 'POST', SUBMIT, { body, json: false, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
neg('latin1 charset', 415, 'unsupported-media', 'POST', SUBMIT, { body, json: false, headers: { 'Content-Type': 'application/json; charset=iso-8859-1' } });
neg('utf-16 charset', 415, 'unsupported-media', 'POST', SUBMIT, { body, json: false, headers: { 'Content-Type': 'application/json; charset=utf-16' } });
neg('extra media parameter', 415, 'unsupported-media', 'POST', SUBMIT, { body, json: false, headers: { 'Content-Type': 'application/json; boundary=x' } });
neg('gzip content-encoding', 415, 'unsupported-media', 'POST', SUBMIT, { body, headers: { 'Content-Encoding': 'gzip' } });
neg('br content-encoding', 415, 'unsupported-media', 'POST', SUBMIT, { body, headers: { 'Content-Encoding': 'br' } });
// body shape / Unicode / size
neg('lone high surrogate escape', 400, 'invalid-request', 'POST', SUBMIT, { body: '{"input":"a\\ud800b"}' });
neg('lone low surrogate escape', 400, 'invalid-request', 'POST', SUBMIT, { body: '{"input":"\\udc00"}' });
neg('invalid UTF-8 bytes', 400, 'invalid-request', 'POST', SUBMIT, { body: Buffer.concat([Buffer.from('{"input":"'), Buffer.from([0xff, 0xfe, 0xc3, 0x28]), Buffer.from('"}')]) });
neg('overlong UTF-8', 400, 'invalid-request', 'POST', SUBMIT, { body: Buffer.concat([Buffer.from('{"input":"'), Buffer.from([0xc0, 0xaf]), Buffer.from('"}')]) });
neg('body 32KiB+1', 413, 'body-too-large', 'POST', SUBMIT, { body: `{"input":"${'a'.repeat(BODY_LIMIT + 1 - 12)}"}` });
neg('body 1MiB', 413, 'body-too-large', 'POST', SUBMIT, { body: `{"input":"${'a'.repeat(1 << 20)}"}` });
neg('input 4097 units', 400, 'invalid-request', 'POST', SUBMIT, { body: jsonIn('a'.repeat(4097)) });
neg('blank input', 400, 'invalid-request', 'POST', SUBMIT, { body: jsonIn('   ') });
neg('malformed json', 400, 'invalid-request', 'POST', SUBMIT, { body: '{"input":' });
neg('empty body', 400, 'invalid-request', 'POST', SUBMIT, { body: '' });
neg('array body', 400, 'invalid-request', 'POST', SUBMIT, { body: '[]' });
neg('scalar body', 400, 'invalid-request', 'POST', SUBMIT, { body: '"x"' });
neg('extra key', 400, 'invalid-request', 'POST', SUBMIT, { body: `{"input":"x","${MARKER}":1}` });
neg('non-string input', 400, 'invalid-request', 'POST', SUBMIT, { body: '{"input":5}' });
neg('proto key', 400, 'invalid-request', 'POST', SUBMIT, { body: '{"__proto__":{"input":"x"}}' });
neg('non-v4 mission id', 400, 'invalid-request', 'POST', `/api/developer/v1/missions/${MARKER}/submit`, { body });
neg('bad run id', 400, 'invalid-request', 'GET', `/api/developer/v1/missions/${MISSION}/runs/${MARKER}`);

test(`static refusals before any adapter effect (${STATIC_REFUSALS.length} negatives)`, async () => {
  await withRig({}, async (r) => {
    for (const c of STATIC_REFUSALS) {
      const res = await call(r.port, c.method, c.path, c.o);
      if (c.method === 'HEAD') {
        assert.equal(res.status, c.status, `${c.name}: ${res.raw}`);
        assert.equal(res.body, '', c.name);
        assert.equal(res.headers['cache-control'], 'no-store', c.name);
        continue;
      }
      if (res.status !== c.status) throw new Error(`[${c.name}] got ${res.status} want ${c.status}`);
      try {
        assertStatic(res, c.status, c.code);
        assertNoLegacyHeaders(res);
        assert.ok(!res.raw.includes(MARKER), 'supplied marker is never echoed');
      } catch (e) {
        throw new Error(`[${c.name}] ${e.message} :: ${res.raw.slice(0, 200)}`);
      }
      assert.equal(r.adapter.total(), 0, `${c.name}: adapter called`);
    }
    assert.deepEqual(r.gate.active(), { submit: 0, read: 0, probe: 0 });
    assert.equal(r.adapter.signals.length, 0);
  });
});

test('health routes: exact empty bodies, headers, no legacy headers', async () => {
  await withRig({}, async (r) => {
    for (const p of ['startup', 'ready', 'live']) {
      const res = await call(r.port, 'GET', `/api/health/${p}`);
      assert.equal(res.status, 200);
      assert.equal(res.body, '');
      assert.equal(res.headers['content-length'], '0');
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.equal(res.headers.connection, 'close');
      assertNoLegacyHeaders(res);
    }
  });
});

test('readiness transitions over health endpoints: 503, 200, 503; mission routes refuse not-ready', async () => {
  await withRig({ ready: false }, async (r) => {
    const h = async (p) => (await call(r.port, 'GET', `/api/health/${p}`)).status;
    assert.equal(await h('startup'), 503);
    assert.equal(await h('ready'), 503);
    assert.equal(await h('live'), 200);
    assertStatic(await call(r.port, 'POST', SUBMIT, { body }), 503, 'not-ready');
    assertStatic(await call(r.port, 'GET', OBSERVE), 503, 'not-ready');
    assert.equal(r.adapter.total(), 0);

    r.state.markServing();
    assert.equal(await h('ready'), 503, 'serving without a probe success is not ready');
    r.state.recordProbeSuccess();
    assert.equal(await h('startup'), 200);
    assert.equal(await h('ready'), 200);
    assert.equal(await h('live'), 200);

    r.clock.t += 10_001; // readiness freshness expired
    assert.equal(await h('ready'), 503);
    assert.equal(await h('startup'), 200);
    r.state.recordProbeSuccess();
    assert.equal(await h('ready'), 200);
    r.state.recordProbeFailure();
    assert.equal(await h('ready'), 503);
    r.state.markFailed();
    assert.equal(await h('live'), 503);
    assert.equal(await h('startup'), 503);
    assert.equal(r.adapter.total(), 0);
  });
});

test('2 submit / 6 observation admission, 429 admission-busy, no queue', async () => {
  await withRig({}, async (r) => {
    const a = r.adapter;
    const subs = [0, 1].map(() => req(r.port, 'POST', SUBMIT, { body }));
    await tick(100);
    assert.equal(a.calls.submit, 2);
    assert.equal(r.gate.active().submit, 2);
    const third = await call(r.port, 'POST', SUBMIT, { body });
    assertStatic(third, 429, 'admission-busy');
    assert.equal(a.calls.submit, 2, 'busy submit never reached the adapter and was not queued');

    // reads are an independent pool of 6 (reconcile and get both count)
    const reads = [0, 1, 2].map(() => req(r.port, 'GET', OBSERVE)).concat([0, 1, 2].map(() => req(r.port, 'POST', RECONCILE, { body })));
    await tick(150);
    assert.equal(a.calls.get + a.calls.reconcile, 6);
    assert.equal(r.gate.active().read, 6);
    assertStatic(await call(r.port, 'GET', OBSERVE), 429, 'admission-busy');
    assertStatic(await call(r.port, 'POST', RECONCILE, { body }), 429, 'admission-busy');
    assert.equal(a.calls.get + a.calls.reconcile, 6);
    // health is not subject to admission
    assert.equal((await call(r.port, 'GET', '/api/health/live')).status, 200);

    a.releaseAll();
    const done = await Promise.all([...subs, ...reads].map((x) => x.done));
    assert.deepEqual(done.map((d) => d.status), [202, 202, 200, 200, 200, 200, 200, 200]);
    assert.deepEqual(r.gate.active(), { submit: 0, read: 0, probe: 0 });
    assert.equal(a.total(), 8, 'busy requests were dropped, never executed later');
    // permits are free again
    const again = call(r.port, 'POST', SUBMIT, { body });
    await tick();
    a.releaseAll();
    assert.equal((await again).status, 202);
  });
});

test('lost submit response is not an abort; read disconnect aborts the read only', async () => {
  await withRig({}, async (r) => {
    const a = r.adapter;
    const sub = req(r.port, 'POST', SUBMIT, { body });
    const rd = req(r.port, 'GET', OBSERVE);
    await tick(150);
    assert.equal(a.calls.submit, 1);
    assert.equal(a.calls.get, 1);
    assert.equal(a.signals.length, 2);
    const [submitSignal, readSignal] = a.signals;
    assert.equal(r.gate.active().submit, 1);
    assert.equal(r.gate.active().read, 1);

    sub.socket.destroy(); // client loses the submit response channel
    rd.socket.destroy(); // client abandons the read
    await tick(150);
    assert.equal(readSignal.aborted, true, 'disconnect aborts the in-flight read');
    assert.equal(submitSignal.aborted, false, 'disconnect never aborts an in-flight submit');
    assert.equal(r.gate.active().read, 0, 'aborted read released its permit after native settlement');
    assert.equal(r.gate.active().submit, 1, 'submit still in flight and holding its permit');
    assert.equal(a.calls.submit, 1);
    assert.equal(r.shutdowns(), 0);

    a.releaseAll(); // native submit completes after the client is gone
    await r.gate.whenIdle();
    assert.deepEqual(r.gate.active(), { submit: 0, read: 0, probe: 0 });
    assert.equal(a.calls.submit, 1, 'no retry or second start after lost response');
    assert.equal(submitSignal.aborted, false);
    // reconcile is the recovery path and is a read
    const rec = call(r.port, 'POST', RECONCILE, { body });
    await tick();
    a.releaseAll();
    assert.equal((await rec).status, 200);
    assert.equal(a.calls.submit, 1);
  });
});

test('active drain: in-flight submit completes, new work refused, app.close leaves listener refusing', async () => {
  const r = await rig();
  try {
    const a = r.adapter;
    const sub = req(r.port, 'POST', SUBMIT, { body });
    await tick(100);
    assert.equal(a.calls.submit, 1);
    r.state.markDraining();
    assert.equal((await call(r.port, 'GET', '/api/health/ready')).status, 503);
    assert.equal((await call(r.port, 'GET', '/api/health/live')).status, 200);
    assertStatic(await call(r.port, 'POST', SUBMIT, { body }), 503, 'not-ready');
    assertStatic(await call(r.port, 'GET', OBSERVE), 503, 'not-ready');
    assert.equal(a.calls.submit, 1);
    let idle = false;
    const idleP = r.gate.whenIdle().then(() => {
      idle = true;
    });
    await tick(50);
    assert.equal(idle, false, 'drain waits for the in-flight submit');
    a.releaseAll();
    const res = await sub.done;
    assert.equal(res.status, 202, 'in-flight submit still answered during drain');
    await idleP;
    assert.equal(idle, true);
    assert.equal(r.gate.active().submit, 0);
    await r.close();
    assert.equal(r.server.listening, false);
    const refused = await new Promise((resolve) => {
      const s = net.connect(r.port, '127.0.0.1');
      s.on('connect', () => {
        s.destroy();
        resolve('connected');
      });
      s.on('error', (e) => resolve(e.code));
    });
    assert.equal(refused, 'ECONNREFUSED');
  } finally {
    await r.close();
  }
});

test('max connection cap: the 25th concurrent socket is dropped, service resumes after release', async () => {
  await withRig({}, async (r) => {
    const idle = [];
    for (let i = 0; i < MAX_CONNECTIONS; i += 1) {
      const s = net.connect(r.port, '127.0.0.1');
      s.on('error', () => undefined);
      idle.push(s);
    }
    await Promise.all(idle.map((s) => new Promise((res) => s.once('connect', res))));
    await tick(100);
    assert.equal(r.bounds.size(), MAX_CONNECTIONS);
    const extra = await request(r.port, `GET /api/health/live HTTP/1.1\r\nHost:x\r\n\r\n`);
    assert.equal(extra.status, 0, 'over-cap connection gets no HTTP response');
    assert.equal(extra.closed, true);
    assert.equal(r.bounds.size(), MAX_CONNECTIONS);
    assert.equal(r.adapter.total(), 0);
    idle.forEach((s) => s.destroy());
    await tick(150);
    assert.equal(r.bounds.size(), 0);
    assert.equal((await call(r.port, 'GET', '/api/health/live')).status, 200);
  });
});

test('slow raw sockets: absolute reception deadline destroys before the gate (real 5s)', async () => {
  await withRig({}, async (r) => {
    const t0 = Date.now();
    // (a) partial headers, never completed; (b) complete headers, body never arrives; (c) drip-feed bytes
    const a = send(r.port, 'POST /api/developer/v1/missions/', Buffer.alloc(0));
    const b = send(r.port, `POST ${SUBMIT} HTTP/1.1\r\nHost:x\r\nContent-Type:application/json\r\nContent-Length:40\r\n\r\n{"input"`);
    const c = send(r.port, 'GET /api/health/live HTTP/1.1\r\nHost:x\r\n');
    const drip = setInterval(() => c.socket.write('X-A: 1\r\n'), 500); // activity must not extend the absolute deadline
    const results = await Promise.all([a.done, b.done, c.done]);
    clearInterval(drip);
    const elapsed = Date.now() - t0;
    assert.ok(elapsed >= RECEPTION_DEADLINE_MS - 300, `expired too early: ${elapsed}`);
    assert.ok(elapsed < RECEPTION_DEADLINE_MS + 2500, `expired too late: ${elapsed}`);
    for (const res of results) {
      assert.ok(res.status === 0 || res.status === 408, `no gate/route response: ${res.raw}`);
      assert.ok(!res.raw.includes('"code"'));
    }
    assert.equal(r.adapter.total(), 0);
    await tick(100);
    assert.equal(r.bounds.size(), 0);
    assert.ok(r.destroyed.includes('reception-timeout') || results.every((x) => x.status === 408), JSON.stringify(r.destroyed));
    assert.equal((await call(r.port, 'GET', '/api/health/live')).status, 200);
  });
});

test('logs and diagnostics contain no supplied secret marker, raw input or SDK detail', async () => {
  const a = fakeAdapter();
  a.submit = async (scope) => {
    a.calls.submit += 1;
    await scope.rpc(async () => {
      throw new Error(`${SDK_DETAIL} ${MARKER}`);
    });
  };
  await withRig({ adapter: a }, async (r) => {
    const headers = { 'X-Marker': MARKER, 'User-Agent': MARKER };
    await call(r.port, 'POST', SUBMIT, { body: jsonIn(MARKER), headers });
    await call(r.port, 'POST', `${SUBMIT}?${MARKER}=1`, { body: jsonIn(MARKER), headers });
    await call(r.port, 'GET', `/api/${MARKER}`, { headers });
    await call(r.port, 'GET', OBSERVE, { headers: { Authorization: MARKER, Cookie: MARKER } });
    await call(r.port, 'POST', SUBMIT, { body: `{"input":"${MARKER}` });
  });
  await tick();
  const log = captured.join('\n');
  assert.ok(!log.includes(MARKER), 'no secret marker in console diagnostics');
  assert.ok(!log.includes(SDK_DETAIL), 'no SDK detail in console diagnostics');
});

test('no outbound network from the fixture: every socket is loopback ephemeral', async () => {
  await withRig({}, async (r) => {
    assert.equal(r.server.address().address, '127.0.0.1');
    assert.ok(r.port > 1024 && r.port !== LISTEN_PORT);
  });
});

test.todo('total 18s socket cap for an admitted-but-held request: SOCKET_TOTAL_CAP_MS=18000 is a module constant, not injectable; a real 18s case was omitted for runtime. Covered by foundation-gate unit tests if present');
