import { context, trace, SpanStatusCode } from '@opentelemetry/api';
import type { Tracer } from '@opentelemetry/api';
import { BasicTracerProvider } from '@opentelemetry/sdk-trace-base';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';
import { expect, test } from 'vitest';

import { textOf } from '../../test/fixtures/stub-exporters.js';
import { withOnly } from './span.mapper.js';

/** A real finished span with everything an instrumentation could add, and its parent. */
function setup() {
  const ended: ReadableSpan[] = [];
  const tracer: Tracer = new BasicTracerProvider({
    spanProcessors: [
      {
        onStart: () => void 0,
        onEnd: (span) => ended.push(span),
        forceFlush: () => Promise.resolve(),
        shutdown: () => Promise.resolve(),
      },
    ],
  }).getTracer('probe');
  const parent = tracer.startSpan('parent-span');
  const span = tracer.startSpan(
    'probe-span',
    {
      attributes: { 'kept.key': 'kept-value', 'url.full': 'dropped-url-value' },
      links: [
        {
          context: {
            traceId: 'ab'.repeat(16),
            spanId: 'cd'.repeat(8),
            traceFlags: 1,
          },
          attributes: { 'dropped.link.key': 'dropped-link-value' },
        },
      ],
    },
    trace.setSpan(context.active(), parent),
  );
  span.addEvent('dropped-event-name');
  span.recordException(new Error('dropped-exception-message'));
  span.setStatus({
    code: SpanStatusCode.ERROR,
    message: 'dropped-status-message',
  });
  span.end();
  const [full] = ended;
  if (full === undefined) {
    throw new Error('the span did not end');
  }
  return { full, parent };
}

test('OBS-34 a reduced span keeps only the listed attributes, no events, links or status description', () => {
  const { full } = setup();

  const reduced = withOnly(new Set(['kept.key']), full);

  const sent = textOf([reduced]);
  expect(sent).toMatch(/probe-span/);
  expect(sent).toMatch(/kept-value/);
  expect(sent).not.toMatch(
    /url\.full|dropped-url-value|dropped-link-value|dropped-event-name|dropped-exception-message|dropped-status-message/,
  );
  expect(reduced).toMatchObject({
    attributes: { 'kept.key': 'kept-value' },
    status: { code: 2 },
    events: [],
    links: [],
    droppedAttributesCount: 1,
    droppedEventsCount: 2,
    droppedLinksCount: 1,
  });
});

test('OBS-44 a reduced span keeps its trace and parent span identity', () => {
  const { full, parent } = setup();

  const reduced = withOnly(new Set(), full);

  expect(reduced.parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
  expect(reduced.spanContext().traceId).toBe(parent.spanContext().traceId);
  expect(reduced.spanContext().spanId).toBe(full.spanContext().spanId);
});

test.each([
  { field: 'name' },
  { field: 'kind' },
  { field: 'startTime' },
  { field: 'endTime' },
  { field: 'duration' },
  { field: 'ended' },
  { field: 'resource' },
  { field: 'instrumentationScope' },
] as const)('OBS-44 a reduced span keeps its $field', ({ field }) => {
  const { full } = setup();

  const reduced = withOnly(new Set(), full);

  expect(reduced[field]).toBe(full[field]);
});
