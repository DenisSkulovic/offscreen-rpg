import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startTelemetry } from '../../dist/telemetry/telemetry.module.js';
import { stubExporters, textOf } from '../stub-exporters.mjs';

// Own process (node --test runs each file separately): telemetry is process-global.
const sdkRequire = createRequire(
  createRequire(import.meta.url).resolve('@opentelemetry/sdk-node'),
);
const { context, trace, SpanStatusCode } = sdkRequire('@opentelemetry/api');

test('OBS-34 an exported span keeps only the listed attributes, no events, links or status description', async () => {
  const exported = stubExporters();
  const telemetry = startTelemetry({
    serviceName: 'probe',
    enabled: true,
    endpoint: 'http://collector.test:4317',
    traces: true,
    spanAttributes: ['kept.key'],
  });
  const span = trace.getTracer('probe').startSpan('probe-span', {
    attributes: { 'kept.key': 'kept-value', 'url.full': 'dropped-url-value' },
    links: [
      {
        context: trace.getSpan(context.active())?.spanContext() ?? {
          traceId: 'ab'.repeat(16),
          spanId: 'cd'.repeat(8),
          traceFlags: 1,
        },
        attributes: { 'dropped.link.key': 'dropped-link-value' },
      },
    ],
  });
  span.addEvent('dropped-event-name');
  span.recordException(new Error('dropped-exception-message'));
  span.setStatus({
    code: SpanStatusCode.ERROR,
    message: 'dropped-status-message',
  });
  span.end();
  await telemetry.shutdown();

  const sent = textOf(exported.spans);
  assert.match(sent, /probe-span/);
  assert.match(sent, /kept-value/);
  assert.doesNotMatch(
    sent,
    /url\.full|dropped-url-value|dropped-link-value|dropped-event-name|dropped-exception-message|dropped-status-message/,
  );
});
