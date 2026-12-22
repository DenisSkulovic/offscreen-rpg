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
import type { DenyReason } from '@offscreen/usage/composition';
import { runModelCall } from '../../src/call.js';
import { settleOpenCalls } from '../../src/recovery.js';
import {
  ATTEMPT,
  callRow,
  clear,
  clearanceOf,
  reported,
  scenario,
  sentOutcome,
  unsentOutcome,
} from './harness.js';

const exporter = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  }),
);
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());

const refusal = (reason: DenyReason) =>
  Promise.resolve({ status: 'denied' as const, reason });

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
      'gen_ai.response.id': 'gen-1',
      'gen_ai.usage.input_tokens': 4,
      'gen_ai.usage.output_tokens': 3,
      'offscreen.usage.cost_known': true,
      'offscreen.usage.cost_usd': 0.000123,
      'offscreen.usage.cost_basis': 'reported',
      'offscreen.usage.cost_stated': true,
      'offscreen.usage.stated_cost_usd': 0.000123,
      'offscreen.usage.rated_cost_usd': 0.0000024,
    });
    assert.notEqual(span.status.code, SpanStatusCode.ERROR);
    assert.deepEqual(span.events, []);
    assert.doesNotMatch(JSON.stringify(span.attributes), /Be brief|Done\.|hi/);
  });

  it('MEX-53 a call proven unsent says it was not sent', async (t) => {
    const s = await scenario(t, {
      script: { outcome: unsentOutcome(), skipPermit: true },
    });
    await runModelCall(s.deps, s.input);

    assert.deepEqual(onlySpan().attributes, {
      ...BASE,
      'offscreen.model_call.try': 1,
      'offscreen.model_call.dispatch': 'not_sent',
      'offscreen.model_call.outcome': 'released',
      'offscreen.model_call.result_code': 'unsent',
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

  it('MEX-53 a proposal step says how many calls, what the supplier reported and the consumer identifiers', async (t) => {
    const s = await scenario(t, {
      script: {
        outcome: sentOutcome({
          result: {
            kind: 'proposals',
            calls: [
              { toolCallId: 'a', toolName: 'read_file', input: {} },
              { toolCallId: 'b', toolName: 'submit', input: {} },
            ],
            responseMessages: [],
          },
          evidence: {
            ...reported(),
            finishReason: 'tool-calls',
            usage: { input: 4, output: 3, cachedInput: 2, reasoning: 1 },
          },
        }),
      },
    });
    await runModelCall(s.deps, {
      ...s.input,
      traceAttributes: { 'offscreen.story.id': 'story-1' },
    });

    const { attributes } = onlySpan();
    assert.equal(attributes['offscreen.story.id'], 'story-1');
    assert.equal(attributes['offscreen.model_call.proposed_calls'], 2);
    assert.deepEqual(attributes['gen_ai.response.finish_reasons'], [
      'tool-calls',
    ]);
    // The stream omitted the counts, so the reply's are reported.
    assert.equal(attributes['gen_ai.usage.input_tokens'], 4);
    assert.equal(attributes['gen_ai.usage.output_tokens'], 3);
    assert.equal(attributes['gen_ai.usage.cache_read.input_tokens'], 2);
    assert.equal(attributes['gen_ai.usage.reasoning.output_tokens'], 1);
  });

  it('MEX-53 a charge Usage has not cleared says so and claims no known cost', async (t) => {
    const s = await scenario(t, {
      usage: {
        attemptClearance: () => Promise.resolve(clearanceOf('flagged')),
      },
    });
    await runModelCall(s.deps, s.input);

    const { attributes } = onlySpan();
    assert.equal(
      attributes['offscreen.model_call.settlement_reason'],
      'usage-flagged',
    );
    assert.equal(attributes['error.type'], 'usage-flagged');
    assert.equal(attributes['offscreen.usage.cost_known'], false);
  });

  it('MEX-53 a call Usage refuses carries the refusal', async (t) => {
    const s = await scenario(t, {
      usage: { reserveAttempt: () => refusal('account_limit_exceeded') },
    });
    await runModelCall(s.deps, s.input);

    const { attributes } = onlySpan();
    assert.equal(
      attributes['offscreen.model_call.refusal'],
      'account_limit_exceeded',
    );
    assert.equal(attributes['offscreen.model_call.dispatch'], 'not_sent');
  });

  it('MEX-53 a settlement that throws after the send is unresolved, with its error class', async (t) => {
    const s = await scenario(t, {
      usage: {
        settleAttempt: () => Promise.reject(new Error('secret-settle-text')),
      },
    });
    await assert.rejects(runModelCall(s.deps, s.input));

    const { attributes } = onlySpan();
    assert.equal(attributes['offscreen.model_call.dispatch'], 'sent');
    assert.equal(attributes['offscreen.model_call.settlement'], 'unresolved');
    assert.equal(attributes['offscreen.usage.cost_known'], false);
    assert.equal(attributes['error.type'], 'exception');
    assert.doesNotMatch(JSON.stringify(attributes), /secret/);
  });

  it('MEX-53 the rated cost is the tokens at the prices, even above the reservation', async (t) => {
    const s = await scenario(t, {
      script: {
        outcome: sentOutcome({
          evidence: {
            effectIds: ['gen-1'],
            usage: { input: 0, output: 1_000_000 },
          },
        }),
      },
    });
    await runModelCall(s.deps, s.input);
    const { attributes } = onlySpan();
    assert.equal(attributes['offscreen.usage.cost_usd'], 0.001);
    assert.equal(attributes['offscreen.usage.rated_cost_usd'], 0.6);
  });

  it('MEX-53 a call another run settled first reports the cost Usage holds', async (t) => {
    const s = await scenario(t, {
      world: {
        row: callRow({ state: 'reserved', usageAttemptId: ATTEMPT }),
        updateMoves: false,
      },
      usage: {
        attemptClearance: () =>
          Promise.resolve({
            ...clear,
            settlement: { costMicrousd: 1_000n, effectId: 'gen-1' },
          }),
      },
      script: {
        outcome: sentOutcome({ result: { kind: 'failed', code: 'bad' } }),
      },
    });
    await runModelCall(s.deps, s.input);
    const { attributes } = onlySpan();
    assert.equal(attributes['offscreen.usage.cost_known'], true);
    assert.equal(attributes['offscreen.usage.cost_usd'], 0.001);
    assert.equal(attributes['offscreen.usage.cost_basis'], undefined);
  });

  it('MEX-54 a call resolved later reports its final cost', async (t) => {
    const s = await scenario(t, {
      world: {
        calls: [callRow({ state: 'held', usageAttemptId: ATTEMPT })],
      },
      usage: {
        attemptClearance: () =>
          Promise.resolve({
            status: 'clear' as const,
            attemptId: ATTEMPT,
            state: 'settled' as const,
            amountMicrousd: 1_000n,
            settlement: { costMicrousd: 250n, effectId: 'late-1' },
          }),
      },
    });
    await settleOpenCalls(s.deps.db, {
      operationId: s.input.operationId,
      execution: s.input.execution,
      scope: s.input.scope,
      traceAttributes: { 'offscreen.story.id': 'story-1' },
    });

    const span = onlySpan();
    assert.equal(span.name, 'resolve model call');
    assert.deepEqual(span.attributes, {
      'offscreen.story.id': 'story-1',
      'offscreen.model_call.step': 1,
      'offscreen.model_call.settlement': 'settled',
      'offscreen.usage.cost_known': true,
      'offscreen.usage.cost_usd': 0.00025,
      'gen_ai.response.id': 'late-1',
    });
  });
});
