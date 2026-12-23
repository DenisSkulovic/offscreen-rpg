import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BasicTracerProvider,
  type ReadableSpan,
} from '@opentelemetry/sdk-trace-base';
import {
  context,
  trace,
  SpanStatusCode,
  type Tracer,
} from '@opentelemetry/api';
import { stubExporters, textOf } from '../../test/fixtures/stub-exporters.js';
import { SpanExportClient } from './span-export.client.js';
import type { TelemetryOptions } from './telemetry.types.js';

/** A provider of its own whose only processor is the client under test. */
function exporting(options: Partial<TelemetryOptions> = {}) {
  const exported = stubExporters();
  const provider = new BasicTracerProvider({
    spanProcessors: [
      new SpanExportClient('http://collector.test:4317', {
        serviceName: 'probe',
        ...options,
      }),
    ],
  });
  const tracer: Tracer = provider.getTracer('probe');
  return { exported, provider, tracer };
}

test('OBS-11 only spans admitSpan returns true for are exported', async () => {
  const { exported, provider, tracer } = exporting({
    admitSpan: (span: ReadableSpan) => {
      if (span.name === 'unreadable') {
        throw new Error('predicate failed');
      }
      return span.name.startsWith('admitted');
    },
  });
  for (let i = 0; i < 20; i++) {
    tracer.startSpan(`admitted-${String(i)}-end`).end();
  }
  for (const name of ['refused', 'unreadable']) {
    tracer.startSpan(name).end();
  }
  await provider.shutdown();

  assert.deepEqual(
    exported.spans.map((span) => span.name),
    Array.from({ length: 20 }, (_, i) => `admitted-${String(i)}-end`),
  );
});

test('OBS-11 without admitSpan every ended span is exported, unreduced, and a flush sends what is queued', async () => {
  const { exported, provider, tracer } = exporting();
  const span = tracer.startSpan('plain', { attributes: { 'any.key': 'x' } });
  span.addEvent('an-event');
  span.end();
  await provider.forceFlush();
  assert.equal(exported.spans.length, 1);
  assert.deepEqual(exported.spans[0]?.attributes, { 'any.key': 'x' });
  assert.equal(exported.spans[0].events.length, 1);
  await provider.shutdown();
});

test('OBS-34 with spanAttributes an exported span keeps only the listed attributes, no events or status description', async () => {
  const { exported, provider, tracer } = exporting({
    spanAttributes: ['kept.key'],
  });
  const parent = tracer.startSpan('parent-span');
  const child = tracer.startSpan(
    'child-span',
    {
      attributes: { 'kept.key': 'kept-value', 'url.full': 'dropped-url-value' },
    },
    trace.setSpan(context.active(), parent),
  );
  child.recordException(new Error('dropped-exception-message'));
  child.setStatus({
    code: SpanStatusCode.ERROR,
    message: 'dropped-status-message',
  });
  child.end();
  parent.end();
  await provider.shutdown();

  const sent = textOf(exported.spans);
  assert.match(sent, /kept-value/);
  assert.doesNotMatch(
    sent,
    /url\.full|dropped-url-value|dropped-exception-message|dropped-status-message/,
  );
  const reduced = exported.spans.find((span) => span.name === 'child-span');
  assert.ok(reduced);
  assert.equal(reduced.parentSpanContext?.spanId, parent.spanContext().spanId);
  assert.equal(reduced.spanContext().traceId, parent.spanContext().traceId);
  assert.ok(exported.spans.some((span) => span.name === 'parent-span'));
});

test('OBS-31 at queue capacity further spans are dropped', async () => {
  const { exported, provider, tracer } = exporting();
  for (let i = 0; i < 700; i++) {
    tracer.startSpan('s').end();
  }
  await provider.shutdown();
  assert.ok(exported.spans.length >= 512 && exported.spans.length < 700);
});
