import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import {
  API_CONNECTION_EXTRAS,
  CONNECT_TIMEOUT_MS,
  LISTEN_HOST,
  LISTEN_PORT,
  SHUTDOWN_DEADLINE_MS,
  STARTUP_DEADLINE_MS,
  runFoundation,
} from '../dist/src/foundation/lifecycle.js';
import { FOUNDATION_STATE, OPERATION_GATE } from '../dist/src/foundation/app.module.js';
import { parseProbeKind } from '../dist/src/foundation/health/probe.js';

// ---------------------------------------------------------------- fixtures

const NS = 'offscreen-dev-1';
const NS_ID = '11111111-1111-4111-8111-111111111111';
const POD_UID = '22222222-2222-4222-8222-222222222222';
const SECRET = 'LEAK-sdk-secret-text-9f3a';
const STATIC_CODES = new Set([
  'config-refused',
  'startup-timeout',
  'startup-failed',
  'connect-timeout',
  'connect-failed',
  'namespace-mismatch',
  'namespace-unverified',
  'transport-bounds-refused',
  'listen-failed',
  'operation-stuck',
  'signal',
  'shutdown-deadline',
  'app-close-failed',
  'connection-close-failed',
  'stopped',
]);

const goodEnv = () => ({
  OFFSCREEN_API_FOUNDATION_PROFILE: 'synthetic-e1',
  OFFSCREEN_API_FOUNDATION_NAMESPACE: NS,
  OFFSCREEN_API_FOUNDATION_NAMESPACE_ID: NS_ID,
  OFFSCREEN_API_FOUNDATION_ADDRESS: 'temporal-frontend.offscreen-dev-temporal.svc.cluster.local:7233',
  OFFSCREEN_API_FOUNDATION_QUEUE: 'agent-worker-e1-v1',
  OFFSCREEN_API_FOUNDATION_POD_UID: POD_UID,
  OFFSCREEN_API_FOUNDATION_POD_NAME: 'api-0',
});

const nsResponse = (overrides = {}) => ({
  namespaceInfo: { name: NS, id: NS_ID, state: 1, ...overrides },
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = async () => {
  for (let i = 0; i < 25; i += 1) await new Promise((r) => setImmediate(r));
};

function fakeClock() {
  const all = [];
  const clock = {
    t: 0,
    wall: 1_700_000_000_000,
    all,
    now: () => clock.t,
    wallNow: () => clock.wall,
    setTimer(fn, ms) {
      const h = { fn, ms, cleared: false, fired: false };
      all.push(h);
      return h;
    },
    clearTimer(h) {
      h.cleared = true;
    },
    live: (ms) => all.filter((x) => !x.cleared && !x.fired && (ms === undefined || x.ms === ms)),
    advance(ms) {
      clock.t += ms;
      clock.wall += ms;
    },
    fire(ms) {
      const h = clock.live(ms)[0];
      assert.ok(h, `no live timer of ${ms}ms`);
      h.fired = true;
      h.fn();
    },
  };
  return clock;
}

function fakeSignals() {
  const handlers = new Map();
  return {
    handlers,
    on: (s, h) => void (handlers.get(s) ?? handlers.set(s, new Set()).get(s)).add(h),
    off: (s, h) => void handlers.get(s)?.delete(h),
    emit(s) {
      for (const h of [...(handlers.get(s) ?? [])]) h();
    },
    count: () => [...handlers.values()].reduce((n, set) => n + set.size, 0),
  };
}

function findProvider(module, token) {
  for (const p of module.providers ?? []) if (p.provide === token) return p.useValue;
  for (const m of module.imports ?? []) {
    const found = findProvider(m, token);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Build the full fake world around runFoundation. */
function world(opts = {}) {
  const clock = fakeClock();
  const signals = fakeSignals();
  const events = [];
  const diagnostics = [];
  const exits = [];
  const w = {
    clock,
    signals,
    events,
    diagnostics,
    exits,
    connectCalls: 0,
    describeCalls: [],
    createConnectionOptions: [],
    createAppCalls: 0,
    listenCalls: [],
    appCloseCalls: 0,
    ownerCloseCalls: 0,
    prefix: [],
    uses: 0,
    missionConfig: undefined,
    module: undefined,
    state: undefined,
    gate: undefined,
    describe: opts.describe ?? (async () => nsResponse()),
    connect: opts.connect ?? (async () => w.native),
    createApp: opts.createApp ?? (async () => w.app),
    listen: opts.listen ?? (async () => undefined),
    appClose: opts.appClose ?? (async () => undefined),
    ownerClose: opts.ownerClose ?? (async () => undefined),
  };
  w.native = {
    workflowService: {
      describeNamespace: (req) => {
        w.describeCalls.push(req);
        return w.describe(req);
      },
    },
  };
  const server = new http.Server();
  server.closeIdleConnections = () => events.push('closeIdleConnections');
  w.server = server;
  w.app = {
    setGlobalPrefix: (p) => void (w.prefix.push(p), events.push('setGlobalPrefix')),
    use: () => void (w.uses++, events.push('use')),
    getHttpServer: () => server,
    listen: (port, host) => {
      w.listenCalls.push([port, host]);
      events.push('listen');
      return w.listen(port, host);
    },
    close: () => {
      w.appCloseCalls++;
      events.push('app.close');
      w.atAppClose = {
        phase: w.state?.phase,
        ready: w.state?.ready(),
        refusal: w.gate?.tryAcquire('read'),
        readinessTimersLive: clock.live(5000).length,
        active: w.gate?.active(),
      };
      return w.appClose();
    },
  };
  w.owner = {
    connection: {
      withAbortSignal: (_signal, fn) => fn(),
      withDeadline: (_deadline, fn) => fn(),
    },
    connect: () => {
      w.connectCalls++;
      events.push('connect');
      return w.connect();
    },
    close: () => {
      w.ownerCloseCalls++;
      events.push('owner.close');
      return w.ownerClose();
    },
  };
  const deps = {
    env: opts.env ?? goodEnv(),
    signals,
    clock,
    createConnection: (options) => {
      w.createConnectionOptions.push(options);
      events.push('createConnection');
      if (opts.createConnectionThrows) throw new Error(SECRET);
      return w.owner;
    },
    createMissionClient: (config) => {
      w.missionConfig = config;
      return { tag: 'fake-adapter' };
    },
    createApp: (module, options) => {
      w.createAppCalls++;
      w.module = module;
      w.nestOptions = options;
      w.state = findProvider(module, FOUNDATION_STATE);
      w.gate = findProvider(module, OPERATION_GATE);
      events.push('createApp');
      return w.createApp(module, options);
    },
    diagnostic: (code) => void diagnostics.push(code),
    exit: (code) => void exits.push(code),
  };
  w.deps = deps;
  w.run = () => {
    w.result = runFoundation(deps);
    return w.result;
  };
  return w;
}

/** Start and drive to the serving state. */
async function serving(opts) {
  const w = world(opts);
  w.run();
  await flush();
  assert.equal(w.state.phase, 'serving');
  assert.equal(w.state.ready(), true);
  return w;
}

function assertStaticDiagnostics(w) {
  for (const code of w.diagnostics) {
    assert.ok(STATIC_CODES.has(code), `non-static diagnostic ${String(code)}`);
    assert.ok(!String(code).includes(SECRET));
  }
}

// ------------------------------------------------------------------ cases

test('config refusal exits 1 before any acquisition and echoes no input', async () => {
  const env = { ...goodEnv(), DATABASE_URL: `postgres://${SECRET}` };
  const w = world({ env });
  assert.equal(await w.run(), 1);
  assert.equal(w.createConnectionOptions.length, 0);
  assert.equal(w.connectCalls, 0);
  assert.equal(w.createAppCalls, 0);
  assert.equal(w.listenCalls.length, 0);
  assert.deepEqual(w.exits, [1]);
  assert.ok(w.diagnostics.includes('config-refused'));
  assert.ok(!w.diagnostics.includes('stopped'));
  assertStaticDiagnostics(w);
  assert.equal(w.signals.count(), 0, 'signal handlers removed at finalize');
});

test('signal latch is installed (SIGINT and SIGTERM) before parse and removed after exit', async () => {
  let handlersDuringParse = -1;
  const w = world();
  const base = w.deps.env;
  w.deps.env = new Proxy(base, {
    ownKeys(target) {
      if (handlersDuringParse < 0) handlersDuringParse = w.signals.count();
      return Reflect.ownKeys(target);
    },
  });
  w.run();
  await flush();
  assert.equal(handlersDuringParse, 2);
  w.signals.emit('SIGTERM');
  assert.equal(await w.result, 0);
  assert.equal(w.signals.count(), 0);
});

test('signal before acquisition (during config parse): no connection, no app, clean exit 0', async () => {
  const w = world();
  const base = w.deps.env;
  let fired = false;
  w.deps.env = new Proxy(base, {
    ownKeys(target) {
      if (!fired) {
        fired = true;
        w.signals.emit('SIGTERM');
      }
      return Reflect.ownKeys(target);
    },
  });
  assert.equal(await w.run(), 0);
  assert.equal(w.createConnectionOptions.length, 0);
  assert.equal(w.connectCalls, 0);
  assert.equal(w.createAppCalls, 0);
  assert.equal(w.listenCalls.length, 0);
  assert.deepEqual(w.exits, [0]);
  assert.deepEqual(w.diagnostics, ['signal', 'stopped']);
});

test('signal after acquire (connect pending): never verified/served, late connection closed once, exit 0', async () => {
  const connect = deferred();
  const w = world({ connect: () => connect.promise });
  w.run();
  await flush();
  assert.equal(w.connectCalls, 1);
  w.signals.emit('SIGINT');
  await flush();
  assert.deepEqual(w.exits, [], 'teardown waits for the tracked late acquisition');
  assert.equal(w.ownerCloseCalls, 0);
  connect.resolve(w.native);
  assert.equal(await w.result, 0);
  assert.equal(w.describeCalls.length, 0, 'late connection never verified or used');
  assert.equal(w.createAppCalls, 0);
  assert.equal(w.listenCalls.length, 0);
  assert.equal(w.ownerCloseCalls, 1);
  assert.deepEqual(w.exits, [0]);
});

test('delayed Nest construction resolving after stop is disposed, never published or listened', async () => {
  const create = deferred();
  const w = world({ createApp: () => create.promise });
  w.run();
  await flush();
  assert.equal(w.createAppCalls, 1);
  assert.equal(w.state.phase, 'starting');
  w.signals.emit('SIGTERM');
  await flush();
  assert.deepEqual(w.exits, []);
  create.resolve(w.app);
  assert.equal(await w.result, 0);
  assert.equal(w.listenCalls.length, 0);
  assert.equal(w.prefix.length, 0, 'late app never configured');
  assert.equal(w.appCloseCalls, 1, 'late app disposed once');
  assert.equal(w.ownerCloseCalls, 1);
  assert.notEqual(w.state.phase, 'serving');
  assert.equal(w.state.startup(), false, 'never published serving');
  assert.deepEqual(w.events.slice(-2), ['app.close', 'owner.close']);
});

test('signal during listen: not published, app closed once after listen settles, exit 0', async () => {
  const listen = deferred();
  const w = world({ listen: () => listen.promise });
  w.run();
  await flush();
  assert.equal(w.listenCalls.length, 1);
  assert.equal(w.state.ready(), false);
  w.signals.emit('SIGTERM');
  await flush();
  assert.deepEqual(w.exits, []);
  listen.resolve(undefined);
  assert.equal(await w.result, 0);
  assert.equal(w.state.startup(), false, 'serving never published');
  assert.equal(w.state.ready(), false);
  assert.equal(w.appCloseCalls, 1);
  assert.equal(w.ownerCloseCalls, 1);
  assert.equal(w.clock.live(5000).length, 0, 'no readiness timer started');
});

test('signal during an active request: gate closed first, close waits for the admitted chain, exact order', async () => {
  const w = await serving();
  const acquired = w.gate.tryAcquire('read');
  assert.equal(acquired.ok, true);
  const chain = deferred();
  acquired.permit.settleWith(chain.promise);

  w.signals.emit('SIGTERM');
  assert.equal(w.state.ready(), false, 'unready immediately');
  assert.equal(w.state.phase, 'draining');
  assert.equal(w.gate.tryAcquire('read').status, 503);
  assert.equal(w.clock.live(5000).length, 0, 'readiness timer stopped immediately');
  await flush();
  assert.equal(w.appCloseCalls, 0, 'app.close waits for the admitted request');
  assert.equal(w.ownerCloseCalls, 0);
  assert.ok(!w.events.includes('closeIdleConnections'));
  assert.deepEqual(w.exits, []);

  chain.resolve(undefined);
  assert.equal(await w.result, 0);
  assert.deepEqual(w.events.slice(w.events.indexOf('listen') + 1), [
    'closeIdleConnections',
    'app.close',
    'owner.close',
  ]);
  assert.equal(w.appCloseCalls, 1);
  assert.equal(w.ownerCloseCalls, 1);
  // state observed from inside app.close
  assert.equal(w.atAppClose.phase, 'draining');
  assert.equal(w.atAppClose.ready, false);
  assert.equal(w.atAppClose.refusal.status, 503);
  assert.equal(w.atAppClose.readinessTimersLive, 0);
  assert.deepEqual(w.atAppClose.active, { submit: 0, read: 0, probe: 0 });
  assert.deepEqual(w.exits, [0]);
  assert.deepEqual(w.diagnostics, ['signal', 'stopped']);
});

test('exactly-once ordering for a plain signal at rest', async () => {
  const w = await serving();
  w.signals.emit('SIGINT');
  assert.equal(await w.result, 0);
  assert.equal(w.appCloseCalls, 1);
  assert.equal(w.ownerCloseCalls, 1);
  assert.deepEqual(w.events.slice(w.events.indexOf('listen') + 1), [
    'closeIdleConnections',
    'app.close',
    'owner.close',
  ]);
  assert.deepEqual(w.exits, [0]);
});

test('repeated signal is ignored: one diagnostic, one close sequence, one exit', async () => {
  const w = await serving();
  w.signals.emit('SIGTERM');
  w.signals.emit('SIGTERM');
  w.signals.emit('SIGINT');
  assert.equal(await w.result, 0);
  w.signals.emit('SIGTERM');
  await flush();
  assert.equal(w.diagnostics.filter((c) => c === 'signal').length, 1);
  assert.equal(w.appCloseCalls, 1);
  assert.equal(w.ownerCloseCalls, 1);
  assert.equal(w.clock.live(SHUTDOWN_DEADLINE_MS).length, 0);
  assert.deepEqual(w.exits, [0]);
});

test('rejected startup (Nest creation) exits 1, closes the connection once, leaks no error text', async () => {
  const w = world({
    createApp: async () => {
      throw new Error(SECRET);
    },
  });
  assert.equal(await w.run(), 1);
  assert.equal(w.listenCalls.length, 0);
  assert.equal(w.ownerCloseCalls, 1);
  assert.deepEqual(w.exits, [1]);
  assert.ok(w.diagnostics.includes('startup-failed'));
  assert.ok(!w.diagnostics.includes('stopped'));
  assertStaticDiagnostics(w);
});

test('rejected connect, thrown createConnection, rejected listen and describe failure: static codes only, nonzero', async () => {
  const cases = [
    [{ connect: async () => Promise.reject(new Error(SECRET)) }, 'connect-failed'],
    [{ createConnectionThrows: true }, 'connect-failed'],
    [{ listen: async () => Promise.reject(new Error(SECRET)) }, 'listen-failed'],
    [{ describe: async () => Promise.reject(new Error(SECRET)) }, 'namespace-unverified'],
  ];
  for (const [opts, code] of cases) {
    const w = world(opts);
    assert.equal(await w.run(), 1, code);
    assert.ok(w.diagnostics.includes(code), code);
    assert.ok(!w.diagnostics.includes('stopped'), code);
    assert.equal(w.listenCalls.length, code === 'listen-failed' ? 1 : 0, code);
    assertStaticDiagnostics(w);
  }
});

test('connect timeout then late resolution: nonzero, connection disposed once, never verified', async () => {
  const connect = deferred();
  const w = world({ connect: () => connect.promise });
  w.run();
  await flush();
  w.clock.fire(CONNECT_TIMEOUT_MS);
  await flush();
  assert.ok(w.diagnostics.includes('connect-timeout'));
  connect.resolve(w.native);
  assert.equal(await w.result, 1);
  assert.equal(w.describeCalls.length, 0);
  assert.equal(w.ownerCloseCalls, 1);
  assert.equal(w.createAppCalls, 0);
});

test('absolute startup deadline fails the generation nonzero', async () => {
  const w = world({ listen: () => new Promise(() => {}) });
  w.run();
  await flush();
  w.clock.fire(STARTUP_DEADLINE_MS);
  await flush();
  assert.ok(w.diagnostics.includes('startup-timeout'));
  assert.equal(w.state.startup(), false);
  // hung listen never settles: hard deadline bounds it
  w.clock.fire(SHUTDOWN_DEADLINE_MS);
  assert.equal(await w.result, 1);
  assert.equal(w.ownerCloseCalls, 0, 'unsettled borrower: connection never falsely released');
  assert.ok(!w.diagnostics.includes('stopped'));
});

test('connection options are API-explicit and listen is the literal 127.0.0.1:3004 only after verification', async () => {
  const w = await serving();
  assert.equal(w.createConnectionOptions.length, 1);
  const o = w.createConnectionOptions[0];
  assert.equal(o.namespace, NS);
  assert.equal(o.connectTimeout, 5000);
  assert.equal(o.address, 'temporal-frontend.offscreen-dev-temporal.svc.cluster.local:7233');
  assert.deepEqual(o.channelArgs, API_CONNECTION_EXTRAS.channelArgs);
  assert.equal(o.channelArgs['grpc.enable_retries'], 0);
  assert.equal(o.channelArgs['grpc.max_receive_message_length'], 1_048_576);
  assert.deepEqual(o.interceptors, []);
  assert.equal(LISTEN_HOST, '127.0.0.1');
  assert.equal(LISTEN_PORT, 3004);
  assert.deepEqual(w.listenCalls, [[3004, '127.0.0.1']]);
  assert.deepEqual(w.prefix, ['api']);
  assert.equal(w.uses, 1);
  assert.equal(w.nestOptions.bodyParser, false);
  // exact namespace asked, before app creation and listen
  assert.deepEqual(w.describeCalls[0], { namespace: NS });
  const order = w.events;
  assert.ok(order.indexOf('connect') < order.indexOf('createApp'));
  assert.ok(order.indexOf('createApp') < order.indexOf('setGlobalPrefix'));
  assert.ok(order.indexOf('use') < order.indexOf('listen'));
  assert.equal(order.filter((e) => e === 'listen').length, 1);
  assert.equal(w.state.ready(), true);
  assert.equal(w.state.startup(), true);
  w.signals.emit('SIGTERM');
  await w.result;
});

test('serving is not published until listen resolves', async () => {
  const listen = deferred();
  const w = world({ listen: () => listen.promise });
  w.run();
  await flush();
  assert.equal(w.state.phase, 'starting');
  assert.equal(w.state.ready(), false);
  assert.equal(w.gate.tryAcquire('read').status, 503);
  listen.resolve(undefined);
  await flush();
  assert.equal(w.state.phase, 'serving');
  assert.equal(w.state.ready(), true);
  w.signals.emit('SIGTERM');
  await w.result;
});

test('namespace mismatch at startup fails the generation: no app, no listen, nonzero', async () => {
  for (const wrong of [{ id: '33333333-3333-4333-8333-333333333333' }, { name: 'offscreen-dev-2' }, { state: 3 }]) {
    const w = world({ describe: async () => nsResponse(wrong) });
    assert.equal(await w.run(), 1);
    assert.equal(w.createAppCalls, 0);
    assert.equal(w.listenCalls.length, 0);
    assert.equal(w.ownerCloseCalls, 1);
    assert.ok(!w.diagnostics.includes('stopped'));
    assert.ok(w.diagnostics.includes('namespace-mismatch') || w.diagnostics.includes('namespace-unverified'));
    assertStaticDiagnostics(w);
  }
  const w = world({ describe: async () => nsResponse({ id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }) });
  await w.run();
  assert.deepEqual(w.diagnostics.slice(0, 1), ['namespace-mismatch']);
});

test('adapter onNamespaceMismatch while serving fails the generation nonzero and is unready/not live', async () => {
  const w = await serving();
  w.missionConfig.onNamespaceMismatch();
  assert.equal(w.state.ready(), false);
  assert.equal(w.state.live(), false);
  assert.equal(await w.result, 1);
  assert.ok(w.diagnostics.includes('namespace-mismatch'));
  assert.ok(!w.diagnostics.includes('stopped'));
  assert.equal(w.appCloseCalls, 1);
  assert.equal(w.ownerCloseCalls, 1);
});

test('periodic readiness mismatch is fatal and nonzero', async () => {
  const w = await serving();
  w.describe = async () => nsResponse({ id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' });
  w.clock.advance(5000);
  w.clock.fire(5000);
  assert.equal(await w.result, 1);
  assert.equal(w.state.ready(), false);
  assert.ok(w.diagnostics.includes('namespace-mismatch'));
});

test('readiness probe is a single serial timer: none overlaps and next is scheduled only after completion', async () => {
  const w = await serving();
  assert.equal(w.clock.live(5000).length, 1);
  const pendingProbe = deferred();
  w.describe = () => pendingProbe.promise;
  w.clock.advance(5000);
  w.clock.fire(5000);
  await flush();
  assert.equal(w.describeCalls.length, 2);
  // in flight: only the probe's own scope timers (operation budget + rpc cap, both 5000ms); no readiness timer
  assert.equal(w.clock.live(5000).length, 2, 'no readiness timer while a probe is in flight');
  assert.equal(w.gate.tryAcquireProbe(), undefined, 'probe custody exclusive');
  pendingProbe.resolve(nsResponse());
  await flush();
  assert.equal(w.clock.live(5000).length, 1);
  assert.equal(w.state.ready(), true);
  w.signals.emit('SIGTERM');
  await w.result;
});

test('stale readiness (>10s without success) is unready and a later success restores it', async () => {
  const w = await serving();
  const pendingProbe = deferred();
  w.describe = () => pendingProbe.promise;
  w.clock.advance(5000);
  w.clock.fire(5000);
  await flush();
  assert.equal(w.state.ready(), true, 'still fresh at 5s');
  w.clock.advance(5000);
  assert.equal(w.state.ready(), true, 'exactly 10s is still fresh');
  w.clock.advance(1);
  assert.equal(w.state.ready(), false, '>10s since last success is unready');
  assert.equal(w.gate.tryAcquire('read').status, 503);
  assert.equal(w.state.live(), true, 'liveness stays local');
  pendingProbe.resolve(nsResponse());
  await flush();
  assert.equal(w.state.ready(), true);
  w.signals.emit('SIGTERM');
  await w.result;
});

test('any probe failure is immediately unready; next success restores', async () => {
  const w = await serving();
  w.describe = async () => Promise.reject(new Error(SECRET));
  w.clock.advance(5000);
  w.clock.fire(5000);
  await flush();
  assert.equal(w.state.ready(), false);
  assert.equal(w.clock.live(5000).length, 1, 'probing continues');
  assertStaticDiagnostics(w);
  w.describe = async () => nsResponse();
  w.clock.advance(5000);
  w.clock.fire(5000);
  await flush();
  assert.equal(w.state.ready(), true);
  w.signals.emit('SIGTERM');
  assert.equal(await w.result, 0);
});

test('app.close failure: nonzero, connection still closed once, no clean claim, static code', async () => {
  const w = await serving({ appClose: async () => Promise.reject(new Error(SECRET)) });
  w.signals.emit('SIGTERM');
  assert.equal(await w.result, 1);
  assert.equal(w.appCloseCalls, 1);
  assert.equal(w.ownerCloseCalls, 1);
  assert.ok(w.diagnostics.includes('app-close-failed'));
  assert.ok(!w.diagnostics.includes('stopped'));
  assertStaticDiagnostics(w);
  assert.deepEqual(w.exits, [1]);
});

test('owner.close failure: nonzero, no clean claim, static code', async () => {
  const w = await serving({ ownerClose: async () => Promise.reject(new Error(SECRET)) });
  w.signals.emit('SIGTERM');
  assert.equal(await w.result, 1);
  assert.equal(w.ownerCloseCalls, 1);
  assert.ok(w.diagnostics.includes('connection-close-failed'));
  assert.ok(!w.diagnostics.includes('stopped'));
  assertStaticDiagnostics(w);
  assert.deepEqual(w.exits, [1]);
});

test('stuck operation at hard deadline: nonzero, app/owner close never called, no clean claim', async () => {
  const w = await serving();
  const acquired = w.gate.tryAcquire('submit');
  assert.equal(acquired.ok, true);
  acquired.permit.settleWith(new Promise(() => {})); // never settles
  w.signals.emit('SIGTERM');
  await flush();
  assert.deepEqual(w.exits, []);
  assert.equal(w.clock.live(SHUTDOWN_DEADLINE_MS).length, 1);
  w.clock.fire(SHUTDOWN_DEADLINE_MS);
  assert.equal(await w.result, 1);
  assert.deepEqual(w.exits, [1]);
  assert.equal(w.ownerCloseCalls, 0, 'connection never falsely released');
  assert.equal(w.appCloseCalls, 0);
  assert.ok(w.diagnostics.includes('shutdown-deadline'));
  assert.ok(!w.diagnostics.includes('stopped'));
  await flush();
  assert.deepEqual(w.exits, [1], 'exactly one exit');
  assert.equal(w.ownerCloseCalls, 0);
});

test('hung app.close at hard deadline: nonzero and owner.close never called', async () => {
  const w = await serving({ appClose: () => new Promise(() => {}) });
  w.signals.emit('SIGTERM');
  await flush();
  assert.equal(w.appCloseCalls, 1);
  w.clock.fire(SHUTDOWN_DEADLINE_MS);
  assert.equal(await w.result, 1);
  assert.equal(w.ownerCloseCalls, 0);
  assert.ok(!w.diagnostics.includes('stopped'));
});

test('reportStuck on a permit triggers shutdown with nonzero exit and failed liveness', async () => {
  const w = await serving();
  const acquired = w.gate.tryAcquire('read');
  const chain = deferred();
  acquired.permit.settleWith(chain.promise);
  acquired.permit.reportStuck();
  assert.equal(w.state.live(), false);
  assert.equal(w.state.ready(), false);
  assert.ok(w.diagnostics.includes('operation-stuck'));
  await flush();
  assert.equal(w.appCloseCalls, 0, 'still waits for the unsettled operation');
  chain.resolve(undefined);
  assert.equal(await w.result, 1);
  assert.equal(w.appCloseCalls, 1);
  assert.equal(w.ownerCloseCalls, 1);
  assert.ok(!w.diagnostics.includes('stopped'));
});

test('diagnostics are only static codes across a failing run (no env, id, pod or SDK text)', async () => {
  const w = world({
    describe: async () => Promise.reject(Object.assign(new Error(SECRET), { code: SECRET })),
    ownerClose: async () => Promise.reject(new Error(SECRET)),
  });
  await w.run();
  assert.ok(w.diagnostics.length > 0);
  for (const code of w.diagnostics) {
    assert.ok(STATIC_CODES.has(code));
    assert.ok(!code.includes(NS) && !code.includes(NS_ID) && !code.includes(POD_UID) && !code.includes(SECRET));
  }
});

// ------------------------------------------------------------------ probe

test('parseProbeKind accepts exactly startup|ready|live as a single argument', () => {
  assert.equal(parseProbeKind(['startup']), 'startup');
  assert.equal(parseProbeKind(['ready']), 'ready');
  assert.equal(parseProbeKind(['live']), 'live');
  for (const bad of [
    [],
    [''],
    ['READY'],
    ['health'],
    ['startup', 'ready'],
    ['/api/health/ready'],
    ['__proto__'],
    ['constructor'],
    ['ready '],
    ['http://example.com'],
  ]) {
    assert.equal(parseProbeKind(bad), null, JSON.stringify(bad));
  }
});
