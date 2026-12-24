import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTestFinished, test, vi } from 'vitest';
import { context, ROOT_CONTEXT, trace } from '@opentelemetry/api';
import {
  BasicTracerProvider,
  SimpleSpanProcessor,
  type ReadableSpan,
} from '@opentelemetry/sdk-trace-base';
import { step, VOCABULARY } from '../../test/fixtures/agent-tracing.js';
import { textOf } from '../../test/fixtures/stub-exporters.js';
import { AgentTracer } from './agent-tracer.client.js';
import type {
  AgentTracingDiagnostic,
  MetadataRecord,
} from './agent-tracing.types.js';
import { ObservedExporter } from './observed-exporter.client.js';

/** A tracer over a provider that hands each ended span to memory at once. */
function tracer(code = 0) {
  const sent: ReadableSpan[] = [];
  const exporter = new ObservedExporter({
    export: (spans, done) => {
      sent.push(...spans);
      Reflect.apply(done, undefined, [{ code }]);
    },
    shutdown: () => Promise.resolve(),
  });
  const provider = new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  });
  const diagnostics: AgentTracingDiagnostic[] = [];
  const tracing = new AgentTracer(
    provider,
    exporter,
    VOCABULARY,
    (reported) => {
      diagnostics.push(reported);
    },
  );
  return {
    tracing,
    diagnostics,
    spans: () => sent,
    provider,
  };
}

test('OBS-25 a declared record is exported with its kind, attributes, times and an error status without message', () => {
  const { tracing, diagnostics, spans } = tracer();
  const attemptId = randomUUID();
  tracing.record(step({ 'session.id': attemptId }, { failed: true }));
  const [span, ...others] = spans();
  assert.ok(span);
  assert.equal(others.length, 0);
  assert.equal(span.name, 'demo.step');
  assert.deepEqual(span.status, { code: 2 });
  assert.deepEqual(span.attributes, {
    'openinference.span.kind': 'LLM',
    'session.id': attemptId,
    'demo.outcome': 'ok',
    'demo.count': 3,
    'demo.cost': '0.0125',
  });
  assert.deepEqual(span.startTime, [1_700_000_000, 0]);
  assert.deepEqual(span.endTime, [1_700_000_000, 5_000_000]);
  assert.deepEqual(diagnostics, []);
});

test('OBS-25 a record that did not fail has no error status, and each record is a trace of its own', () => {
  const { tracing, spans } = tracer();
  tracing.record(step());
  tracing.record(step());
  const [first, second] = spans();
  assert.ok(first && second);
  assert.deepEqual(first.status, { code: 0 });
  assert.equal(first.parentSpanContext, undefined);
  assert.notEqual(first.spanContext().traceId, second.spanContext().traceId);
});

test('OBS-26 OBS-27 a record with anything undeclared or unaccepted is dropped whole, and reported once', () => {
  const { tracing, diagnostics, spans } = tracer();
  const kept = randomUUID();
  const dropped = [
    step({}, { name: 'demo.unknown' }),
    step({ 'free.text': 'marker' }),
    step({ 'demo.count': 101 }),
    step({ 'demo.count': 1.5 }),
    step({ 'demo.outcome': 'marker outcome' }),
    step({ 'demo.cost': '1e5' }),
    step({ 'demo.cost': 0.5 }),
    step({ 'session.id': 'not-a-uuid-marker' }),
    {
      ...step(),
      name: 'demo.other',
      attributes: { 'session.id': randomUUID(), 'demo.outcome': 'ok' },
    },
  ];
  const droppedIds = dropped.map((record) =>
    String(record.attributes['session.id']),
  );
  for (const record of dropped) {
    tracing.record(record);
  }
  tracing.record(step({ 'session.id': kept, 'demo.cost': undefined }));

  const body = textOf(spans());
  assert.ok(body.includes(kept));
  for (const marker of ['marker', 'demo.unknown', 'free.text', ...droppedIds]) {
    assert.equal(body.includes(marker), false, `${marker} was exported`);
  }
  assert.equal(spans().length, 1);
  assert.deepEqual(diagnostics, ['agent_tracing_span_rejected']);
});

test('OBS-27 record never throws, also on malformed input and after shutdown', async () => {
  const { tracing, diagnostics, spans } = tracer();
  for (const record of [
    undefined,
    null,
    {},
    step({}, { startedAtMs: Number.NaN }),
    Object.assign(step(), { attributes: null }),
  ]) {
    assert.doesNotThrow(() => {
      Reflect.apply(tracing.record.bind(tracing), undefined, [record]);
    });
  }
  assert.deepEqual(diagnostics, ['agent_tracing_span_rejected']);
  await tracing.shutdown();
  assert.doesNotThrow(() => {
    tracing.record(step());
  });
  assert.equal(spans().length, 0);
});

test('OBS-27 record never throws when the span cannot be recorded', () => {
  const { tracing, spans } = tracer();
  const unrecordable: MetadataRecord = {
    ...step(),
    get failed(): boolean {
      throw new Error('unreadable record');
    },
  };
  assert.doesNotThrow(() => {
    tracing.record(unrecordable);
  });
  assert.equal(spans().length, 0);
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
  const { tracing, spans } = tracer();
  tracing.record(step());
  assert.equal(spans()[0]?.parentSpanContext, undefined);
  assert.notEqual(spans()[0]?.spanContext().traceId, 'ab'.repeat(16));
});

test('OBS-28 shutdown resolves once and reports a failed export', async () => {
  const { tracing, diagnostics } = tracer(1);
  tracing.record(step());
  const first = tracing.shutdown();
  assert.equal(tracing.shutdown(), first);
  await first;
  assert.deepEqual(diagnostics, ['agent_tracing_shutdown_failed']);
});

test('OBS-28 a shutdown after successful exports reports nothing', async () => {
  const { tracing, diagnostics } = tracer();
  tracing.record(step());
  await tracing.shutdown();
  assert.deepEqual(diagnostics, []);
});

test('OBS-28 a provider that never stops is given up at the bound and reported', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const { tracing, diagnostics, provider } = tracer();
  vi.spyOn(provider, 'shutdown').mockImplementation(
    () => new Promise(() => void 0),
  );
  const stopping = tracing.shutdown();
  await Promise.resolve();
  vi.advanceTimersByTime(5_000);
  await stopping;
  assert.deepEqual(diagnostics, ['agent_tracing_shutdown_failed']);
});
