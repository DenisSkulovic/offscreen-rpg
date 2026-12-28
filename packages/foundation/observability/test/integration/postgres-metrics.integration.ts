// Needs ONE disposable PostgreSQL in DB_TEST_ADMIN_URL. Writes only a temporary table.
import { expect, test } from 'vitest';
import { startTelemetry } from '../../src/telemetry/telemetry.module.js';
import { grpcReceiver } from '../../src/testing/otlp-receiver.module.js';

const url = process.env.DB_TEST_ADMIN_URL ?? '';
if (url === '') {
  throw new Error('DB_TEST_ADMIN_URL is required (disposable instance only)');
}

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
  // Imported after the start, as `@offscreen/db` is: the import hook patches it as it loads.
  const { Pool } = await import('pg');
  const pool = new Pool({ connectionString: url, max: 1 });
  const client = await pool.connect();
  const insert = `
    INSERT INTO
      canary_table
    VALUES
      ($1)
  `;
  await client.query('BEGIN');
  await client.query(
    'CREATE TEMPORARY TABLE canary_table (id int PRIMARY KEY)',
  );
  await client.query(insert, ['424242']);
  await expect(client.query(insert, ['424242'])).rejects.toMatchObject({
    code: '23505',
  });
  await client.query('ROLLBACK');
  client.release();
  await expect(
    pool.query(`
      SELECT
        1 / 0
    `),
  ).rejects.toMatchObject({ code: '22012' });
  await pool.end();
  await telemetry.shutdown();
  await receiver.close();
  return receiver;
}

const exported = exportStatements();

test('OBS-15 OBS-46 statements are recorded in one duration histogram with the database system only, and no pg span', async () => {
  const { bodies } = await exported;
  const metrics = bodies('metrics');
  expect(metrics).toMatch(/db\.client\.operation\.duration/);
  expect(metrics).toMatch(/db\.system\.name[\s\S]*postgresql/);
  expect(
    [
      'canary_table',
      '424242',
      'INSERT',
      'db.query.text',
      'db.namespace',
      'server.address',
      'db.client.connection.count',
      new URL(url).username,
    ]
      .filter((value) => value !== '' && !'postgresql'.includes(value))
      .filter((value) => metrics.includes(value)),
  ).toStrictEqual([]);
  expect(bodies('traces')).toBe('');
});

// Not built: the instrumentation this unit uses records neither (README, known gaps).
test.todo('OBS-16 a failed statement is recorded with its error type');
test.todo('OBS-17 a refused or never acquired connection is counted');
