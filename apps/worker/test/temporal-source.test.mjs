// The host's own lifecycle around a Temporal source. The host is given a fake SDK whose state
// and run the test controls, so the host's handling of it runs unchanged and offline.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { metrics } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import { listenHealth } from '../dist/health.js';
import { runTemporalWorker } from '../dist/transports/temporal.js';

class Reader extends MetricReader {
  onForceFlush() {
    return Promise.resolve();
  }
  onShutdown() {
    return Promise.resolve();
  }
}
const reader = new Reader();
metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));

/** The data points of one of the Worker's own metrics. */
async function points(name) {
  const { resourceMetrics } = await reader.collect();
  return (
    resourceMetrics.scopeMetrics
      .filter((scope) => scope.scope.name === 'offscreen.worker')
      .flatMap((scope) => scope.metrics)
      .find((metric) => metric.descriptor.name === name)?.dataPoints ?? []
  );
}

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

/** One request on its own connection, so a closed server refuses it. */
const status = (port, path) =>
  new Promise((resolve) => {
    http
      .get({ host: '127.0.0.1', port, path, agent: false }, (response) => {
        response.resume();
        resolve(response.statusCode);
      })
      .on('error', () => resolve('refused'));
  });

const eventually = async (check, limit = 100) => {
  for (let tries = 0; ; tries += 1) {
    if (await check()) return;
    if (tries === limit) assert.fail('condition not reached');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

/** Whether `promise` has settled once everything already due has run. */
async function settled(promise) {
  let done = false;
  const mark = () => {
    done = true;
  };
  promise.then(mark, mark);
  await new Promise((resolve) => setImmediate(resolve));
  return done;
}

/** A fake SDK worker and a role, both recording what happens to them. */
async function host({
  ready = async () => undefined,
  close = async () => undefined,
} = {}) {
  const port = await freePort();
  const events = [];
  let state = 'INITIALIZED';
  let created;
  let finish;
  const ran = new Promise((resolve, reject) => {
    finish = { resolve, reject };
  });
  let serving = 1;
  const deadlines = [];
  let installed;
  let onShutdown = () => {
    state = 'STOPPED';
    finish.resolve();
  };
  const sdk = {
    runtime: {
      install: (options) => {
        installed = options;
      },
    },
    nativeConnection: {
      connect: async () => ({
        // As the SDK's: a Worker that never ran keeps its hold on the connection.
        close: async () => {
          if (state === 'INITIALIZED') {
            throw new Error(
              'Cannot close connection while Workers hold a reference to it',
            );
          }
          events.push('connection closed');
        },
        withDeadline: (at, call) => {
          deadlines.push(at - Date.now());
          return call();
        },
        healthService: { check: async () => ({ status: serving }) },
      }),
    },
    worker: {
      create: async (options) => {
        created = options;
        return {
          getState: () => state,
          run: () => {
            state = 'RUNNING';
            return ran;
          },
          shutdown: () => {
            state = 'STOPPING';
            events.push('shutdown requested');
            onShutdown();
          },
        };
      },
    },
  };
  let release;
  const roleStarted = new Promise((resolve) => {
    release = resolve;
  });
  const config = {
    TEMPORAL_ADDRESS: '127.0.0.1:1',
    TEMPORAL_NAMESPACE: 'ns',
    TEMPORAL_TASK_QUEUE: 'queue',
    WORKER_ROLE: 'story-play',
    WORKER_DEPLOYMENT_NAME: 'deployment',
    WORKER_BUILD_ID: 'build-1',
    WORKER_ACTIVITY_SLOTS: 7,
    WORKER_WORKFLOW_SLOTS: 9,
    WORKER_SHUTDOWN_GRACE_MS: 1234,
    WORKER_SHUTDOWN_CANCEL_MS: 100,
    HEALTH_HOST: '127.0.0.1',
    HEALTH_READY_TIMEOUT_MS: 1000,
    HEALTH_PORT: port,
  };
  const role = {
    activities: {},
    dataConverter: { kind: 'converter' },
    workflowsPath: '/workflows',
    start: async () => {
      await roleStarted;
      events.push('role started');
    },
    checkReady: ready,
    close: async () => {
      events.push(`role closed, health ${await status(port, '/livez')}`);
      await close();
    },
  };
  return {
    sdk,
    events,
    config,
    role,
    release,
    probe: (path) => status(port, path),
    options: () => created,
    installed: () => installed,
    deadlines,
    setState: (next) => {
      state = next;
    },
    setServing: (next) => {
      serving = next;
    },
    /** What the SDK does once asked to shut down, instead of draining at once. */
    onShutdown: (next) => {
      onShutdown = next;
    },
    /** The SDK's run ending by itself, without a shutdown. */
    end: () => {
      state = 'STOPPED';
      finish.resolve();
    },
    forceExpired: () => {
      state = 'FAILED';
      finish.reject(new Error('GracefulShutdownPeriodExpiredError'));
    },
    signal: (name = 'SIGTERM') => process.emit(name),
    fail: () => {
      state = 'FAILED';
      finish.reject(new Error('poll failed'));
    },
  };
}

test('WRK-16 WRK-17 WRK-28: started and ready only once the role has started and the source runs', async () => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  await eventually(async () => (await h.probe('/livez')) === 200);
  assert.equal(await h.probe('/startupz'), 503);
  assert.equal(await h.probe('/readyz'), 503);
  h.release();
  await eventually(async () => (await h.probe('/startupz')) === 200);
  assert.equal(await h.probe('/readyz'), 200);
  h.signal();
  await running;
});

test('WRK-17: readiness is false while the source is not running, liveness stays', async () => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  h.setState('DRAINING');
  assert.equal(await h.probe('/readyz'), 503);
  assert.equal(await h.probe('/livez'), 200);
  h.setState('RUNNING');
  h.signal();
  await running;
});

test('WRK-29: a readiness check that fails answers 503', async () => {
  const h = await host({
    ready: async () => {
      throw new Error('database down');
    },
  });
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  h.release();
  await eventually(async () => (await h.probe('/startupz')) === 200);
  assert.equal(await h.probe('/readyz'), 503);
  h.signal();
  await running;
});

test('WRK-22: when the source stops, health, then the role, then the connection close', async () => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  h.signal();
  await running;
  assert.deepEqual(h.events, [
    'role started',
    'shutdown requested',
    'role closed, health refused',
    'connection closed',
  ]);
});

test('WRK-23 WRK-25 WRK-28: a failed source is not live and fails the host after cleanup', async () => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  h.setState('FAILED');
  assert.equal(await h.probe('/livez'), 503);
  h.fail();
  await assert.rejects(running, /poll failed/);
  assert.deepEqual(h.events.slice(1), [
    'role closed, health refused',
    'connection closed',
  ]);
});

test('WRK-23: a failed cleanup fails the host', async () => {
  const h = await host({
    close: async () => {
      throw new Error('close failed');
    },
  });
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  h.signal();
  await assert.rejects(running, /close failed/);
});

test('WRK-46 WRK-47 WRK-48: the source polls its queue, pinned to its build, with its caps and drain deadline', async () => {
  for (const bundle of [undefined, '/bundle.js']) {
    const h = await host();
    const running = runTemporalWorker(
      { ...h.config, WORKFLOW_BUNDLE_PATH: bundle },
      h.role,
      h.sdk,
    );
    h.release();
    await eventually(async () => (await h.probe('/readyz')) === 200);
    const options = h.options();
    assert.equal(options.namespace, 'ns');
    assert.equal(options.taskQueue, 'queue');
    assert.deepEqual(options.workerDeploymentOptions, {
      useWorkerVersioning: true,
      version: { deploymentName: 'deployment', buildId: 'build-1' },
      defaultVersioningBehavior: 'PINNED',
    });
    assert.equal(options.maxConcurrentActivityTaskExecutions, 7);
    assert.equal(options.maxConcurrentWorkflowTaskExecutions, 9);
    assert.equal(options.shutdownGraceTime, 1234);
    assert.equal(options.dataConverter, h.role.dataConverter);
    if (bundle === undefined) {
      assert.equal(options.workflowsPath, '/workflows');
      assert.equal(options.workflowBundle, undefined);
    } else {
      assert.deepEqual(options.workflowBundle, { codePath: bundle });
      assert.equal(options.workflowsPath, undefined);
    }
    h.signal();
    await running;
  }
});

test('WRK-18 WRK-19: a shutdown signal makes the host unready at once and asks the source to drain', async () => {
  for (const name of ['SIGTERM', 'SIGINT']) {
    const h = await host();
    h.onShutdown(() => undefined);
    const running = runTemporalWorker(h.config, h.role, h.sdk);
    h.release();
    await eventually(async () => (await h.probe('/readyz')) === 200);
    assert.equal(h.installed().shutdownSignals.length, 0);
    h.signal(name);
    assert.equal(await h.probe('/readyz'), 503);
    assert.equal(await h.probe('/livez'), 200);
    assert.deepEqual(h.events, ['role started', 'shutdown requested']);
    h.end();
    await running;
  }
});

test('WRK-39 WRK-40: the source reports its cap, its state and how long its drain took', async () => {
  // Its own queue, so that no other test's host reports under these labels.
  const labels = {
    'messaging.system': 'temporal',
    'messaging.destination.name': 'metrics-queue',
    'offscreen.worker.role': 'story-play',
  };
  const mine = async (name) =>
    (await points(name)).filter(
      ({ attributes }) =>
        attributes['messaging.destination.name'] === 'metrics-queue',
    );
  const state = async () =>
    (await mine('offscreen.worker.source.state')).map(
      ({ attributes, value }) => [
        attributes['offscreen.worker.source.state'],
        value,
      ],
    );
  const h = await host();
  h.onShutdown(() => undefined);
  const running = runTemporalWorker(
    { ...h.config, TEMPORAL_TASK_QUEUE: 'metrics-queue' },
    h.role,
    h.sdk,
  );
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  assert.equal(h.options().interceptors.activity.length, 1);
  const [limit] = await mine('offscreen.worker.unit.limit');
  assert.deepEqual([limit.attributes, limit.value], [labels, 7]);
  assert.deepEqual(await state(), [['RUNNING', 1]]);
  h.signal();
  await new Promise((resolve) => setTimeout(resolve, 50));
  h.end();
  await running;
  assert.ok((await state()).some(([name]) => name === 'STOPPED'));
  const [drain] = await mine('offscreen.worker.drain.duration');
  assert.deepEqual(drain.attributes, labels);
  assert.equal(drain.value.count, 1);
  assert.ok(drain.value.min >= 0.045);
});

test('WRK-40: the source reports whether the Temporal frontend serves it, asked within the readiness bound', async () => {
  const connected = async () =>
    (await points('offscreen.worker.source.connected'))
      .filter(
        ({ attributes }) =>
          attributes['messaging.destination.name'] === 'connected-queue',
      )
      .map(({ value }) => value);
  const h = await host();
  h.onShutdown(() => undefined);
  const running = runTemporalWorker(
    { ...h.config, TEMPORAL_TASK_QUEUE: 'connected-queue' },
    h.role,
    h.sdk,
  );
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  assert.deepEqual(await connected(), [1]);
  h.setServing(2);
  assert.deepEqual(await connected(), [0]);
  h.setServing(1);
  assert.deepEqual(await connected(), [1]);
  assert.ok(h.deadlines.every((ms) => ms > 900 && ms <= 1000));
  h.signal();
  h.end();
  await running;
});

test('WRK-13: a unit the SDK could not run is counted by source, role and unit kind', async (t) => {
  // The SDK reports such an Activity only through its logger, with this message.
  const sdkSource = readFileSync(
    createRequire(import.meta.url).resolve('@temporalio/worker/lib/worker.js'),
    'utf8',
  );
  assert.ok(sdkSource.includes('Error while processing ActivityTask.start'));
  const unstarted = async () =>
    (await points('offscreen.worker.unit.unstarted'))
      .filter(
        ({ attributes }) =>
          attributes['messaging.destination.name'] === 'unstarted-queue',
      )
      .map(({ attributes, value }) => [
        attributes['offscreen.worker.unit.kind'],
        value,
      ]);
  t.mock.method(process.stderr, 'write', () => true);
  const h = await host();
  h.onShutdown(() => undefined);
  const running = runTemporalWorker(
    { ...h.config, TEMPORAL_TASK_QUEUE: 'unstarted-queue' },
    h.role,
    h.sdk,
  );
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  const { logger } = h.installed();
  logger.error(
    'Error while processing ActivityTask.start: Failed to parse activity args for activity publish: x',
    { activityType: 'publish', attempt: 1 },
  );
  logger.error('Error while processing ActivityTask.start: unknown', {});
  logger.error('Some other failure', { activityType: 'publish' });
  logger.warn('Error while processing ActivityTask.start', {
    activityType: 'publish',
  });
  assert.deepEqual(await unstarted(), [
    ['publish', 1],
    ['unknown', 1],
  ]);
  h.signal();
  h.end();
  await running;
});

test('WRK-13: a failed Workflow task, as Temporal Core counts it, is counted by source, role and Workflow type', async (t) => {
  // Core's buffer is read once a second, on this clock.
  t.mock.timers.enable({ apis: ['setInterval'] });
  const unstarted = async () =>
    (await points('offscreen.worker.unit.unstarted'))
      .filter(
        ({ attributes }) =>
          attributes['messaging.destination.name'] === 'workflow-task-queue',
      )
      .map(({ attributes, value }) => [
        attributes['offscreen.worker.unit.kind'],
        value,
      ]);
  const h = await host();
  h.onShutdown(() => undefined);
  const running = runTemporalWorker(
    { ...h.config, TEMPORAL_TASK_QUEUE: 'workflow-task-queue' },
    h.role,
    h.sdk,
  );
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  const { metrics } = h.installed().telemetryOptions;
  assert.equal(metrics.metricPrefix, '');
  const failed = { name: 'workflow_task_execution_failed' };
  // Core's attribute name.
  const attempt = Object.fromEntries([['workflow_type', 'attemptWorkflow']]);
  let updates = [
    {
      metric: failed,
      value: 1,
      attributes: attempt,
    },
    {
      metric: failed,
      value: 1,
      attributes: attempt,
    },
    { metric: failed, value: 1, attributes: {} },
    {
      metric: { name: 'workflow_task_queue_poll_succeed' },
      value: 5,
      attributes: {},
    },
  ];
  metrics.buffer.retrieveUpdates = () => {
    const drained = updates;
    updates = [];
    return drained.values();
  };
  t.mock.timers.tick(999);
  assert.deepEqual(await unstarted(), []);
  t.mock.timers.tick(1);
  assert.deepEqual(await unstarted(), [
    ['attemptWorkflow', 2],
    ['unknown', 1],
  ]);
  h.signal();
  h.end();
  await running;
});

test('WRK-26: a source that stops without a shutdown having begun fails the host', async () => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  h.end();
  await assert.rejects(running);
  assert.deepEqual(h.events.slice(1), [
    'role closed, health refused',
    'connection closed',
  ]);
});

test('WRK-21 WRK-24: the source is stopped a bounded time after the drain deadline, and the host fails', async () => {
  const h = await host();
  h.onShutdown(() => undefined);
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  assert.equal(h.options().shutdownForceTime, 1234 + 100);
  h.signal();
  h.forceExpired();
  await assert.rejects(running, /GracefulShutdownPeriodExpiredError/);
  assert.deepEqual(h.events.slice(-2), [
    'role closed, health refused',
    'connection closed',
  ]);
});

test('WRK-19 WRK-23: a signal during startup still drains and exits cleanly', async () => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  await eventually(async () => (await h.probe('/livez')) === 200);
  h.signal();
  h.release();
  await running;
  assert.deepEqual(h.events, [
    'role started',
    'shutdown requested',
    'role closed, health refused',
    'connection closed',
  ]);
});

test('WRK-21 WRK-24: a stop that outlives its bound fails the host without waiting on held resources', async (t) => {
  const h = await host();
  h.onShutdown(() => undefined);
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  h.signal();
  t.mock.timers.tick(1234 + 100 - 1);
  assert.equal(await settled(running), false);
  t.mock.timers.tick(1);
  assert.equal(await settled(running), true);
  await assert.rejects(running, /did not stop in time/);
  assert.deepEqual(h.events, ['role started', 'shutdown requested']);
});

test('WRK-21 WRK-24: a signal while the role is still starting is bounded too', async (t) => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  await eventually(async () => (await h.probe('/livez')) === 200);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  h.signal();
  t.mock.timers.tick(1234 + 100 - 1);
  assert.equal(await settled(running), false);
  t.mock.timers.tick(1);
  assert.equal(await settled(running), true);
  await assert.rejects(running, /did not stop in time/);
  assert.deepEqual(h.events, []);
});

test('WRK-14: readiness is false while the Temporal frontend is not serving', async () => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role, h.sdk);
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  assert.ok(h.deadlines.every((ms) => ms > 900 && ms <= 1000));
  h.setServing(2);
  assert.equal(await h.probe('/readyz'), 503);
  h.setServing(1);
  assert.equal(await h.probe('/readyz'), 200);
  h.signal();
  await running;
});

test('WRK-30: a readiness check that does not finish in time answers 503', async () => {
  const server = await listenHealth(
    {
      live: () => true,
      started: () => true,
      ready: () => new Promise(() => undefined),
    },
    '127.0.0.1',
    0,
    20,
  );
  try {
    const started = Date.now();
    assert.equal(await status(server.address().port, '/readyz'), 503);
    assert.ok(Date.now() - started < 2_000);
  } finally {
    server.close();
  }
});
