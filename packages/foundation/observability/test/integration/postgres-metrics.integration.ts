// Needs ONE disposable PostgreSQL in DB_TEST_ADMIN_URL. Writes only a temporary table.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import type Pg from 'pg';
import { test } from 'vitest';
import { startTelemetry } from '../../src/telemetry/telemetry.module.js';
import { grpcReceiver } from '../otlp-receivers.js';

const url = process.env.DB_TEST_ADMIN_URL ?? '';
assert.ok(url, 'DB_TEST_ADMIN_URL is required (disposable instance only)');

const isPg = (value: unknown): value is typeof Pg =>
  typeof value === 'object' && value !== null && 'Pool' in value;

// Starts telemetry with `postgres: true` and traces on, runs statements that succeed and
// fail, and returns what was exported. Own process: telemetry is process-global.
async function exportStatements() {
  const receiver = await grpcReceiver();
  const telemetry = startTelemetry({
    serviceName: 'probe',
    enabled: true,
    endpoint: receiver.endpoint,
    traces: true,
    postgres: true,
  });
  // Required after the start, which patches the module as it loads.
  const pg: unknown = createRequire(import.meta.url)('pg');
  assert.ok(isPg(pg));
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  const client = await pool.connect();
  await client.query('BEGIN');
  await client.query(
    'CREATE TEMPORARY TABLE canary_table (id int PRIMARY KEY)',
  );
  await client.query('INSERT INTO canary_table VALUES ($1)', ['424242']);
  await assert.rejects(
    client.query('INSERT INTO canary_table VALUES ($1)', ['424242']),
    {
      code: '23505',
    },
  );
  await client.query('ROLLBACK');
  client.release();
  await assert.rejects(pool.query('SELECT 1 / 0'), { code: '22012' });
  await pool.end();
  await telemetry.shutdown();
  await receiver.close();
  return receiver;
}

const exported = exportStatements();

test('OBS-15 statements are recorded in one duration histogram with the database system only, and no pg span', async () => {
  const { bodies } = await exported;
  const metrics = bodies('metrics');
  assert.match(metrics, /db\.client\.operation\.duration/);
  assert.match(metrics, /db\.system\.name[\s\S]*postgresql/);
  for (const leaked of [
    'canary_table',
    '424242',
    'INSERT',
    'db.query.text',
    'db.namespace',
    'server.address',
    'db.client.connection.count',
    new URL(url).username,
  ].filter((value) => value !== '' && !'postgresql'.includes(value))) {
    assert.equal(metrics.includes(leaked), false, `${leaked} is exported`);
  }
  assert.equal(bodies('traces'), '');
});
