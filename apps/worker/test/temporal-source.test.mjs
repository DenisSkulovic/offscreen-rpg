// The host's own lifecycle around a Temporal source. The SDK is replaced by a fake whose state
// and run the test controls, so the host's handling of it runs unchanged and offline.
import assert from 'node:assert/strict';
import http from 'node:http';
import { registerHooks } from 'node:module';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { listenHealth } from '../dist/health.js';

const sdk = `
export const NativeConnection = { connect: (options) => globalThis.fakeTemporal.connect(options) };
export const Worker = { create: (options) => globalThis.fakeTemporal.create(options) };`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@temporalio/worker')
      return {
        url: `data:text/javascript,${encodeURIComponent(sdk)}`,
        shortCircuit: true,
      };
    return nextResolve(specifier, context);
  },
});
const { runTemporalWorker } = await import('../dist/transports/temporal.js');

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

const eventually = async (check) => {
  for (let tries = 0; ; tries += 1) {
    if (await check()) return;
    if (tries === 100) assert.fail('condition not reached');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

/** A fake SDK worker and a role, both recording what happens to them. */
async function host({ ready = async () => {}, close = async () => {} } = {}) {
  const port = await freePort();
  const events = [];
  let state = 'INITIALIZED';
  let created;
  let finish;
  const ran = new Promise((resolve, reject) => {
    finish = { resolve, reject };
  });
  globalThis.fakeTemporal = {
    connect: async () => ({
      close: async () => events.push('connection closed'),
    }),
    create: async (options) => {
      created = options;
      return {
        getState: () => state,
        run: () => {
          state = 'RUNNING';
          return ran;
        },
      };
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
    WORKER_DEPLOYMENT_NAME: 'deployment',
    WORKER_BUILD_ID: 'build-1',
    WORKER_ACTIVITY_SLOTS: 7,
    WORKER_WORKFLOW_SLOTS: 9,
    WORKER_SHUTDOWN_GRACE_MS: 1234,
    HEALTH_HOST: '127.0.0.1',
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
    events,
    config,
    role,
    release,
    probe: (path) => status(port, path),
    options: () => created,
    setState: (next) => {
      state = next;
    },
    stop: () => {
      state = 'STOPPED';
      finish.resolve();
    },
    fail: () => {
      state = 'FAILED';
      finish.reject(new Error('poll failed'));
    },
  };
}

test('WRK-16 WRK-17 WRK-28: started and ready only once the role has started and the source runs', async () => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role);
  await eventually(async () => (await h.probe('/livez')) === 200);
  assert.equal(await h.probe('/startupz'), 503);
  assert.equal(await h.probe('/readyz'), 503);
  h.release();
  await eventually(async () => (await h.probe('/startupz')) === 200);
  assert.equal(await h.probe('/readyz'), 200);
  h.stop();
  await running;
});

test('WRK-17 WRK-19: readiness turns false once a shutdown has begun, liveness stays', async () => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role);
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  h.setState('DRAINING');
  assert.equal(await h.probe('/readyz'), 503);
  assert.equal(await h.probe('/livez'), 200);
  h.stop();
  await running;
});

test('WRK-29: a readiness check that fails answers 503', async () => {
  const h = await host({
    ready: async () => {
      throw new Error('database down');
    },
  });
  const running = runTemporalWorker(h.config, h.role);
  h.release();
  await eventually(async () => (await h.probe('/startupz')) === 200);
  assert.equal(await h.probe('/readyz'), 503);
  h.stop();
  await running;
});

test('WRK-22: when the source stops, health, then the role, then the connection close', async () => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role);
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  h.stop();
  await running;
  assert.deepEqual(h.events, [
    'role started',
    'role closed, health refused',
    'connection closed',
  ]);
});

test('WRK-23 WRK-25 WRK-28: a failed source is not live and fails the host after cleanup', async () => {
  const h = await host();
  const running = runTemporalWorker(h.config, h.role);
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
  const running = runTemporalWorker(h.config, h.role);
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  h.stop();
  await assert.rejects(running, /close failed/);
});

test('WRK-46 WRK-47 WRK-48: the source polls its queue, pinned to its build, with its caps and drain deadline', async () => {
  for (const bundle of [undefined, '/bundle.js']) {
    const h = await host();
    const running = runTemporalWorker(
      { ...h.config, WORKFLOW_BUNDLE_PATH: bundle },
      h.role,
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
    h.stop();
    await running;
  }
});

test(
  'WRK-26: a source that stops without a shutdown having begun fails the host',
  { todo: 'WRK-26 is not built' },
  async () => {
    const h = await host();
    const running = runTemporalWorker(h.config, h.role);
    h.release();
    await eventually(async () => (await h.probe('/readyz')) === 200);
    h.stop();
    await assert.rejects(running);
  },
);

test(
  'WRK-30: a readiness check that does not finish in time answers 503',
  { todo: 'WRK-30 is not built' },
  async () => {
    const server = await listenHealth(
      {
        live: () => true,
        started: () => true,
        ready: () => new Promise(() => {}),
      },
      '127.0.0.1',
      0,
    );
    try {
      const answer = await Promise.race([
        status(server.address().port, '/readyz'),
        new Promise((resolve) => setTimeout(resolve, 5_000, 'no answer')),
      ]);
      assert.equal(answer, 503);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  },
);

test.todo(
  'WRK-14: readiness is false while a required dependency of the role is unreachable',
);
test.todo(
  'WRK-21: units still in flight at the drain deadline are cancelled and stopped after a further bound',
);
test.todo('WRK-24: a shutdown that had to stop units exits nonzero');
