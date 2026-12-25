import { metrics } from '@opentelemetry/api';
import { expect, test, vi } from 'vitest';

import {
  database,
  recording,
  SECRET,
} from '../../test/pool-metrics-support.js';
import { PoolReportClient } from './pool-report.client.js';
import type { PoolCounts } from './pool-report.client.js';

// A real in-process meter provider and a real pg Pool for the pool metric specs.

/** A pool's counts, a fresh meter provider and the client that reports the one to the other. */
function setup(counts: Partial<PoolCounts> = {}) {
  const collect = recording();
  const client = new PoolReportClient(
    { totalCount: 1, idleCount: 1, waitingCount: 0, options: {}, ...counts },
    'runtime',
  );
  return { collect, client };
}

/** What one export holds for these counts. */
async function reported(counts: Partial<PoolCounts>) {
  const { collect, client } = setup(counts);
  const stop = client.startReporting();
  const { points } = await collect();
  stop();
  return points;
}

function describe(
  exported: Awaited<ReturnType<ReturnType<typeof recording>>>['exported'],
) {
  return exported.map((metric) => [
    metric.scope,
    metric.descriptor.name,
    metric.descriptor.unit,
    'isMonotonic' in metric && metric.isMonotonic,
  ]);
}

test('OBS-18 OBS-47 an unused pool reports no connections, its limit and no waiting callers, and nothing of its connection string', async () => {
  const collect = recording();
  const pool = database({ max: 5 });
  const stop = new PoolReportClient(
    pool.db.$client,
    'runtime',
  ).startReporting();

  const { points, exported } = await collect();

  expect(points).toStrictEqual({
    'db.client.connection.count runtime idle': 0,
    'db.client.connection.count runtime used': 0,
    'db.client.connection.limit runtime': 5,
    'db.client.connection.pending_requests runtime': 0,
  });
  expect(describe(exported)).toStrictEqual([
    ['offscreen.db.pool', 'db.client.connection.count', '{connection}', false],
    ['offscreen.db.pool', 'db.client.connection.limit', '{connection}', false],
    [
      'offscreen.db.pool',
      'db.client.connection.pending_requests',
      '{request}',
      false,
    ],
  ]);
  expect(JSON.stringify(exported)).not.toContain(SECRET);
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

  expect(points).toMatchObject({
    'db.client.connection.limit runtime': 5,
    'db.client.connection.limit admin': 2,
  });
  expect(Object.keys(points)).toHaveLength(8);
  await Promise.all([runtime.close(), admin.close()]);
});

test('OBS-18 used counts every connection that is not idle, also one still opening', async () => {
  const counts = {
    totalCount: 5,
    idleCount: 2,
    waitingCount: 4,
    options: { max: 7 },
  };

  const points = await reported(counts);

  expect(points).toStrictEqual({
    'db.client.connection.count runtime idle': 2,
    'db.client.connection.count runtime used': 3,
    'db.client.connection.limit runtime': 7,
    'db.client.connection.pending_requests runtime': 4,
  });
});

test('OBS-19 a count that is missing or invalid is left out, not reported as zero', async () => {
  const counts = { totalCount: 1, idleCount: 2, waitingCount: Number.NaN };

  const points = await reported(counts);

  expect(points).toStrictEqual({
    'db.client.connection.count runtime idle': 2,
  });
});

test.each([
  { invalid: -1 },
  { invalid: 1.5 },
  { invalid: Number.POSITIVE_INFINITY },
  { invalid: '3' },
  { invalid: undefined },
])(
  'OBS-19 a negative, fractional or non-numeric count of "$invalid" is left out',
  async ({ invalid }) => {
    const counts = Object.assign(
      { totalCount: 1, idleCount: 1, waitingCount: 1, options: { max: 1 } },
      { waitingCount: invalid, options: { max: invalid } },
    );

    const points = await reported(counts);

    expect(Object.keys(points)).toStrictEqual([
      'db.client.connection.count runtime idle',
      'db.client.connection.count runtime used',
    ]);
  },
);

test.each([
  { fault: 'a negative idle count', totalCount: 1, idleCount: -1 },
  { fault: 'a negative total count', totalCount: -1, idleCount: 0 },
  { fault: 'a fractional total count', totalCount: 1.5, idleCount: 0 },
  { fault: 'a fractional idle count', totalCount: 2, idleCount: 0.5 },
  // A total that only arithmetic would read as a number.
  Object.assign<
    { fault: string; totalCount: number; idleCount: number },
    object
  >(
    { fault: 'a total count as text', totalCount: 0, idleCount: 1 },
    { totalCount: '3' },
  ),
])(
  'OBS-19 with $fault no used count is reported',
  async ({ totalCount, idleCount }) => {
    const counts = { totalCount, idleCount };

    const points = await reported(counts);

    expect(points).not.toHaveProperty([
      'db.client.connection.count runtime used',
    ]);
  },
);

test('OBS-21 a meter whose removal fails leaves a stop that swallows the failure', () => {
  const { client } = setup();
  const meter = metrics.getMeter('probe');
  vi.spyOn(meter, 'removeBatchObservableCallback').mockImplementation(() => {
    throw new Error('telemetry fault');
  });
  vi.spyOn(metrics, 'getMeter').mockImplementation(() => meter);
  const stop = client.startReporting();

  stop();
});

test('OBS-21 a meter that cannot be had leaves a stop that does nothing', () => {
  const { client } = setup();
  vi.spyOn(metrics, 'getMeter').mockImplementation(() => {
    throw new Error('telemetry fault');
  });

  const stop = client.startReporting();

  stop();
});
