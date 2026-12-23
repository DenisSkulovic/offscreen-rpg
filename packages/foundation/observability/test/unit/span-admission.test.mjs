import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startTelemetry } from '../../dist/telemetry/telemetry.module.js';
import { stubExporters } from '../stub-exporters.mjs';

// Own process (node --test runs each file separately): telemetry is process-global.
const sdkRequire = createRequire(
  createRequire(import.meta.url).resolve('@opentelemetry/sdk-node'),
);
const { trace } = sdkRequire('@opentelemetry/api');

test('OBS-11 OBS-12 only spans admitSpan returns true for are exported, and every trace is sampled by default', async () => {
  const exported = stubExporters();
  const telemetry = startTelemetry({
    serviceName: 'probe',
    enabled: true,
    endpoint: 'http://collector.test:4317',
    traces: true,
    admitSpan: (span) => {
      if (span.name === 'unreadable') throw new Error('predicate failed');
      return span.name.startsWith('admitted');
    },
  });
  for (let i = 0; i < 20; i++) {
    trace.getTracer('probe').startSpan(`admitted-${i}-end`).end();
  }
  for (const name of ['refused', 'unreadable']) {
    trace.getTracer('probe').startSpan(name).end();
  }
  await telemetry.shutdown();

  assert.deepEqual(
    exported.spans.map((span) => span.name),
    Array.from({ length: 20 }, (_, i) => `admitted-${i}-end`),
  );
});
