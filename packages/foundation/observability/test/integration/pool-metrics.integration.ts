// Needs ONE disposable PostgreSQL in DB_TEST_ADMIN_URL. Runs only `SELECT 1`.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { withPoolMetrics } from '../../src/pool-metrics/pool-metrics.module.js';
import { database, recording } from '../pool-metrics-support.js';

const URL_VARIABLE = process.env.DB_TEST_ADMIN_URL;
assert.ok(
  URL_VARIABLE,
  'DB_TEST_ADMIN_URL is required (disposable instance only)',
);

test('OBS-18 acquired, saturated, waiting and released connections are reported as the pool holds them', async () => {
  const collect = recording();
  const runtime = withPoolMetrics(
    database({ connectionString: URL_VARIABLE, max: 2 }),
    'runtime',
  );
  const pool = runtime.db.$client;
  const expect = async (idle: number, used: number, waiting: number) => {
    const { points, errors } = await collect();
    assert.deepEqual(errors, []);
    assert.deepEqual(points, {
      'db.client.connection.count runtime idle': idle,
      'db.client.connection.count runtime used': used,
      'db.client.connection.limit runtime': 2,
      'db.client.connection.pending_requests runtime': waiting,
    });
  };
  await expect(0, 0, 0);

  const opening = pool.connect();
  // Not connected yet, and already counted as used.
  await expect(0, 1, 0);
  const first = await opening;
  const second = await pool.connect();
  await expect(0, 2, 0);
  const third = pool.connect();
  await expect(0, 2, 1);

  first.release();
  const waited = await third;
  await expect(0, 2, 0);
  assert.equal((await waited.query('SELECT 1 AS one')).rows[0]?.one, 1);
  waited.release();
  second.release();
  await expect(2, 0, 0);
  await runtime.close();
});
