// Needs ONE disposable PostgreSQL in DB_TEST_ADMIN_URL. Writes only a temporary table.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startTelemetry } from '../../dist/telemetry/telemetry.module.js';
import { grpcReceiver } from '../otlp-receivers.mjs';

const url = process.env.DB_TEST_ADMIN_URL;
assert.ok(url, 'DB_TEST_ADMIN_URL is required (disposable instance only)');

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
  const pg = createRequire(import.meta.url)('pg');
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

test(
  'OBS-16 a failed statement is recorded with its error type',
  { todo: 'OBS-16 (not built)' },
  async () => {
    const { bodies } = await exported;
    assert.match(bodies('metrics'), /error\.type/);
  },
);

test(
  'OBS-17 a refused connection is counted',
  { todo: 'OBS-17 (not built)' },
  () => {
    assert.fail('no mechanism selected');
  },
);
