import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  context,
  ROOT_CONTEXT,
  SpanStatusCode,
  trace,
  type Span,
  type Tracer,
  type TracerProvider,
} from '@opentelemetry/api';
import { ended } from '../../test/fixtures/observation-telemetry.js';
import { stub } from '../../test/fixtures/stub.js';
import { OperationTraceClient } from './operation-trace.client.js';
import { OPERATION_SCOPE } from './operation-trace.types.js';

const operations = new OperationTraceClient();

test('API-51 an operation inside a request is one child span that says only returned or threw', async () => {
  const parent = trace.getTracer('offscreen.http').startSpan('GET');
  const failure = new Error('SECRET-EXCEPTION');
  const from = ended.length;
  await context.with(trace.setSpan(ROOT_CONTEXT, parent), async () => {
    assert.equal(
      await operations.traceOperation('story.choose', () =>
        Promise.resolve('value'),
      ),
      'value',
    );
    await assert.rejects(
      operations.traceOperation('story.choose', () => Promise.reject(failure)),
      (error) => error === failure,
    );
  });
  parent.end();
  const [returned, threw] = ended.slice(from);
  for (const [span, outcome, code] of [
    [returned, 'returned', SpanStatusCode.UNSET],
    [threw, 'threw', SpanStatusCode.ERROR],
  ] as const) {
    assert.equal(span?.name, 'story.choose');
    assert.equal(span.instrumentationScope.name, OPERATION_SCOPE);
    assert.equal(span.parentSpanContext?.spanId, parent.spanContext().spanId);
    assert.deepEqual(
      [span.status, span.events, span.attributes],
      [{ code }, [], { 'offscreen.operation.outcome': outcome }],
    );
  }
});

test('API-63 without a recording request span the operation just runs', async () => {
  const from = ended.length;
  let calls = 0;
  const run = () =>
    operations.traceOperation('story.start', () => {
      calls += 1;
      return Promise.resolve('value');
    });
  assert.equal(await run(), 'value');
  const over = trace.getTracer('offscreen.http').startSpan('GET');
  over.end();
  assert.equal(
    await context.with(trace.setSpan(ROOT_CONTEXT, over), run),
    'value',
  );
  assert.equal(calls, 2);
  assert.deepEqual(
    ended.slice(from).map((span) => span.name),
    ['GET'],
  );
});

// Last: it replaces the global tracer provider.
test('API-63 a tracing fault neither repeats the operation nor changes what it does', async () => {
  const boom = () => {
    throw new Error('telemetry broke');
  };
  type Run = (span: Span) => unknown;
  const faults: Record<
    string,
    (name: string, options: unknown, run: Run) => unknown
  > = {
    startThrows: boom,
    startThrowsAfterTheCallback: (_name, _options, run) => {
      const span: Span = stub<Span>({
        setAttribute: () => span,
        setStatus: () => span,
        end: () => undefined,
      });
      run(span);
      boom();
    },
    startNeverCallsBack: () => undefined,
    endingThrows: (_name, _options, run) =>
      run(stub<Span>({ setAttribute: boom, setStatus: boom, end: boom })),
  };
  // A span that claims to be recording, so the helper tries to trace.
  const recording = trace.setSpan(
    ROOT_CONTEXT,
    stub<Span>({ isRecording: () => true }),
  );
  const failure = new Error('application failure');
  for (const [fault, startActiveSpan] of Object.entries(faults)) {
    const tracer = stub<Tracer>({ startSpan: boom });
    // Set apart from the stub: a fault is no overload of the tracer's own method.
    Reflect.set(tracer, 'startActiveSpan', startActiveSpan);
    trace.disable();
    trace.setGlobalTracerProvider(
      stub<TracerProvider>({ getTracer: () => tracer }),
    );
    let calls = 0;
    await context.with(recording, async () => {
      assert.equal(
        await operations.traceOperation('story.start', () =>
          Promise.resolve(++calls),
        ),
        1,
        fault,
      );
      await assert.rejects(
        operations.traceOperation('story.start', () => {
          calls += 1;
          return Promise.reject(failure);
        }),
        (error) => error === failure,
        fault,
      );
    });
    assert.equal(calls, 2, fault);
  }
});
