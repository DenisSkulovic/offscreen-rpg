// Specification: the spans of an attempt and of its tool calls, SP-223 to SP-226. A real
// OpenTelemetry SDK provider collects them. Whole attempts are proved in attempt-telemetry.integration;
// the report of an attempt's end in attempt.service and story-host.client.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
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
});
