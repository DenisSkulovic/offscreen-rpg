// Specification: the span of a run of an attempt and the spans of its refused calls, SP-223,
// SP-225, SP-226 and SP-255, and that they change nothing (SP-182). A real OpenTelemetry SDK
// provider collects them; the span of a call that ran is proved in tool-span.state.
import assert from 'node:assert/strict';
import { beforeEach, describe, it, vi } from 'vitest';
import { SpanStatusCode } from '@opentelemetry/api';
import { AttemptTraceState } from './attempt-trace.state.js';
import {
  exporter,
  runningAttempt,
  onlySpan,
  IDENTITY,
} from '../../test/fixtures/run-spans.js';

beforeEach(() => {
  exporter.reset();
});

describe('the span of a run', () => {
  it('SP-223 names the attempt, its outcome, reason and turn code, and marks a failure', async () => {
    const end = {
      outcome: 'failed',
      reason: 'work_limit',
      turnCode: 'step-limit',
    } as const;
    assert.equal(
      await new AttemptTraceState(runningAttempt).traceRun(() =>
        Promise.resolve(end),
      ),
      end,
    );

    const span = onlySpan();
    assert.equal(span.name, 'invoke_agent storyteller');
    assert.deepEqual(span.attributes, {
      ...IDENTITY,
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'storyteller',
      'offscreen.story.step.kind': 'opening',
      'offscreen.story.mode': 'scripted',
      'offscreen.story.attempt.outcome': 'failed',
      'offscreen.story.attempt.reason': 'work_limit',
      'offscreen.story.turn.code': 'step-limit',
    });
    assert.equal(span.status.code, SpanStatusCode.ERROR);
  });

  it('SP-223 a published run is no error and has no reason', async () => {
    await new AttemptTraceState(runningAttempt).traceRun(() =>
      Promise.resolve({ outcome: 'published' as const }),
    );
    const { attributes, status } = onlySpan();
    assert.equal(attributes['offscreen.story.attempt.outcome'], 'published');
    assert.ok(!('offscreen.story.attempt.reason' in attributes));
    assert.equal(status.code, SpanStatusCode.UNSET);
  });

  it('SP-223 a run that throws is interrupted, and the error passes unchanged and unwritten', async () => {
    const error = new Error('secret detail');
    await assert.rejects(
      new AttemptTraceState(runningAttempt).traceRun(() =>
        Promise.reject(error),
      ),
      (thrown) => thrown === error,
    );
    const { attributes, status, events } = onlySpan();
    assert.equal(attributes['offscreen.story.attempt.outcome'], 'interrupted');
    assert.deepEqual(status, { code: SpanStatusCode.ERROR });
    assert.deepEqual(events, []);
  });

  it('SP-226 SP-255 writes each refused call with the time of its refusal', () => {
    const atMs = Date.now() - 5;
    new AttemptTraceState(runningAttempt).writeRefused([
      { ordinal: 4, tool: 'submit', code: 'submission-not-run', atMs },
    ]);
    const span = onlySpan();
    assert.equal(span.name, 'execute_tool submit');
    assert.deepEqual(span.attributes, {
      ...IDENTITY,
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'submit',
      'offscreen.tool.ordinal': 4,
      'offscreen.tool.outcome': 'recoverable',
      'error.type': 'submission-not-run',
    });
    assert.deepEqual(span.status, { code: SpanStatusCode.ERROR });
    const millis = ([s, ns]: readonly [number, number]) => s * 1000 + ns / 1e6;
    assert.equal(millis(span.startTime), atMs);
    assert.equal(millis(span.endTime), atMs);
  });

  it('SP-182 a run ends the same when the exporter fails', async () => {
    const failing = vi.spyOn(exporter, 'export').mockImplementation(() => {
      throw new Error('export failed');
    });
    try {
      const end = { outcome: 'published' } as const;
      const run = () => Promise.resolve(end);
      const traced = new AttemptTraceState(runningAttempt).traceRun(run);
      assert.equal(await traced, end);
      assert.equal(failing.mock.calls.length, 1, 'the span was exported');
    } finally {
      failing.mockRestore();
    }
  });
});

it.todo(
  'SP-253 a turn that several Workers ran is one span with every call as its child',
);
it.todo('SP-254 an attempt that recovery ends has no span of its turn');
