// Specification: the content-free span of one funded model call (MEX-53). A real OpenTelemetry
// SDK provider collects the spans; the database is scripted and Usage faked. Provider-free.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { context, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { runModelCall } from '../../src/call.js';
import {
  ATTEMPT,
  callRow,
  clearanceOf,
  scenario,
  sentOutcome,
  unqualified,
  unsentOutcome,
} from './harness.js';

const exporter = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  }),
);
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());

const BASE = {
  'gen_ai.operation.name': 'chat',
  'gen_ai.provider.name': 'openrouter',
  'gen_ai.request.model': 'model-a',
  'offscreen.model_call.step': 1,
};

function onlySpan() {
  const [span, ...rest] = exporter.getFinishedSpans();
  assert.ok(span !== undefined, 'no span');
  assert.equal(rest.length, 0);
  return span;
}

describe('the span of one model call', () => {
  beforeEach(() => {
    exporter.reset();
  });

  it('MEX-53 a sent, settled and accepted call reports its tokens and cost, and no content', async (t) => {
    const s = await scenario(t);
    await runModelCall(s.deps, s.input);

    const span = onlySpan();
    assert.equal(span.name, 'chat model-a');
    assert.equal(span.kind, SpanKind.CLIENT);
    assert.equal(span.instrumentationScope.name, 'offscreen.model-execution');
    assert.deepEqual(span.attributes, {
      ...BASE,
      'offscreen.model_call.try': 1,
      'offscreen.model_call.dispatch': 'sent',
      'offscreen.model_call.result': 'answer',
      'offscreen.model_call.settlement': 'settled',
      'offscreen.model_call.outcome': 'accepted',
      'gen_ai.usage.input_tokens': 4,
      'gen_ai.usage.output_tokens': 3,
      'offscreen.usage.cost_known': true,
      'offscreen.usage.cost_usd': 0.000123,
    });
    assert.notEqual(span.status.code, SpanStatusCode.ERROR);
    assert.deepEqual(span.events, []);
    assert.doesNotMatch(JSON.stringify(span.attributes), /Be brief|Done\.|hi/);
  });

  it('MEX-53 a charge that is not known is held, with no cost and no token count', async (t) => {
    const s = await scenario(t, {
      usage: {
        attemptClearance: () => Promise.resolve(clearanceOf('pending')),
      },
      script: {
        outcome: sentOutcome({
          result: { kind: 'unknown', code: 'cleanup-unconfirmed' },
          evidence: unqualified(['gen-1']),
        }),
      },
    });
    await runModelCall(s.deps, s.input);

    const span = onlySpan();
    assert.deepEqual(span.attributes, {
      ...BASE,
      'offscreen.model_call.try': 1,
      'offscreen.model_call.dispatch': 'sent',
      'offscreen.model_call.result': 'unknown',
      'offscreen.model_call.result_code': 'cleanup-unconfirmed',
      'offscreen.model_call.settlement': 'unresolved',
      'offscreen.model_call.outcome': 'held',
      'offscreen.usage.cost_known': false,
      'error.type': 'held',
    });
    assert.equal(span.status.code, SpanStatusCode.ERROR);
    assert.equal(span.status.message, undefined);
  });

  it('MEX-53 a call proven unsent says it was not sent', async (t) => {
    const s = await scenario(t, { script: { outcome: unsentOutcome() } });
    await runModelCall(s.deps, s.input);

    assert.deepEqual(onlySpan().attributes, {
      ...BASE,
      'offscreen.model_call.try': 1,
      'offscreen.model_call.dispatch': 'not_sent',
      'offscreen.model_call.outcome': 'released',
    });
  });

  it('MEX-53 a replay says so and repeats no count or cost', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow({ state: 'settled', usageAttemptId: ATTEMPT }) },
    });
    await runModelCall(s.deps, s.input);

    assert.deepEqual(onlySpan().attributes, {
      ...BASE,
      'offscreen.model_call.dispatch': 'replayed',
      'offscreen.model_call.outcome': 'failed',
      'error.type': 'model_failure',
    });
  });

  it('MEX-53 a run that throws is an error span without the error message', async (t) => {
    const s = await scenario(t, {
      world: {
        failing: new Map([['model_call', new Error('secret-database-text')]]),
      },
    });
    await assert.rejects(runModelCall(s.deps, s.input));

    const span = onlySpan();
    assert.equal(span.attributes['offscreen.model_call.outcome'], 'error');
    assert.equal(span.status.code, SpanStatusCode.ERROR);
    assert.doesNotMatch(
      JSON.stringify([span.attributes, span.events, span.status]),
      /secret/,
    );
  });
});
