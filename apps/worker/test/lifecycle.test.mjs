import assert from 'node:assert/strict';
import test from 'node:test';
import { Refusal, createDiagnostics } from '../dist/diagnostics.js';
import { SHUTDOWN_DEADLINE_MS, STARTUP_DEADLINE_MS, createDaemon } from '../dist/runtime/daemon.js';
import { createHealthServer, healthCode } from '../dist/runtime/health.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

function harness(overrides = {}) {
  const events = [];
  const timers = [];
  const listeners = { SIGTERM: new Set(), SIGINT: new Set() };
  const probeRef = {};
  const calls = { healthListen: 0, healthClose: 0 };
  const deps = {
    env: overrides.env ?? {},
    diagnostics: createDiagnostics({ write: (line) => events.push(JSON.parse(line)) }),
    createHealthServer: (probe) => {
      probeRef.probe = probe;
      return {
        listen: async () => {
          calls.healthListen += 1;
          if (overrides.listenError) throw overrides.listenError;
        },
        close: async () => {
          calls.healthClose += 1;
          if (overrides.close) return overrides.close();
        },
      };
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
  const daemon = createDaemon(deps);
  return {
    daemon,
    calls,
    events,
    listeners,
    probe: () => probeRef.probe,
    signal: (name) => [...listeners[name]].forEach((fn) => fn()),
    fire: (ms) => timers.filter((t) => t.ms === ms && !t.cleared).forEach((t) => t.fn()),
    timers,
  };
}

async function serve(h) {
  const exit = h.daemon.run();
  await tick();
  await tick();
  return { exit };
}

test('inactive scaffold serves health; ready stays false; SIGTERM drains and exits 0', async () => {
  const h = harness();
  const { exit } = await serve(h);
  assert.equal(h.daemon.state(), 'serving');
  assert.equal(h.calls.healthListen, 1);
  assert.equal(h.probe().startup(), true);
  assert.equal(h.probe().ready(), false);
  assert.equal(h.probe().live(), true);
  h.signal('SIGTERM');
  assert.equal(h.probe().ready(), false);
  h.signal('SIGINT');
  h.signal('SIGTERM');
  assert.equal(await exit, 0);
  assert.equal(h.calls.healthClose, 1);
  assert.equal(h.daemon.state(), 'stopped');
  assert.equal(h.listeners.SIGTERM.size + h.listeners.SIGINT.size, 0);
  assert.deepEqual(h.events.map((e) => e.event), ['startup', 'initialized', 'draining', 'stopped']);
  assert.ok(h.timers.every((t) => t.cleared));
});

test('credential env refuses startup before health listen', async () => {
  const h = harness({ env: { OPENAI_API_KEY: 'x' } });
  assert.equal(await h.daemon.run(), 1);
  assert.equal(h.calls.healthListen, 0);
  assert.equal(h.events.at(-1).code, 'config-credential-refused');
});

test('cleanup failure is sticky nonzero', async () => {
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
  await tick();
  h.fire(SHUTDOWN_DEADLINE_MS);
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).code, 'shutdown-deadline');
});

test('startup deadline fails nonzero', async () => {
  const h = harness({ listenError: new Refusal('listen-failed') });
  const exit = h.daemon.run();
  await tick();
  h.fire(STARTUP_DEADLINE_MS);
  await tick();
  assert.equal(await exit, 1);
  assert.ok(h.events.some((e) => e.code === 'listen-failed' || e.code === 'startup-deadline'));
});

test('health routing is fixed; other paths and methods are 404', async () => {
  const probe = { startup: () => true, ready: () => false, live: () => true };
  assert.equal(healthCode('GET', '/startup', probe), 200);
  assert.equal(healthCode('GET', '/ready', probe), 503);
  assert.equal(healthCode('GET', '/live', probe), 200);
  for (const [m, u] of [['GET', '/'], ['GET', '/ready?x=1'], ['POST', '/live'], ['GET', '/metrics'], [undefined, undefined]]) {
    assert.equal(healthCode(m, u, probe), 404);
  }
  const server = createHealthServer(probe, 0, '127.0.0.1');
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