// A real, never connected pg Pool: no server is needed. Behaviour with connections is in
// test/integration/pool-metrics.integration.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { metrics } from '@opentelemetry/api';
import { withPoolMetrics } from '../../dist/pool-metrics/pool-metrics.module.js';
import { database, recording, SECRET } from '../pool-metrics-support.mjs';

test('OBS-18 an unused pool reports no connections, its limit and no waiting callers, and nothing of its connection string', async () => {
  const collect = recording();
  const runtime = withPoolMetrics(database({ max: 5 }), 'runtime');
  const { points, exported } = await collect();
  assert.deepEqual(points, {
    'db.client.connection.count runtime idle': 0,
    'db.client.connection.count runtime used': 0,
    'db.client.connection.limit runtime': 5,
    'db.client.connection.pending_requests runtime': 0,
  });
  assert.deepEqual(
    exported.map((metric) => [
      metric.scope,
      metric.descriptor.name,
      metric.descriptor.unit,
      metric.isMonotonic,
    ]),
    [
      [
        'offscreen.db.pool',
        'db.client.connection.count',
        '{connection}',
        false,
      ],
      [
        'offscreen.db.pool',
        'db.client.connection.limit',
        '{connection}',
        false,
      ],
      [
        'offscreen.db.pool',
        'db.client.connection.pending_requests',
        '{request}',
        false,
      ],
    ],
  );
  assert.ok(
    !JSON.stringify(exported).includes(SECRET),
    'no connection details',
  );
  await runtime.close();
});

test('OBS-18 two pools in one process are two sets of series, by pool name', async () => {
  const collect = recording();
  const runtime = withPoolMetrics(database({ max: 5 }), 'runtime');
  const admin = withPoolMetrics(database({ max: 2 }), 'admin');
  const { points } = await collect();
  assert.equal(points['db.client.connection.limit runtime'], 5);
  assert.equal(points['db.client.connection.limit admin'], 2);
  assert.equal(Object.keys(points).length, 8);
  await Promise.all([runtime.close(), admin.close()]);
});

test('OBS-20 close stops reading the pool, then closes it as the original close does', async () => {
  const collect = recording();
  const original = database({ max: 5 });
  let reads = 0;
  Object.defineProperty(original.db.$client, 'totalCount', {
    get: () => ((reads += 1), 0),
  });
  const runtime = withPoolMetrics(original, 'runtime');
  assert.equal(runtime.db, original.db);
  await collect();
  assert.equal(reads, 1);
  await runtime.close();
  await runtime.close();
  assert.ok(original.db.$client.ended);
  await collect();
  assert.equal(reads, 1, 'the pool is not read after close');
});

test('OBS-19 a count that is missing or invalid is left out, not reported as zero', async () => {
  const collect = recording();
  const pool = {
    totalCount: 1,
    idleCount: 2,
    waitingCount: Number.NaN,
    options: {},
  };
  const odd = withPoolMetrics(
    {
      db: { $client: pool },
      close: async () => {
        void 0;
      },
    },
    'runtime',
  );
  assert.deepEqual((await collect()).points, {
    'db.client.connection.count runtime idle': 2,
  });
  await odd.close();
});

test('OBS-21 with telemetry off, a telemetry fault or an unreadable pool, the database works as without pool metrics', async () => {
  const broken = () => {
    throw new Error('telemetry fault');
  };
  for (const provider of [undefined, { getMeter: broken }]) {
    metrics.disable();
    if (provider) {
      metrics.setGlobalMeterProvider(provider);
    }
    let closed = 0;
    const observed = withPoolMetrics(
      { ...database({ max: 5 }), close: async () => void (closed += 1) },
      'runtime',
    );
    await observed.close();
    assert.equal(closed, 1);
  }
  const collect = recording();
  const unreadable = withPoolMetrics(
    {
      db: {},
      close: async () => {
        void 0;
      },
    },
    'runtime',
  );
  assert.deepEqual((await collect()).points, {});
  await unreadable.close();
});

test('OBS-21 a fault while stopping the pool metrics does not stop the pool from closing', async () => {
  const instrument = { name: 'instrument' };
  const meter = {
    createObservableUpDownCounter: () => instrument,
    addBatchObservableCallback: () => void 0,
    removeBatchObservableCallback: () => {
      throw new Error('telemetry fault');
    },
  };
  metrics.disable();
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
  let closed = 0;
  const observed = withPoolMetrics(
    { ...database({ max: 5 }), close: async () => void (closed += 1) },
    'runtime',
  );
  await observed.close();
  assert.equal(closed, 1);
});
