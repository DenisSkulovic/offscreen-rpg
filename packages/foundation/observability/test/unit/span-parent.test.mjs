import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startTelemetry } from '../../dist/telemetry/telemetry.module.js';
import { stubExporters } from '../stub-exporters.mjs';

// Own process (node --test runs each file separately): telemetry is process-global.
const sdkRequire = createRequire(
  createRequire(import.meta.url).resolve('@opentelemetry/sdk-node'),
);
const { context, trace } = sdkRequire('@opentelemetry/api');

test('OBS-34 a reduced span keeps its trace and parent span identity', async () => {
  const exported = stubExporters();
  const telemetry = startTelemetry({
    serviceName: 'probe',
    enabled: true,
    endpoint: 'http://collector.test:4317',
    traces: true,
    spanAttributes: ['kept.key'],
  });
  const tracer = trace.getTracer('probe');
  const parent = tracer.startSpan('parent-span');
  const child = tracer.startSpan(
    'child-span',
    {},
    trace.setSpan(context.active(), parent),
  );
  child.end();
  parent.end();
  await telemetry.shutdown();

  const sent = exported.spans.find((span) => span.name === 'child-span');
  assert.deepEqual(
    sent?.parentSpanContext?.spanId,
    parent.spanContext().spanId,
  );
  assert.equal(sent?.spanContext().traceId, parent.spanContext().traceId);
  assert.ok(exported.spans.some((span) => span.name === 'parent-span'));
});
