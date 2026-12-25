import type { TracerProvider } from '@opentelemetry/api';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import { expect, test, vi } from 'vitest';

import { PostgresMetricsClient } from './postgres-metrics.client.js';

// What the instrumentation records for real statements is in test/integration/postgres-metrics.integration.ts.
class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {
    await Promise.resolve();
  }
  protected async onShutdown(): Promise<void> {
    await Promise.resolve();
  }
}

/** The client, and a meter of its instrumentation under its views. */
function setup() {
  const client = new PostgresMetricsClient();
  const reader = new CollectingReader();
  const meter = new MeterProvider({
    readers: [reader],
    views: client.views,
  }).getMeter('@opentelemetry/instrumentation-pg');
  return { client, reader, meter };
}

test('OBS-15 OBS-46 the views keep the query duration with the database system alone, and drop the pool metrics of the instrumentation', async () => {
  const { reader, meter } = setup();
  meter.createHistogram('db.client.operation.duration').record(1, {
    'db.system.name': 'postgresql',
    'db.query.text': 'select secret',
    'db.namespace': 'secret',
    'error.type': 'x',
  });
  meter.createCounter('db.client.connection.count').add(1);
  meter.createCounter('db.client.connection.max').add(1);
  meter.createCounter('db.client.connection.pending_requests').add(1);

  const { resourceMetrics } = await reader.collect();

  expect(
    resourceMetrics.scopeMetrics
      .flatMap((scope) => scope.metrics)
      .map((metric) => [
        metric.descriptor.name,
        metric.dataPoints.map((point) => point.attributes),
      ]),
  ).toStrictEqual([
    ['db.client.operation.duration', [{ 'db.system.name': 'postgresql' }]],
  ]);
});

test('OBS-46 the instrumentation reports no statement text, parameter or connection span', () => {
  const { client } = setup();

  const config = client.instrumentation.getConfig();

  expect(config).toStrictEqual({
    enabled: true,
    enhancedDatabaseReporting: false,
    addSqlCommenterCommentToQueries: false,
    enableTraceContextPropagation: false,
    ignoreConnectSpans: true,
  });
});

test('OBS-46 without spans the instrumentation is given a tracer that records nothing', () => {
  const providers: TracerProvider[] = [];
  vi.spyOn(PgInstrumentation.prototype, 'setTracerProvider').mockImplementation(
    (provider: TracerProvider) => providers.push(provider),
  );
  const { client } = setup();

  client.withoutSpans();

  expect(
    providers.map((provider) =>
      provider.getTracer('probe').startSpan('query').isRecording(),
    ),
  ).toStrictEqual([false]);
});
