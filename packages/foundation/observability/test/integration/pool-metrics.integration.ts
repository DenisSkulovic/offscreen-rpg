// Needs ONE disposable PostgreSQL in DB_TEST_ADMIN_URL. Runs only `SELECT 1`.
import { expect, test } from 'vitest';
import { withPoolMetrics } from '../../src/pool-metrics/pool-metrics.module.js';
import { database, recording } from '../pool-metrics-support.js';

const URL_VARIABLE = process.env.DB_TEST_ADMIN_URL ?? '';
if (URL_VARIABLE === '') {
  throw new Error('DB_TEST_ADMIN_URL is required (disposable instance only)');
}

test('OBS-18 acquired, saturated, waiting and released connections are reported as the pool holds them', async () => {
  const collect = recording();
  const runtime = withPoolMetrics(
    database({ connectionString: URL_VARIABLE, max: 2 }),
    'runtime',
  );
  const pool = runtime.db.$client;
  const expectCounts = async (idle: number, used: number, waiting: number) => {
    const { points, errors } = await collect();
    expect(errors).toStrictEqual([]);
    expect(points).toStrictEqual({
      'db.client.connection.count runtime idle': idle,
      'db.client.connection.count runtime used': used,
      'db.client.connection.limit runtime': 2,
      'db.client.connection.pending_requests runtime': waiting,
    });
  };
  await expectCounts(0, 0, 0);

  const opening = pool.connect();
  // Not connected yet, and already counted as used.
  await expectCounts(0, 1, 0);
  const first = await opening;
  const second = await pool.connect();
  await expectCounts(0, 2, 0);
  const third = pool.connect();
  await expectCounts(0, 2, 1);

  first.release();
  const waited = await third;
  await expectCounts(0, 2, 0);
  const answer = await waited.query(`
    SELECT
      1 AS one
  `);
  expect(answer.rows[0]?.one).toBe(1);
  waited.release();
  second.release();
  await expectCounts(2, 0, 0);
  await runtime.close();
});
