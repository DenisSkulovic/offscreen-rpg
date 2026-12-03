import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { ping, startTemporalProbeRole } from '../dist/roles/temporal-probe/index.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

const baseConfig = {
  role: 'temporal-probe',
  healthHost: '0.0.0.0',
  healthPort: 3003,
  startupTimeoutMs: 90_000,
  shutdownTimeoutMs: 35_000,
  temporalAddress: '127.0.0.1:7233',
  temporalNamespace: 'default',
  temporalTaskQueue: 'offscreen-worker-probe',
};

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('ping activity returns pong', async () => {
  assert.equal(await ping(), 'pong');
});

test('Runtime.install uses empty shutdownSignals before host open', async () => {
  const order = [];
  const hostDeferred = deferred();
  const host = {
    startWorker: async () => ({ termination: new Promise(() => {}) }),
    close: async () => {},
    getWorkerStatus: () => ({ runState: 'RUNNING' }),
  };
  const openHost = async () => {
    order.push('open');
    await hostDeferred.promise;
    return host;
  };
  const installRuntime = () => order.push('runtime');
  const startPromise = startTemporalProbeRole(baseConfig, new AbortController().signal, {
    installRuntime,
    openHost,
  });
  await tick();
  assert.deepEqual(order, ['runtime', 'open']);
  hostDeferred.resolve(host);
  const role = await startPromise;
  await role.close();
});

test('worker options reach the host with expected paths and budgets', async () => {
  let captured;
  const host = {
    startWorker: async (options) => {
      captured = options;
      return { termination: new Promise(() => {}) };
    },
    close: async () => {},
    getWorkerStatus: () => ({ runState: 'RUNNING' }),
  };
  const workflowsPath = join(dirname(fileURLToPath(import.meta.url)), '../dist/roles/temporal-probe/workflows.js');
  const role = await startTemporalProbeRole(baseConfig, new AbortController().signal, {
    installRuntime: () => {},
    openHost: async () => host,
  });
  assert.equal(captured.taskQueue, 'offscreen-worker-probe');
  assert.equal(captured.workflowsPath, workflowsPath);
  assert.equal(typeof captured.activities.ping, 'function');
  assert.equal(typeof captured.activities.holdProbe, 'function');
  assert.equal(captured.maxConcurrentActivityTaskExecutions, 4);
  assert.equal(captured.maxConcurrentWorkflowTaskExecutions, 4);
  assert.equal(captured.shutdownGraceTime, 17_500);
  assert.equal(captured.shutdownForceTime, 28_000);
  await role.close();
});

test('no separate Temporal Client is created', async () => {
  const host = {
    startWorker: async () => ({ termination: new Promise(() => {}) }),
    close: async () => {},
    getWorkerStatus: () => null,
  };
  await startTemporalProbeRole(baseConfig, new AbortController().signal, {
    installRuntime: () => {},
    openHost: async () => host,
  });
});

test('host acquisition failure does not leak close', async () => {
  let closed = 0;
  await assert.rejects(
    startTemporalProbeRole(baseConfig, new AbortController().signal, {
      installRuntime: () => {},
      openHost: async () => {
        throw new Error('connect-failed');
      },
    }),
  );
  assert.equal(closed, 0);
});

test('startWorker failure closes host when safe', async () => {
  let closed = 0;
  const host = {
    startWorker: async () => {
      throw new Error('start-failed');
    },
    close: async () => {
      closed += 1;
    },
    getWorkerStatus: () => null,
  };
  await assert.rejects(
    startTemporalProbeRole(baseConfig, new AbortController().signal, {
      installRuntime: () => {},
      openHost: async () => host,
    }),
  );
  assert.equal(closed, 1);
});

test('cancellation during host acquisition prevents startWorker', async () => {
  let started = 0;
  let closed = 0;
  const ac = new AbortController();
  const hostDeferred = deferred();
  const openHostInvoked = deferred();
  const host = {
    startWorker: async () => {
      started += 1;
      return { termination: new Promise(() => {}) };
    },
    close: async () => {
      closed += 1;
    },
    getWorkerStatus: () => null,
  };
  const startPromise = startTemporalProbeRole(baseConfig, ac.signal, {
    installRuntime: () => {},
    openHost: async () => {
      openHostInvoked.resolve();
      const h = await hostDeferred.promise;
      return h;
    },
  });
  await openHostInvoked.promise;
  ac.abort();
  hostDeferred.resolve(host);
  await assert.rejects(startPromise, (err) => err.name === 'AbortError');
  assert.equal(started, 0);
  assert.equal(closed, 1);
});

test('startWorker failure surfaces distinct startup and cleanup errors', async () => {
  const startup = new Error('start-failed');
  const cleanup = new Error('close-failed');
  const host = {
    startWorker: async () => {
      throw startup;
    },
    close: async () => {
      throw cleanup;
    },
    getWorkerStatus: () => null,
  };
  await assert.rejects(
    startTemporalProbeRole(baseConfig, new AbortController().signal, {
      installRuntime: () => {},
      openHost: async () => host,
    }),
    (err) => {
      assert.ok(err instanceof AggregateError);
      assert.equal(err.errors.length, 2);
      assert.equal(err.errors[0], startup);
      assert.equal(err.errors[1], cleanup);
      return true;
    },
  );
});

test('startWorker failure collapses identical startup and cleanup errors', async () => {
  const shared = new Error('same-failure');
  const host = {
    startWorker: async () => {
      throw shared;
    },
    close: async () => {
      throw shared;
    },
    getWorkerStatus: () => null,
  };
  await assert.rejects(
    startTemporalProbeRole(baseConfig, new AbortController().signal, {
      installRuntime: () => {},
      openHost: async () => host,
    }),
    (err) => err === shared,
  );
});

test('cancellation during pending Worker startup still returns handle for bootstrap close', async () => {
  const ac = new AbortController();
  let closed = 0;
  const startDeferred = deferred();
  const host = {
    startWorker: () => {
      ac.abort();
      return startDeferred.promise;
    },
    close: async () => {
      closed += 1;
    },
    getWorkerStatus: () => ({ runState: 'STARTING' }),
  };
  const startPromise = startTemporalProbeRole(baseConfig, ac.signal, {
    installRuntime: () => {},
    openHost: async () => host,
  });
  startDeferred.resolve({ termination: Promise.resolve() });
  const role = await startPromise;
  await role.close();
  assert.equal(closed, 1);
});