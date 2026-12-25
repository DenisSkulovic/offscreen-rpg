import { context, trace, SpanStatusCode } from '@opentelemetry/api';
import type { Tracer } from '@opentelemetry/api';
import { BasicTracerProvider } from '@opentelemetry/sdk-trace-base';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';
import { expect, test } from 'vitest';

import { stubExporters, textOf } from '../../test/fixtures/stub-exporters.js';
import { SpanExportClient } from './span-export.client.js';
import type { TelemetryOptions } from './telemetry.types.js';

/** A provider of its own whose only processor is the client under test. */
function setup(options: Partial<TelemetryOptions> = {}) {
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

function endSpans(tracer: Tracer, names: readonly string[]): void {
  for (const name of names) {
    tracer.startSpan(name).end();
  }
}

test('OBS-11 only spans admitSpan returns true for are exported, and one it throws on is dropped', async () => {
  const { exported, provider, tracer } = setup({
    admitSpan: (span: ReadableSpan) => {
      if (span.name === 'unreadable') {
        throw new Error('predicate failed');
      }
      return span.name.startsWith('admitted');
    },
  });
  const admitted = Array.from(
    { length: 20 },
    (_, i) => `admitted-${String(i)}-end`,
  );

  endSpans(tracer, [...admitted, 'refused', 'unreadable']);
  await provider.shutdown();

  expect(exported.spans.map((span) => span.name)).toStrictEqual(admitted);
});

test('OBS-11 without admitSpan every ended span is exported, unreduced, and a flush sends what is queued', async () => {
  const { exported, provider, tracer } = setup();
  const span = tracer.startSpan('plain', { attributes: { 'any.key': 'x' } });
  span.addEvent('an-event');
  span.end();

  await provider.forceFlush();

  expect(exported.spans.map((sent) => sent.attributes)).toStrictEqual([
    { 'any.key': 'x' },
  ]);
  expect(exported.spans[0]?.events).toHaveLength(1);
  await provider.shutdown();
});

test('OBS-34 OBS-44 with spanAttributes an exported span keeps only the listed attributes, no events or status description', async () => {
  const { exported, provider, tracer } = setup({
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
  expect(sent).toMatch(/kept-value/);
  expect(sent).not.toMatch(
    /url\.full|dropped-url-value|dropped-exception-message|dropped-status-message/,
  );
  expect(exported.spans.map((span) => span.name)).toStrictEqual([
    'child-span',
    'parent-span',
  ]);
  expect(exported.spans[0]?.parentSpanContext?.spanId).toBe(
    parent.spanContext().spanId,
  );
  expect(exported.spans[0]?.spanContext().traceId).toBe(
    parent.spanContext().traceId,
  );
});

test('OBS-31 at queue capacity further spans are dropped', async () => {
  const { exported, provider, tracer } = setup();

  endSpans(
    tracer,
    Array.from({ length: 700 }, () => 's'),
  );
  await provider.shutdown();

  expect(exported.spans.length).toBeGreaterThanOrEqual(512);
  expect(exported.spans.length).toBeLessThan(700);
});
