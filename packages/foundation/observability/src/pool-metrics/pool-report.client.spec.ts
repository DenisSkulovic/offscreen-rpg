import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { metrics } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import pg from 'pg';
import { PoolReportClient, type PoolCounts } from './pool-report.client.js';

// A real in-process meter provider and a real pg Pool for the pool metric specs.

const SECRET = 'SECRET-CANARY';

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {
    await Promise.resolve();
  }
  protected async onShutdown(): Promise<void> {
    await Promise.resolve();
  }
}

/** A fresh global meter provider; returns a function that reads what it would export. */
function recording() {
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  return async () => {
    const { resourceMetrics, errors } = await reader.collect();
    const exported = resourceMetrics.scopeMetrics.flatMap(
      ({ scope, metrics: list }) =>
        list.map((metric) => ({ scope: scope.name, ...metric })),
    );
    const points: Record<string, unknown> = {};
    for (const { descriptor, dataPoints } of exported) {
      for (const { attributes, value } of dataPoints) {
        const {
          'db.client.connection.pool.name': pool,
          'db.client.connection.state': state,
          ...others
        } = attributes;
        const key = [descriptor.name, pool, state, ...Object.keys(others)]
          .filter(Boolean)
          .join(' ');
        points[key] = value;
      }
    }
    return { points, exported, errors };
  };
}

/** What `createDatabase` gives the pool metrics: the pool as `db.$client`, and `close`. */
function database(options: { max: number }) {
  const pool = new pg.Pool({
    connectionString: `postgresql://${SECRET}:${SECRET}@127.0.0.1:1/${SECRET}`,
    ...options,
  });
  let closing: Promise<void> | undefined;
  return { db: { $client: pool }, close: () => (closing ??= pool.end()) };
}

/** What one export would hold for a pool with these counts. */
async function reported(pool: PoolCounts) {
  const collect = recording();
  const stop = new PoolReportClient(pool, 'runtime').startReporting();
  const { points } = await collect();
  stop();
  return points;
}

test('OBS-18 an unused pool reports no connections, its limit and no waiting callers, and nothing of its connection string', async () => {
  const collect = recording();
  const pool = database({ max: 5 });
  const stop = new PoolReportClient(
    pool.db.$client,
    'runtime',
  ).startReporting();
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
      'isMonotonic' in metric && metric.isMonotonic,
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
  stop();
  await pool.close();
});

test('OBS-18 two pools in one process are two sets of series, by pool name', async () => {
  const collect = recording();
  const runtime = database({ max: 5 });
  const admin = database({ max: 2 });
  new PoolReportClient(runtime.db.$client, 'runtime').startReporting();
  new PoolReportClient(admin.db.$client, 'admin').startReporting();
  const { points } = await collect();
  assert.equal(points['db.client.connection.limit runtime'], 5);
  assert.equal(points['db.client.connection.limit admin'], 2);
  assert.equal(Object.keys(points).length, 8);
  await Promise.all([runtime.close(), admin.close()]);
});

test('OBS-18 used counts every connection that is not idle, also one still opening', async () => {
  assert.deepEqual(
    await reported({
      totalCount: 5,
      idleCount: 2,
      waitingCount: 4,
      options: { max: 7 },
    }),
    {
      'db.client.connection.count runtime idle': 2,
      'db.client.connection.count runtime used': 3,
      'db.client.connection.limit runtime': 7,
      'db.client.connection.pending_requests runtime': 4,
    },
  );
});

test('OBS-19 a count that is missing or invalid is left out, not reported as zero', async () => {
  assert.deepEqual(
    await reported({
      totalCount: 1,
      idleCount: 2,
      waitingCount: Number.NaN,
      options: {},
    }),
    { 'db.client.connection.count runtime idle': 2 },
  );
});

test('OBS-19 a negative, fractional or non-numeric count is left out', async () => {
  for (const invalid of [-1, 1.5, Number.POSITIVE_INFINITY, '3', undefined]) {
    const counts = {
      totalCount: 1,
      idleCount: 1,
      waitingCount: 1,
      options: { max: 1 },
    };
    const points = await reported(
      Object.assign(counts, {
        waitingCount: invalid,
        options: { max: invalid },
      }),
    );
    assert.deepEqual(
      Object.keys(points),
      [
        'db.client.connection.count runtime idle',
        'db.client.connection.count runtime used',
      ],
      String(invalid),
    );
  }
});

test('OBS-19 without a valid idle or total count no used count is reported', async () => {
  for (const counts of [
    { totalCount: 1, idleCount: -1 },
    { totalCount: -1, idleCount: 0 },
    { totalCount: 1.5, idleCount: 0 },
    { totalCount: 2, idleCount: 0.5 },
    // A total that only arithmetic would read as a number.
    Object.assign<{ totalCount: number; idleCount: number }, object>(
      { totalCount: 0, idleCount: 1 },
      { totalCount: '3' },
    ),
  ]) {
    const points = await reported({ ...counts, waitingCount: 0, options: {} });
    assert.equal(
      points['db.client.connection.count runtime used'],
      undefined,
      JSON.stringify(counts),
    );
  }
});

test('OBS-21 a meter that fails leaves a stop that does nothing, and a failing removal is swallowed', () => {
  recording();
  const meter = metrics.getMeter('probe');
  vi.spyOn(meter, 'removeBatchObservableCallback').mockImplementation(() => {
    throw new Error('telemetry fault');
  });
  const getMeter = vi
    .spyOn(metrics, 'getMeter')
    .mockImplementation(() => meter);
  const pool = { totalCount: 0, idleCount: 0, waitingCount: 0, options: {} };
  assert.doesNotThrow(new PoolReportClient(pool, 'runtime').startReporting());
  getMeter.mockImplementation(() => {
    throw new Error('telemetry fault');
  });
  assert.doesNotThrow(new PoolReportClient(pool, 'runtime').startReporting());
});
