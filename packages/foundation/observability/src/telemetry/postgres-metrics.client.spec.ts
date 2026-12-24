import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TracerProvider } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import { PostgresMetricsClient } from './postgres-metrics.client.js';

// What the instrumentation records for real statements is in test/integration/postgres-metrics.integration.mjs.
class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {
    await Promise.resolve();
  }
  protected async onShutdown(): Promise<void> {
    await Promise.resolve();
  }
}

test('OBS-16 a failed statement is recorded with its error type', {
  todo: 'not built',
});
test('OBS-17 a refused or never acquired connection is counted', {
  todo: 'not built',
});

test('OBS-15 the views keep the query duration with the database system alone, and drop the pool metrics of the instrumentation', async () => {
  const reader = new CollectingReader();
  const meter = new MeterProvider({
    readers: [reader],
    views: new PostgresMetricsClient().views,
  }).getMeter('@opentelemetry/instrumentation-pg');
  meter.createHistogram('db.client.operation.duration').record(1, {
    'db.system.name': 'postgresql',
    'db.query.text': 'select secret',
    'db.namespace': 'secret',
    'error.type': 'x',
  });
  for (const name of [
    'db.client.connection.count',
    'db.client.connection.max',
    'db.client.connection.pending_requests',
  ]) {
    meter.createCounter(name).add(1);
  }
  const { resourceMetrics } = await reader.collect();
  const exported = resourceMetrics.scopeMetrics.flatMap((s) => s.metrics);
  assert.deepEqual(
    exported.map((metric) => [
      metric.descriptor.name,
      metric.dataPoints.map((point) => point.attributes),
    ]),
    [['db.client.operation.duration', [{ 'db.system.name': 'postgresql' }]]],
  );
});

test('OBS-15 the instrumentation reports no statement text, parameter or connection span', () => {
  assert.deepEqual(
    new PostgresMetricsClient().instrumentation.getConfig(),
    Object.assign(
      {
        enhancedDatabaseReporting: false,
        addSqlCommenterCommentToQueries: false,
        enableTraceContextPropagation: false,
        ignoreConnectSpans: true,
      },
      { enabled: true },
    ),
  );
});

test('OBS-15 without spans the instrumentation is given a tracer that records nothing', (t) => {
  const client = new PostgresMetricsClient();
  const providers: TracerProvider[] = [];
  t.mock.method(
    client.instrumentation,
    'setTracerProvider',
    (provider: TracerProvider) => providers.push(provider),
  );
  client.withoutSpans();
  assert.equal(providers.length, 1);
  assert.equal(
    providers[0]?.getTracer('probe').startSpan('query').isRecording(),
    false,
  );
});
