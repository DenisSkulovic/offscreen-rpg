// Specification: the content-free span of one running funded call (MEX-53), as `CallTraceState`
// writes it, collected by a real OpenTelemetry SDK provider.
import assert from 'node:assert/strict';
import { beforeEach, it } from 'vitest';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import {
  inputOf,
  reported,
  sentOutcome,
  unstated,
} from '../../../test/fixtures/call-world.js';
import { exporter, onlySpan } from '../../../test/fixtures/spans.js';
import { CallTraceState } from './call-trace.state.js';
import { ModelCallUnacknowledged, ScopeMismatch } from './model-call.errors.js';
import type { ModelCallResult } from './model-call.types.js';

beforeEach(() => {
  exporter.reset();
});

const HELD: ModelCallResult = { kind: 'held' };

it('MEX-85 MEX-89 MEX-90 a proposal step says how many calls, what the supplier reported and the consumer identifiers', async () => {
  const trace = new CallTraceState(
    inputOf([], { traceAttributes: { 'offscreen.story.id': 'story-1' } }),
  );
  await trace.traceCall(() => {
    trace.recordSent(
      sentOutcome({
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
    );
    return Promise.resolve(HELD);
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

it('MEX-89 MEX-90 what the supplier does not report is left out, and a failed result carries its code', async () => {
  const trace = new CallTraceState(inputOf([], { ordinal: 2 }));
  await trace.traceCall(() => {
    trace.recordSent(
      sentOutcome({
        result: { kind: 'refused', code: 'final_only_proposal' },
        evidence: unstated(),
      }),
    );
    return Promise.resolve({ kind: 'failed', reason: 'model_failure' });
  });
  const span = onlySpan();
  assert.equal(span.name, 'chat model-a');
  assert.equal(span.kind, SpanKind.CLIENT);
  assert.deepEqual(span.attributes, {
    'gen_ai.operation.name': 'chat',
    'gen_ai.provider.name': 'openrouter',
    'gen_ai.request.model': 'model-a',
    'offscreen.model_call.step': 2,
    'offscreen.model_call.result': 'refused',
    'offscreen.model_call.result_code': 'final_only_proposal',
    'offscreen.model_call.outcome': 'failed',
    'error.type': 'model_failure',
  });
});

it('MEX-93 MEX-94 a held run is an error span named by why it is held, else as held', async () => {
  for (const [note, expected] of [
    [
      (t: CallTraceState) => {
        t.noteUnresolved('result-unavailable');
      },
      'result-unavailable',
    ],
    [
      (t: CallTraceState) => {
        t.noteRefusal('operation_closed');
      },
      'operation_closed',
    ],
    [() => undefined, 'held'],
  ] as const) {
    exporter.reset();
    const trace = new CallTraceState(inputOf([]));
    await trace.traceCall(() => {
      note(trace);
      // A held call has no cost, whatever was stated to Usage.
      trace.recordSettlement('0.5', HELD);
      return Promise.resolve(HELD);
    });
    const span = onlySpan();
    assert.equal(span.attributes['error.type'], expected);
    assert.equal(span.status.code, SpanStatusCode.ERROR);
    assert.equal('offscreen.usage.cost_usd' in span.attributes, false);
  }
});

it('MEX-94 MEX-96 a throw is an error span with its class from a closed set, and is passed on', async () => {
  for (const [error, expected] of [
    [new ModelCallUnacknowledged('secret'), 'ModelCallUnacknowledged'],
    [new ScopeMismatch('secret'), 'ScopeMismatch'],
    [new TypeError('secret'), 'exception'],
  ] as const) {
    exporter.reset();
    const trace = new CallTraceState(inputOf([]));
    await assert.rejects(
      trace.traceCall(() => Promise.reject(error)),
      (thrown) => thrown === error,
    );
    const span = onlySpan();
    assert.equal(span.attributes['error.type'], expected);
    assert.equal(span.attributes['offscreen.model_call.outcome'], 'error');
    assert.equal(span.status.code, SpanStatusCode.ERROR);
    assert.deepEqual(span.events, []);
    assert.doesNotMatch(
      JSON.stringify([span.attributes, span.status]),
      /secret/,
    );
  }
});
