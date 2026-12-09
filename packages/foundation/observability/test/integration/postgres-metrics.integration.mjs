// Needs ONE disposable PostgreSQL in DB_TEST_ADMIN_URL. Writes only a temporary table.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import { postgresMetrics } from '../../dist/postgres-metrics.js';

const url = process.env.DB_TEST_ADMIN_URL;
assert.ok(url, 'DB_TEST_ADMIN_URL is required (disposable instance only)');

class CollectingReader extends MetricReader {
  async onForceFlush() {}
  async onShutdown() {}
}

test('one histogram with the database system only, for succeeded and failed statements alike', async () => {
  const reader = new CollectingReader();
  const postgres = postgresMetrics();
  registerInstrumentations({
    instrumentations: [postgres.instrumentation],
    meterProvider: new MeterProvider({
      readers: [reader],
      views: postgres.views,
    }),
  });
  postgres.withoutSpans();
  // Required after the instrumentation, which patches the module as it loads.
  const pg = createRequire(import.meta.url)('pg');

  const pool = new pg.Pool({ connectionString: url, max: 1 });
  const client = await pool.connect();
  await client.query('BEGIN');
  await client.query('CREATE TEMPORARY TABLE once (id int PRIMARY KEY)');
  await client.query('INSERT INTO once VALUES ($1)', [1]);
  await assert.rejects(client.query('INSERT INTO once VALUES ($1)', [1]), {
    code: '23505',
  });
  await client.query('ROLLBACK');
  client.release();
  await assert.rejects(pool.query('SELECT 1 / 0'), { code: '22012' });

  const { resourceMetrics, errors } = await reader.collect();
  assert.deepEqual(errors, []);
  const exported = resourceMetrics.scopeMetrics.flatMap(({ scope, metrics }) =>
    metrics.map((metric) => ({ scope, ...metric })),
  );
  assert.deepEqual(
    exported.map(({ scope, descriptor }) => [
      scope.name,
      scope.version,
      descriptor.name,
      descriptor.unit,
    ]),
    [
      [
        '@opentelemetry/instrumentation-pg',
        '0.76.0',
        'db.client.operation.duration',
        's',
      ],
    ],
  );
  // The failure that came back through a callback would have carried `error.type`.
  assert.deepEqual(
    exported[0].dataPoints.map(({ attributes, value }) => [
      attributes,
      value.count,
    ]),
    [[{ 'db.system.name': 'postgresql' }, 6]],
  );
  await pool.end();
});
