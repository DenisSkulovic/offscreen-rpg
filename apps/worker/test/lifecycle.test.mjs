import assert from 'node:assert/strict';
import test from 'node:test';
import { SHUTDOWN_DEADLINE_MS, STARTUP_DEADLINE_MS, createWorkerBootstrap } from '../dist/bootstrap.js';
import { Refusal, createDiagnostics } from '../dist/diagnostics.js';
import { createHealthServer, healthCode } from '../dist/health/server.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

function harness(overrides = {}) {
  const events = [];
  const timers = [];
  const listeners = { SIGTERM: new Set(), SIGINT: new Set() };
  const probeRef = {};
  const calls = { healthListen: 0, healthClose: 0, roleClose: 0, startRole: 0, listenHosts: [], listenPorts: [] };
  const roleCloseOrder = [];
  let releasePendingListen;
  const deps = {
    env: overrides.env ?? {},
    diagnostics: createDiagnostics({ write: (line) => events.push(JSON.parse(line)) }),
    createHealthServer: (probe, host, port) => {
      probeRef.probe = probe;
      calls.listenHosts.push(host);
      calls.listenPorts.push(port);
      return {
        listen: async () => {
          calls.healthListen += 1;
          if (overrides.listenError) throw overrides.listenError;
          if (overrides.pendingListen) {
            await new Promise((resolve) => {
              releasePendingListen = resolve;
            });
          }
        },
        close: async () => {
          calls.healthClose += 1;
          roleCloseOrder.push('health');
          if (overrides.close) return overrides.close();
        },
      };
    },
    startRole: async (config, signal) => {
      calls.startRole += 1;
      if (overrides.startRoleError) throw overrides.startRoleError;
      if (overrides.pendingRoleStart) {
        await new Promise((resolve, reject) => {
          const onAbort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          if (overrides.abortablePendingRoleStart !== false) {
            if (signal.aborted) onAbort();
            else signal.addEventListener('abort', onAbort, { once: true });
          }
          overrides._releaseRoleStart?.(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
          });
        });
      }
      return (
        overrides.role ?? {
          termination: new Promise(() => {}),
          isReady: () => overrides.roleReady ?? false,
          close: async () => {
            calls.roleClose += 1;
            roleCloseOrder.push('role');
            if (overrides.roleClose) return overrides.roleClose();
          },
        }
      );
    },
    signals: {
      on: (signal, fn) => listeners[signal].add(fn),
      off: (signal, fn) => listeners[signal].delete(fn),
    },
    timers: {
      setTimeout: (fn, ms) => {
        const entry = { fn, ms, cleared: false };
        timers.push(entry);
        return entry;
      },
      clearTimeout: (entry) => {
        if (entry) entry.cleared = true;
      },
    },
  };
  const bootstrap = createWorkerBootstrap(deps);
  return {
    bootstrap,
    calls,
    events,
    listeners,
    probe: () => probeRef.probe,
    signal: (name) => [...listeners[name]].forEach((fn) => fn()),
    fire: (ms) => timers.filter((t) => t.ms === ms && !t.cleared).forEach((t) => t.fn()),
    timers,
    releasePendingListen: () => {
      if (releasePendingListen) releasePendingListen();
    },
    roleCloseOrder,
  };
}

async function serve(h) {
  const exit = h.bootstrap.run();
  await tick();
  await tick();
  return { exit };
}

test('inactive scaffold never calls startRole', async () => {
  const h = harness();
  const { exit } = await serve(h);
  assert.equal(h.calls.startRole, 0);
  h.signal('SIGTERM');
  assert.equal(await exit, 0);
});

test('inactive scaffold serves health; ready stays false; SIGTERM drains and exits 0', async () => {
  const h = harness();
  const { exit } = await serve(h);
  assert.equal(h.bootstrap.state(), 'serving');
  assert.equal(h.calls.healthListen, 1);
  assert.deepEqual(h.calls.listenHosts, ['0.0.0.0']);
  assert.deepEqual(h.calls.listenPorts, [3003]);
  assert.equal(h.probe().startup(), true);
  assert.equal(h.probe().ready(), false);
  assert.equal(h.probe().live(), true);
  h.signal('SIGTERM');
  assert.equal(h.probe().ready(), false);
  h.signal('SIGINT');
  h.signal('SIGTERM');
  assert.equal(await exit, 0);
  assert.equal(h.calls.healthClose, 1);
  assert.equal(h.bootstrap.state(), 'stopped');
  assert.equal(h.listeners.SIGTERM.size + h.listeners.SIGINT.size, 0);
  assert.deepEqual(h.events.map((e) => e.event), ['startup', 'initialized', 'draining', 'stopped']);
  assert.ok(h.timers.every((t) => t.cleared));
});

test('custom health configuration is passed to the health server', async () => {
  const h = harness({ env: { WORKER_HEALTH_HOST: '127.0.0.1', WORKER_HEALTH_PORT: '4010' } });
  const { exit } = await serve(h);
  assert.deepEqual(h.calls.listenHosts, ['127.0.0.1']);
  assert.deepEqual(h.calls.listenPorts, [4010]);
  h.signal('SIGTERM');
  assert.equal(await exit, 0);
});

test('invalid config refuses startup before health listen', async () => {
  const h = harness({ env: { WORKER_HEALTH_PORT: 'not-a-port' } });
  assert.equal(await h.bootstrap.run(), 1);
  assert.equal(h.calls.healthListen, 0);
  assert.ok(h.events.some((e) => e.code?.startsWith('config-invalid')));
});

test('synchronous cleanup failure is sticky nonzero', async () => {
  const h = harness({
    close: () => {
      throw new Error('CANARY-sync');
    },
  });
  const { exit } = await serve(h);
  h.signal('SIGTERM');
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).event, 'failed');
  assert.equal(h.events.at(-1).code, 'cleanup-failed');
  assert.ok(!JSON.stringify(h.events).includes('CANARY'));
});

test('asynchronous cleanup failure is sticky nonzero', async () => {
  const h = harness({ close: () => Promise.reject(new Error('CANARY-close')) });
  const { exit } = await serve(h);
  h.signal('SIGTERM');
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).event, 'failed');
  assert.equal(h.events.at(-1).code, 'cleanup-failed');
  assert.ok(!JSON.stringify(h.events).includes('CANARY'));
});

test('shutdown deadline from first intent fails nonzero despite pending close', async () => {
  const h = harness({ close: () => new Promise(() => {}) });
  const { exit } = await serve(h);
  h.signal('SIGTERM');
  h.signal('SIGINT');
  await tick();
  h.fire(SHUTDOWN_DEADLINE_MS);
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).code, 'shutdown-deadline');
  assert.equal(h.listeners.SIGTERM.size + h.listeners.SIGINT.size, 0);
  assert.ok(h.timers.every((t) => t.cleared));
  assert.equal(h.events.filter((e) => e.event === 'failed').length, 1);
});

test('late cleanup completion does not change shutdown-deadline outcome', async () => {
  const h = harness({
    close: () => new Promise((resolve) => setTimeout(resolve, 50)),
  });
  const { exit } = await serve(h);
  h.signal('SIGTERM');
  await tick();
  h.fire(SHUTDOWN_DEADLINE_MS);
  assert.equal(await exit, 1);
  assert.equal(h.bootstrap.state(), 'failed');
  const failedBefore = h.events.filter((e) => e.event === 'failed').length;
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(h.bootstrap.state(), 'failed');
  assert.equal(h.events.filter((e) => e.event === 'failed').length, failedBefore);
  assert.equal(h.events.filter((e) => e.event === 'stopped').length, 0);
});

test('startup listen failure fails nonzero', async () => {
  const h = harness({ listenError: new Refusal('listen-failed') });
  const exit = h.bootstrap.run();
  await tick();
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).code, 'listen-failed');
});

test('pending startup expires on startup deadline', async () => {
  const h = harness({ pendingListen: true });
  const exit = h.bootstrap.run();
  await tick();
  assert.equal(h.bootstrap.state(), 'starting');
  assert.equal(h.events.filter((e) => e.event === 'initialized').length, 0);
  h.fire(STARTUP_DEADLINE_MS);
  await tick();
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).code, 'startup-deadline');
  assert.ok(h.timers.every((t) => t.cleared || t.ms === SHUTDOWN_DEADLINE_MS));
});

test('configured startup budget reaches the startup timer', async () => {
  const customStartupMs = 120_000;
  const h = harness({ env: { WORKER_STARTUP_TIMEOUT_MS: String(customStartupMs) }, pendingListen: true });
  const exit = h.bootstrap.run();
  await tick();
  assert.ok(h.timers.some((t) => t.ms === customStartupMs && !t.cleared));
  h.fire(customStartupMs);
  await tick();
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).code, 'startup-deadline');
});

test('configured shutdown budget reaches the shutdown timer', async () => {
  const customShutdownMs = 50_000;
  const h = harness({
    env: { WORKER_SHUTDOWN_TIMEOUT_MS: String(customShutdownMs) },
    close: () => new Promise(() => {}),
  });
  const { exit } = await serve(h);
  h.signal('SIGTERM');
  await tick();
  assert.ok(h.timers.some((t) => t.ms === customShutdownMs && !t.cleared));
  h.fire(customShutdownMs);
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).code, 'shutdown-deadline');
});

test('signal during pending startup skips initialized and still closes server', async () => {
  const h = harness({ pendingListen: true });
  const exit = h.bootstrap.run();
  await tick();
  h.signal('SIGTERM');
  h.releasePendingListen();
  await tick();
  assert.equal(h.events.some((e) => e.event === 'initialized'), false);
  assert.equal(await exit, 0);
  assert.equal(h.calls.healthClose, 1);
});

test('closing during pending server startup prevents a later listening socket', async () => {
  const probe = { startup: () => false, ready: () => false, live: () => true };
  let releaseLookup;
  const server = createHealthServer(probe, 'fixture-delayed.local', 0, {
    lookup: (_hostname, _options, callback) => {
      releaseLookup = () => callback(null, '127.0.0.1', 4);
    },
  });
  const listenPending = server.listen();
  await tick();
  assert.equal(typeof releaseLookup, 'function');
  assert.equal(server.server.listening, false);
  await server.close();
  await assert.rejects(listenPending, (error) => error.code === 'ERR_SERVER_NOT_RUNNING');
  assert.equal(server.server.listening, false);
  const listenAgain = server.listen();
  await tick();
  assert.equal(typeof releaseLookup, 'function');
  releaseLookup();
  await listenAgain;
  try {
    assert.equal(server.server.listening, true);
  } finally {
    await server.close();
  }
});

const PROBE_ENV = {
  WORKER_ROLE: 'temporal-probe',
  TEMPORAL_ADDRESS: '127.0.0.1:7233',
  TEMPORAL_NAMESPACE: 'default',
  TEMPORAL_TASK_QUEUE: 'offscreen-worker-probe',
};

test('temporal-probe invokes startRole once and reflects role readiness', async () => {
  const h = harness({ env: PROBE_ENV, roleReady: true });
  const { exit } = await serve(h);
  assert.equal(h.calls.startRole, 1);
  assert.equal(h.bootstrap.state(), 'serving');
  assert.equal(h.probe().startup(), true);
  assert.equal(h.probe().ready(), true);
  h.signal('SIGTERM');
  assert.equal(h.probe().ready(), false);
  assert.equal(await exit, 0);
  assert.equal(h.calls.roleClose, 1);
  assert.deepEqual(h.roleCloseOrder, ['role', 'health']);
});

test('SIGTERM during pending role startup skips serving and still closes role', async () => {
  let release;
  const h = harness({
    env: PROBE_ENV,
    pendingRoleStart: true,
    abortablePendingRoleStart: false,
    _releaseRoleStart: (r) => {
      release = r;
    },
  });
  const exit = h.bootstrap.run();
  await tick();
  h.signal('SIGTERM');
  release();
  await tick();
  assert.equal(h.events.some((e) => e.event === 'initialized'), false);
  assert.equal(await exit, 0);
  assert.equal(h.calls.roleClose, 1);
});

test('unexpected role termination fails nonzero', async () => {
  let resolveTermination;
  const h = harness({
    env: PROBE_ENV,
    role: {
      termination: new Promise((resolve) => {
        resolveTermination = resolve;
      }),
      isReady: () => true,
      close: async () => {},
    },
  });
  const { exit } = await serve(h);
  resolveTermination();
  await tick();
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).code, 'role-terminated');
});

test('role cleanup failure still closes health and exits nonzero', async () => {
  const h = harness({
    env: PROBE_ENV,
    roleClose: () => Promise.reject(new Error('role-close')),
  });
  const { exit } = await serve(h);
  h.signal('SIGTERM');
  assert.equal(await exit, 1);
  assert.equal(h.calls.healthClose, 1);
  assert.equal(h.events.at(-1).code, 'cleanup-failed');
});

test('stalled role startup hits startup deadline', async () => {
  const h = harness({ env: PROBE_ENV, pendingRoleStart: true });
  const exit = h.bootstrap.run();
  await tick();
  h.fire(STARTUP_DEADLINE_MS);
  await tick();
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).code, 'startup-deadline');
});

test('stalled role close hits shutdown deadline', async () => {
  const h = harness({
    env: PROBE_ENV,
    roleClose: () => new Promise(() => {}),
  });
  const { exit } = await serve(h);
  h.signal('SIGTERM');
  await tick();
  h.fire(SHUTDOWN_DEADLINE_MS);
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).code, 'shutdown-deadline');
});

test('health routing is fixed; other paths and methods are 404', async () => {
  const probe = { startup: () => true, ready: () => false, live: () => true };
  assert.equal(healthCode('GET', '/startup', probe), 200);
  assert.equal(healthCode('GET', '/ready', probe), 503);
  assert.equal(healthCode('GET', '/live', probe), 200);
  for (const [m, u] of [['GET', '/'], ['GET', '/ready?x=1'], ['POST', '/live'], ['GET', '/metrics'], [undefined, undefined]]) {
    assert.equal(healthCode(m, u, probe), 404);
  }
  const server = createHealthServer(probe, '127.0.0.1', 0);
  await server.listen();
  try {
    const { port } = server.server.address();
    const get = async (p) => {
      const r = await fetch(`http://127.0.0.1:${port}${p}`);
      assert.equal((await r.text()).length, 0);
      return r.status;
    };
    assert.equal(await get('/live'), 200);
    assert.equal(await get('/startup'), 200);
    assert.equal(await get('/ready'), 503);
    assert.equal(await get('/other'), 404);
  } finally {
    await server.close();
  }
});