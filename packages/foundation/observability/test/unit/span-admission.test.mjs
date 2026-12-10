import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startTelemetry } from '../../dist/startup.js';
import { grpcReceiver } from '../otlp-receivers.mjs';

// Own process (node --test runs each file separately): telemetry is process-global.
const sdkRequire = createRequire(
  createRequire(import.meta.url).resolve('@opentelemetry/sdk-node'),
);
const { trace } = sdkRequire('@opentelemetry/api');

test('OBS-11 OBS-12 only spans admitSpan returns true for are exported, and every trace is sampled by default', async () => {
  const receiver = await grpcReceiver();
  const telemetry = startTelemetry({
    serviceName: 'probe',
    enabled: true,
    endpoint: receiver.endpoint,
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
  await receiver.close();

  const sent = receiver.bodies('traces');
  for (let i = 0; i < 20; i++) {
    assert.match(sent, new RegExp(`admitted-${i}-end`));
  }
  assert.doesNotMatch(sent, /refused|unreadable/);
});
