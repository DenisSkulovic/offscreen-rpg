import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';
import { BasicTracerProvider } from '@opentelemetry/sdk-trace-base';
import {
  context,
  trace,
  SpanStatusCode,
  type Tracer,
} from '@opentelemetry/api';
import { textOf } from '../../test/fixtures/stub-exporters.js';
import { withOnly } from './span.mapper.js';

/** A real finished span with everything an instrumentation could add, and its parent. */
function finished() {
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
  assert.ok(full);
  return { full, parent };
}

test('OBS-34 a reduced span keeps only the listed attributes, no events, links or status description', () => {
  const { full } = finished();
  const reduced = withOnly(new Set(['kept.key']), full);
  const sent = textOf([reduced]);
  assert.match(sent, /probe-span/);
  assert.match(sent, /kept-value/);
  assert.doesNotMatch(
    sent,
    /url\.full|dropped-url-value|dropped-link-value|dropped-event-name|dropped-exception-message|dropped-status-message/,
  );
  assert.deepEqual(reduced.attributes, { 'kept.key': 'kept-value' });
  assert.deepEqual(reduced.status, { code: 2 });
  assert.deepEqual([reduced.events, reduced.links], [[], []]);
  assert.equal(reduced.droppedAttributesCount, 1);
  assert.equal(reduced.droppedEventsCount, 2);
  assert.equal(reduced.droppedLinksCount, 1);
});

test('OBS-34 a reduced span keeps its trace and parent span identity, name, times and resource', () => {
  const { full, parent } = finished();
  const reduced = withOnly(new Set(), full);
  assert.equal(reduced.parentSpanContext?.spanId, parent.spanContext().spanId);
  assert.equal(reduced.spanContext().traceId, parent.spanContext().traceId);
  assert.equal(reduced.spanContext().spanId, full.spanContext().spanId);
  for (const field of [
    'name',
    'kind',
    'startTime',
    'endTime',
    'duration',
    'ended',
    'resource',
    'instrumentationScope',
  ] as const) {
    assert.equal(reduced[field], full[field], field);
  }
});
