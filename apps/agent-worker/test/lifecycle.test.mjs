import assert from 'node:assert/strict';
import test from 'node:test';
import { Refusal, createDiagnostics } from '../dist/diagnostics.js';
import { ENV, TASK_QUEUE, TEMPORAL_ADDRESS } from '../dist/config.js';
import { SHUTDOWN_DEADLINE_MS, STARTUP_DEADLINE_MS, createDaemon } from '../dist/runtime/daemon.js';
import { createHealthServer, healthCode } from '../dist/runtime/health.js';

const env = {
  [ENV.profile]: 'synthetic-e1',
  [ENV.namespace]: 'offscreen-dev-3',
  [ENV.namespaceId]: '0b3c1f6a-5d2e-4f7a-9c11-2e8d4b6a7c90',
  [ENV.address]: TEMPORAL_ADDRESS,
  [ENV.queue]: TASK_QUEUE,
  [ENV.podUid]: '1d2c3b4a-0000-4000-8000-123456789abc',
  [ENV.podName]: 'agent-worker-7d9f-abcde',
  [ENV.bundleSha256]: 'a'.repeat(64),
};
const tick = () => new Promise((resolve) => setImmediate(resolve));
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

function harness(overrides = {}) {
  const events = [];
  const order = [];
  const timers = [];
  const listeners = { SIGTERM: new Set(), SIGINT: new Set() };
  const status = { value: { runState: 'RUNNING', workflowPollerState: 'POLLING', activityPollerState: 'POLLING' } };
  const termination = deferred();
  const startGate = overrides.startGate ?? null;
  const calls = { open: 0, start: 0, close: 0, namespace: 0, bundle: 0, startOptions: null, runtime: 0, healthClose: 0 };
  const host = {
    client: { fake: true },
    getWorkerStatus: () => status.value,
    startWorker: async (options) => {
      calls.start += 1;
      calls.startOptions = options;
      order.push('start-called');
      if (startGate) await startGate.promise;
      order.push('start-settled');
      return { termination: termination.promise };
    },
    close: () => {
      calls.close += 1;
      order.push('close');
      if (overrides.close) return overrides.close();
      termination.resolve();
      return Promise.resolve();
    },
  };
  const probeRef = {};
  const deps = {
    env,
    distDir: '/dist',
    diagnostics: createDiagnostics({ write: (line) => events.push(JSON.parse(line)) }),
    openHost: async (options) => {
      calls.open += 1;
      calls.openOptions = options;
      if (overrides.openGate) await overrides.openGate.promise;
      return host;
    },
    installRuntime: (logger) => {
      calls.runtime += 1;
      assert.equal(typeof logger.log, 'function');
      assert.equal(calls.open, 0, 'runtime installed before native acquire');
    },
    createHealthServer: (probe) => {
      probeRef.probe = probe;
      return { listen: async () => undefined, close: async () => void (calls.healthClose += 1) };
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
    verifyBundle: async () => {
      calls.bundle += 1;
      if (overrides.bundleError) throw overrides.bundleError;
      return { codePath: '/dist/workflow-bundle.js', bundleSha256: 'a'.repeat(64) };
    },
    verifyNamespace: async () => {
      calls.namespace += 1;
      if (overrides.namespaceError) throw overrides.namespaceError;
    },
  };
  const daemon = createDaemon(deps);
  return {
    daemon,
    calls,
    events,
    order,
    status,
    termination,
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

test('serves only on native RUNNING and both pollers POLLING; SIGTERM drains and exits 0 with one close', async () => {
  const h = harness();
  const { exit } = await serve(h);
  assert.equal(h.daemon.state(), 'serving');
  assert.equal(h.calls.runtime, 1);
  assert.deepEqual(h.calls.openOptions, { address: TEMPORAL_ADDRESS, namespace: 'offscreen-dev-3' });
  assert.equal(h.probe().ready(), true);
  assert.equal(h.probe().startup(), true);
  for (const patch of [{ runState: 'INITIALIZED' }, { workflowPollerState: 'SHUTDOWN' }, { activityPollerState: 'FAILED' }]) {
    h.status.value = { runState: 'RUNNING', workflowPollerState: 'POLLING', activityPollerState: 'POLLING', ...patch };
    assert.equal(h.probe().ready(), false);
  }
  h.status.value = null;
  assert.equal(h.probe().ready(), false);
  assert.equal(h.probe().live(), true);
  h.status.value = { runState: 'RUNNING', workflowPollerState: 'POLLING', activityPollerState: 'POLLING' };
  h.signal('SIGTERM');
  assert.equal(h.probe().ready(), false);
  h.signal('SIGINT');
  h.signal('SIGTERM');
  assert.equal(await exit, 0);
  assert.equal(h.calls.close, 1);
  assert.equal(h.calls.healthClose, 1);
  assert.equal(h.daemon.state(), 'stopped');
  assert.equal(h.listeners.SIGTERM.size + h.listeners.SIGINT.size, 0);
  assert.equal(h.probe().ready(), false);
  assert.deepEqual(h.events.map((e) => e.event), ['startup', 'ready', 'draining', 'stopped']);
  assert.ok(h.timers.every((t) => t.cleared));
});

test('fixed Worker options and bundle path', async () => {
  const h = harness();
  const { exit } = await serve(h);
  const o = h.calls.startOptions;
  assert.equal(o.taskQueue, 'agent-worker-e1-v1');
  assert.deepEqual(o.workflowBundle, { codePath: '/dist/workflow-bundle.js' });
  assert.equal(o.workflowsPath, undefined);
  assert.equal(o.plugins.length, 1);
  assert.equal(o.maxConcurrentWorkflowTaskExecutions, 2);
  assert.equal(o.maxConcurrentActivityTaskExecutions, 2);
  assert.equal(o.workflowThreadPoolSize, 1);
  assert.equal(o.maxCachedWorkflows, 4);
  assert.equal(o.reuseV8Context, true);
  assert.equal(o.shutdownGraceTime, '15s');
  assert.equal(o.shutdownForceTime, '25s');
  assert.equal(o.tuner, undefined);
  h.signal('SIGTERM');
  assert.equal(await exit, 0);
});

test('M01: delayed start after SIGTERM never becomes ready and cleans up exactly once after settlement', async () => {
  const startGate = deferred();
  const h = harness({ startGate });
  const exit = h.daemon.run();
  await tick();
  await tick();
  assert.equal(h.calls.start, 1);
  h.signal('SIGTERM');
  await tick();
  assert.equal(h.probe().ready(), false);
  assert.equal(h.calls.close, 0, 'no close while start pending');
  startGate.resolve();
  await tick();
  assert.equal(await exit, 0);
  assert.notEqual(h.daemon.state(), 'serving');
  assert.equal(h.probe().ready(), false);
  assert.equal(h.probe().startup(), false);
  assert.equal(h.calls.close, 1);
  assert.deepEqual(h.order, ['start-called', 'start-settled', 'close']);
  assert.ok(!h.events.some((e) => e.event === 'ready'));
});

test('delayed native acquire during SIGTERM: no namespace check or Worker start, one close', async () => {
  const openGate = deferred();
  const h = harness({ openGate });
  const exit = h.daemon.run();
  await tick();
  h.signal('SIGTERM');
  await tick();
  assert.equal(h.calls.close, 0);
  openGate.resolve();
  assert.equal(await exit, 0);
  assert.equal(h.calls.namespace, 0);
  assert.equal(h.calls.start, 0);
  assert.equal(h.calls.close, 1);
});

test('unexpected run resolution or rejection is a nonzero failure', async () => {
  const resolved = harness();
  const { exit: exit1 } = await serve(resolved);
  resolved.termination.resolve();
  assert.equal(await exit1, 1);
  assert.equal(resolved.calls.close, 1);
  assert.equal(resolved.events.at(-1).code, 'worker-ended-unexpectedly');

  const rejected = harness();
  const { exit: exit2 } = await serve(rejected);
  const error = new Error('CANARY-raw');
  error.name = 'GracefulShutdownPeriodExpiredError';
  rejected.termination.reject(error);
  assert.equal(await exit2, 1);
  assert.equal(rejected.events.at(-1).code, 'force-deadline-expired');
  assert.equal(rejected.calls.close, 1);
  assert.ok(!JSON.stringify(rejected.events).includes('CANARY'));
});

test('cleanup failure is sticky nonzero and never masks the primary failure', async () => {
  const clean = harness({ close: () => Promise.reject(new Error('CANARY-close')) });
  const { exit } = await serve(clean);
  clean.signal('SIGTERM');
  assert.equal(await exit, 1);
  assert.equal(clean.events.at(-1).event, 'failed');
  assert.equal(clean.events.at(-1).code, 'cleanup-failed');
  assert.equal(clean.daemon.state(), 'failed');
  assert.ok(!JSON.stringify(clean.events).includes('CANARY'));

  const primary = harness({ close: () => Promise.reject(new Error('cleanup')) });
  const { exit: exit2 } = await serve(primary);
  const error = new Error('x');
  error.name = 'GracefulShutdownPeriodExpiredError';
  primary.termination.reject(error);
  assert.equal(await exit2, 1);
  assert.equal(primary.events.at(-1).code, 'force-deadline-expired');
  assert.equal(primary.calls.close, 1);
});

test('shutdown deadline from first intent fails nonzero despite pending close', async () => {
  const h = harness({ close: () => new Promise(() => {}) });
  const { exit } = await serve(h);
  h.signal('SIGTERM');
  await tick();
  h.fire(SHUTDOWN_DEADLINE_MS);
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).code, 'shutdown-deadline');
  assert.equal(h.calls.close, 1);
});

test('startup deadline begins shutdown and ends nonzero', async () => {
  const openGate = deferred();
  const h = harness({ openGate });
  const exit = h.daemon.run();
  await tick();
  h.fire(STARTUP_DEADLINE_MS);
  await tick();
  assert.equal(h.daemon.state(), 'draining');
  h.fire(SHUTDOWN_DEADLINE_MS);
  assert.equal(await exit, 1);
  assert.equal(h.events.at(-1).code, 'startup-deadline');
  assert.equal(h.calls.start, 0);
});

test('namespace mismatch and corrupted bundle refuse before Worker start or native acquire', async () => {
  const ns = harness({ namespaceError: new Refusal('namespace-mismatch') });
  assert.equal(await ns.daemon.run(), 1);
  assert.equal(ns.calls.start, 0);
  assert.equal(ns.calls.close, 1);
  assert.equal(ns.events.at(-1).code, 'namespace-mismatch');

  const bundle = harness({ bundleError: new Refusal('bundle-hash-mismatch') });
  assert.equal(await bundle.daemon.run(), 1);
  assert.equal(bundle.calls.open, 0);
  assert.equal(bundle.calls.start, 0);
  assert.equal(bundle.events.at(-1).code, 'bundle-hash-mismatch');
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
    assert.equal(await get('/ready'), 503);
    assert.equal(await get('/other'), 404);
  } finally {
    await server.close();
  }
});
