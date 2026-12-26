// Specification: the span of an attempt's turn and, at its end, the spans of its refused calls,
// SP-223, SP-225, SP-226, SP-253 and SP-255, and that they change nothing (SP-182). A real
// OpenTelemetry SDK provider collects them; the span of a call that ran is proved in tool-span.state.
import assert from 'node:assert/strict';
import { beforeEach, describe, it, vi } from 'vitest';
import { context, SpanStatusCode, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import type { PlannedSpanClient } from '@offscreen/observability/planned-span';
import { AttemptTraceState } from './attempt-trace.state.js';
import {
  exporter,
  runningAttempt,
  onlySpan,
  DECLARED,
  IDENTITY,
  NOW,
} from '../../test/fixtures/run-spans.js';

context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());

beforeEach(() => {
  exporter.reset();
});

const PLANNED = {
  traceId: '0af7651916cd43dd8448eb211c80319c',
  parentSpanId: 'b7ad6b7169203331',
  spanId: '00f067aa0ba902b7',
  startedAtMs: Date.parse(NOW),
};

/** The planned-span client, keeping what it was asked to plan and write. */
function writing() {
  const planned: string[] = [];
  const written: Parameters<PlannedSpanClient['write']>[] = [];
  const state = new AttemptTraceState(runningAttempt, {
    plan: (key) => {
      planned.push(key);
      return PLANNED;
    },
    under: (_span, work) => work(),
    write: (...asked) => {
      written.push(asked);
    },
  });
  return { state, planned, written };
}

describe('the span of a turn', () => {
  it('SP-253 is planned under the attempt’s number and written once, with its plan', () => {
    const { state, planned, written } = writing();
    const span = state.plan();
    assert.deepEqual(planned, [runningAttempt.attemptId]);
    assert.equal(written.length, 0);
    state.write(span, { outcome: 'published', turnCode: 'ok' }, []);
    assert.equal(written.length, 1);
    assert.equal(written[0]?.[0], PLANNED);
  });

  it('SP-223 names the attempt, its outcome, reason and turn code, and marks a failure', () => {
    const { state, written } = writing();
    state.write(
      PLANNED,
      { outcome: 'failed', reason: 'work_limit', turnCode: 'step-limit' },
      [],
    );
    const [, end] = written[0] ?? [];
    assert.deepEqual(end, {
      scope: 'offscreen.story-play',
      name: 'invoke_agent storyteller',
      attributes: {
        ...IDENTITY,
        'gen_ai.operation.name': 'invoke_agent',
        'gen_ai.agent.name': 'storyteller',
        'offscreen.story.step.kind': 'opening',
        'offscreen.story.mode': 'scripted',
        'offscreen.story.attempt.outcome': 'failed',
        'offscreen.story.attempt.reason': 'work_limit',
        'offscreen.story.turn.code': 'step-limit',
      },
      failed: true,
    });
    assert.deepEqual(
      Object.keys(end.attributes).filter((key) => !DECLARED.has(key)),
      [],
      'the collector would drop this span',
    );
  });

  it('SP-223 a published turn is no error and has no reason', () => {
    const { state, written } = writing();
    state.write(PLANNED, { outcome: 'published' }, []);
    const [, end] = written[0] ?? [];
    assert.equal(end?.failed, false);
    assert.ok(!('offscreen.story.attempt.reason' in (end.attributes ?? {})));
  });

  it('SP-253 what runs under it is its child, and it is a child of the span that planned it', () => {
    const state = new AttemptTraceState(runningAttempt);
    const outer = trace.getTracer('probe').startSpan('activity');
    const planned = context.with(trace.setSpan(context.active(), outer), () =>
      state.plan(),
    );
    state.under(planned, () => {
      trace.getTracer('probe').startSpan('child').end();
    });
    assert.equal(planned.parentSpanId, outer.spanContext().spanId);
    assert.equal(onlySpan().parentSpanContext?.spanId, planned.spanId);
  });

  it('SP-226 SP-255 writes each refused call as its child, with the time of its refusal', () => {
    const state = new AttemptTraceState(runningAttempt);
    const planned = state.plan();
    const atMs = planned.startedAtMs + 5;
    state.write(planned, { outcome: 'published' }, [
      { ordinal: 4, tool: 'submit', code: 'submission-not-run', atMs },
    ]);
    const spans = exporter.getFinishedSpans();
    const refused = spans.find((s) => s.name === 'execute_tool submit');
    assert.ok(refused);
    assert.equal(refused.parentSpanContext?.spanId, planned.spanId);
    assert.deepEqual(refused.attributes, {
      ...IDENTITY,
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'submit',
      'offscreen.tool.ordinal': 4,
      'offscreen.tool.outcome': 'recoverable',
      'error.type': 'submission-not-run',
    });
    assert.deepEqual(refused.status, { code: SpanStatusCode.ERROR });
    const millis = ([s, ns]: readonly [number, number]) => s * 1000 + ns / 1e6;
    assert.equal(millis(refused.startTime), atMs);
    assert.equal(millis(refused.endTime), atMs);
  });

  it('SP-182 writing changes nothing when the exporter fails', () => {
    const failing = vi.spyOn(exporter, 'export').mockImplementation(() => {
      throw new Error('export failed');
    });
    try {
      const state = new AttemptTraceState(runningAttempt);
      state.write(state.plan(), { outcome: 'published' }, []);
      assert.equal(failing.mock.calls.length, 1, 'the span was exported');
    } finally {
      failing.mockRestore();
    }
  });
});

it.todo('a turn whose Activity runs again is one span');
