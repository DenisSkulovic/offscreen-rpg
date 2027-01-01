import {
  context,
  ROOT_CONTEXT,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import {
  BasicTracerProvider,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';
import { expect, onTestFinished, test, vi } from 'vitest';

import {
  DIGEST,
  SESSION_ID,
  step,
  VOCABULARY,
} from '../../test/fixtures/agent-tracing.js';
import { textOf } from '../../test/fixtures/stub-exporters.js';
import { AgentTracer } from './agent-tracer.client.js';
import type {
  AgentTracingDiagnostic,
  MetadataRecord,
} from './agent-tracing.types.js';
import { ObservedExporter } from './observed-exporter.client.js';

const OTHER_ID = '01890a5d-ac96-774b-bcce-b302099a8058';

/** A tracer over a provider that hands each ended span to memory at once. */
function setup({ code = 0 }: { readonly code?: number } = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const spans: ReadableSpan[] = [];
  const exporter = new ObservedExporter({
    export: (ended, done) => {
      spans.push(...ended);
      Reflect.apply(done, undefined, [{ code }]);
    },
    shutdown: () => Promise.resolve(),
  });
  const provider = new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  });
  const diagnostics: AgentTracingDiagnostic[] = [];
  const tracer = new AgentTracer(provider, exporter, VOCABULARY, (reported) => {
    diagnostics.push(reported);
  });
  return { tracer, diagnostics, spans, provider };
}

test('OBS-25 a declared record is exported with its kind, attributes, times and an error status without message', () => {
  const { tracer, diagnostics, spans } = setup();

  tracer.record(step({}, { failed: true }));

  expect(
    spans.map(({ name, status, attributes, startTime, endTime }) => ({
      name,
      status,
      attributes,
      startTime,
      endTime,
    })),
  ).toStrictEqual([
    {
      name: 'demo.step',
      status: { code: 2 },
      attributes: {
        'openinference.span.kind': 'LLM',
        'session.id': SESSION_ID,
        'demo.outcome': 'ok',
        'demo.count': 3,
        'demo.cost': '0.0125',
      },
      startTime: [1_700_000_000, 0],
      endTime: [1_700_000_000, 5_000_000],
    },
  ]);
  expect(diagnostics).toStrictEqual([]);
});

test('OBS-25 OBS-49 a record with a declared digest is exported with it', () => {
  const { tracer, diagnostics, spans } = setup();

  tracer.record(step({ 'demo.digest': DIGEST }));

  expect(spans.map((span) => span.attributes['demo.digest'])).toStrictEqual([
    DIGEST,
  ]);
  expect(diagnostics).toStrictEqual([]);
});

test('OBS-25 a record that did not fail has no error status, and each record is a trace of its own', () => {
  const { tracer, spans } = setup();

  tracer.record(step());
  tracer.record(step());

  expect(spans.map((span) => span.status)).toStrictEqual([
    { code: 0 },
    { code: 0 },
  ]);
  expect(spans.map((span) => span.parentSpanContext)).toStrictEqual([
    undefined,
    undefined,
  ]);
  expect(new Set(spans.map((span) => span.spanContext().traceId)).size).toBe(2);
});

test('OBS-76 a record with children is exported as one trace, in which each child names the record span as its parent', () => {
  const { tracer, diagnostics, spans } = setup();
  const children = [
    step({ 'demo.count': 1 }, { failed: true }),
    step({ 'demo.count': 2 }),
  ];

  tracer.record({ ...step(), children });

  const root = spans.find((span) => span.attributes['demo.count'] === 3);
  expect(
    spans
      .map((span) => ({
        count: span.attributes['demo.count'],
        traceId: span.spanContext().traceId,
        parent: span.parentSpanContext?.spanId,
        status: span.status.code,
      }))
      .toSorted((a, b) => Number(a.count) - Number(b.count)),
  ).toStrictEqual([
    {
      count: 1,
      traceId: root?.spanContext().traceId,
      parent: root?.spanContext().spanId,
      status: SpanStatusCode.ERROR,
    },
    {
      count: 2,
      traceId: root?.spanContext().traceId,
      parent: root?.spanContext().spanId,
      status: SpanStatusCode.UNSET,
    },
    {
      count: 3,
      traceId: root?.spanContext().traceId,
      parent: undefined,
      status: SpanStatusCode.UNSET,
    },
  ]);
  expect(diagnostics).toStrictEqual([]);
});

test.each([
  { fault: 'an unknown name', record: step({}, { name: 'demo.unknown' }) },
  { fault: 'an undeclared attribute', record: step({ 'free.text': 'marker' }) },
  { fault: 'an integer over its maximum', record: step({ 'demo.count': 101 }) },
  { fault: 'a fraction for an integer', record: step({ 'demo.count': 1.5 }) },
  {
    fault: 'an unknown enum value',
    record: step({ 'demo.outcome': 'marker outcome' }),
  },
  { fault: 'an exponent', record: step({ 'demo.cost': '1e5' }) },
  { fault: 'a number for a decimal', record: step({ 'demo.cost': 0.5 }) },
  { fault: 'no UUID', record: step({ 'session.id': 'not-a-uuid-marker' }) },
  {
    fault: 'an undeclared attribute on one child',
    record: {
      ...step(),
      children: [step(), step({ 'free.text': 'marker' }), step()],
    },
  },
  {
    fault: 'an attribute of another span name',
    record: {
      ...step(),
      name: 'demo.other',
      attributes: { 'session.id': SESSION_ID, 'demo.outcome': 'ok' },
    },
  },
])(
  'OBS-26 OBS-27 a record with $fault is dropped whole and reported',
  ({ record }) => {
    const { tracer, diagnostics, spans } = setup();

    tracer.record(record);

    expect(spans).toStrictEqual([]);
    expect(diagnostics).toStrictEqual(['agent_tracing_span_rejected']);
  },
);

test('OBS-26 OBS-27 only the first dropped record is reported, and nothing of a dropped one reaches the export of a later one', () => {
  const { tracer, diagnostics, spans } = setup();
  tracer.record(step({ 'free.text': 'marker', 'session.id': OTHER_ID }));
  tracer.record(step({ 'session.id': OTHER_ID }, { name: 'demo.unknown' }));

  tracer.record(step({ 'demo.cost': undefined }));

  const sent = textOf(spans);
  expect(spans).toHaveLength(1);
  expect(sent).toContain(SESSION_ID);
  expect(sent).not.toMatch(/marker|demo\.unknown|free\.text/);
  expect(sent).not.toContain(OTHER_ID);
  expect(diagnostics).toStrictEqual(['agent_tracing_span_rejected']);
});

test.each([
  { input: 'undefined', record: undefined },
  { input: 'null', record: null },
  { input: 'an empty object', record: {} },
  {
    input: 'a time that is no number',
    record: step({}, { startedAtMs: Number.NaN }),
  },
  {
    input: 'no attributes',
    record: Object.assign(step(), { attributes: null }),
  },
])('OBS-50 record never throws on $input', ({ record }) => {
  const { tracer, diagnostics, spans } = setup();

  Reflect.apply(tracer.record.bind(tracer), undefined, [record]);

  expect(spans).toStrictEqual([]);
  expect(diagnostics).toStrictEqual(['agent_tracing_span_rejected']);
});

test('OBS-50 record never throws after shutdown, and exports nothing', async () => {
  const { tracer, spans } = setup();
  await tracer.shutdown();

  tracer.record(step());

  expect(spans).toStrictEqual([]);
});

test('OBS-50 record never throws when the span cannot be recorded', () => {
  const { tracer, spans } = setup();
  const unrecordable: MetadataRecord = {
    ...step(),
    get failed(): boolean {
      throw new Error('unreadable record');
    },
  };

  tracer.record(unrecordable);

  expect(spans).toStrictEqual([]);
});

test('OBS-24 OBS-25 a record is never a child of the span active in the process', () => {
  const active = trace.setSpanContext(ROOT_CONTEXT, {
    traceId: 'ab'.repeat(16),
    spanId: 'cd'.repeat(8),
    traceFlags: 1,
  });
  context.setGlobalContextManager({
    active: () => active,
    with: (_context, fn, thisArg, ...args) => fn.call(thisArg, ...args),
    bind: (_context, target) => target,
    enable() {
      return this;
    },
    disable() {
      return this;
    },
  });
  onTestFinished(() => {
    context.disable();
  });
  const { tracer, spans } = setup();

  tracer.record(step());

  expect(spans[0]?.parentSpanContext).toBeUndefined();
  expect(spans[0]?.spanContext().traceId).not.toBe('ab'.repeat(16));
});

test('OBS-28 shutdown returns the same promise and reports a failed export', async () => {
  const { tracer, diagnostics } = setup({ code: 1 });
  tracer.record(step());

  const first = tracer.shutdown();
  const second = tracer.shutdown();

  expect(second).toBe(first);
  await first;
  expect(diagnostics).toStrictEqual(['agent_tracing_shutdown_failed']);
});

test('OBS-28 a shutdown after successful exports reports nothing', async () => {
  const { tracer, diagnostics } = setup();
  tracer.record(step());

  await tracer.shutdown();

  expect(diagnostics).toStrictEqual([]);
});

test('OBS-28 a provider that never stops is given up at the bound and reported', async () => {
  const { tracer, diagnostics, provider } = setup();
  vi.spyOn(provider, 'shutdown').mockImplementation(
    () => new Promise(() => void 0),
  );
  const stopping = tracer.shutdown();
  await Promise.resolve();

  vi.advanceTimersByTime(5000);

  await stopping;
  expect(diagnostics).toStrictEqual(['agent_tracing_shutdown_failed']);
});
