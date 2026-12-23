// Specification: the spans of an attempt and of its tool calls, SP-223 to SP-226. A real
// OpenTelemetry SDK provider collects them. Whole attempts are proved in attempt-telemetry.integration;
// the report of an attempt's end in attempt.service and story-host.client.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import type { RunningAttempt } from '../../../src/story/running-attempt.types.js';
import { AttemptTraceState } from '../../../src/writing/attempt-trace.state.js';
import { TurnTraceState } from '../../../src/writing/turn/turn-trace.state.js';
import { REPO_ROOT } from '../../fixtures/repo-root.js';

const exporter = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  }),
);

const NOW = '2026-12-22T10:00:00.000Z';
const STORY = '00000000-0000-4000-8000-000000000003';
const ATTEMPT = '00000000-0000-4000-8000-00000000000a';
const OPERATION = '00000000-0000-4000-8000-000000000002';
const STEP = '00000000-0000-4000-8000-000000000001';

const runningAttempt: RunningAttempt = {
  attemptId: ATTEMPT,
  storyId: STORY,
  stepId: STEP,
  kind: 'opening',
  mode: 'scripted',
  actorId: 'actor',
  operationId: OPERATION,
  executionRef: 'exec',
  startedAt: new Date(NOW),
  capMicrousd: 500,
};

const DECLARED = new Set(
  /keep_keys\(span\.attributes, \[(.*)\]\).*"offscreen\.story-play"$/mu
    .exec(
      readFileSync(
        join(REPO_ROOT, 'infra/platform/observability/dev/collector.yaml'),
        'utf8',
      ),
    )?.[1]
    ?.match(/[^", ]+/gu),
);

function onlySpan() {
  const [span, ...rest] = exporter.getFinishedSpans();
  assert.ok(span !== undefined, 'no span');
  assert.equal(rest.length, 0);
  assert.deepEqual(
    Object.keys(span.attributes).filter((key) => !DECLARED.has(key)),
    [],
    'the collector would drop this span',
  );
  return span;
}

const IDENTITY = {
  'offscreen.story.id': STORY,
  'offscreen.story.attempt.id': ATTEMPT,
};

const invocation = {
  ordinal: 3,
  effectKey: 'turn:e3',
  toolName: 'write_file',
  toolCallId: 'call-3',
  input: { path: 'secret-place.md' },
};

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

describe('the span of a tool call', () => {
  it('SP-223 SP-225 carries the tool, its ordinal and a bounded refusal code, never its input or detail', async () => {
    await new TurnTraceState(runningAttempt).traceTool(invocation, true, () =>
      Promise.resolve({
        kind: 'recoverable',
        code: 'input-too-large',
        detail: 'secret-place.md is too large',
      }),
    );
    const span = onlySpan();
    assert.equal(span.name, 'execute_tool write_file');
    assert.deepEqual(span.attributes, {
      ...IDENTITY,
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'write_file',
      'offscreen.tool.ordinal': 3,
      'offscreen.tool.outcome': 'recoverable',
      'error.type': 'input-too-large',
    });
    assert.deepEqual(span.status, { code: SpanStatusCode.ERROR });
  });

  it('SP-223 a success is no error, and a tool the agent does not have is named unknown', async () => {
    await new TurnTraceState(runningAttempt).traceTool(invocation, false, () =>
      Promise.resolve({ kind: 'ok', output: 'secret' }),
    );
    const { name, attributes, status } = onlySpan();
    assert.equal(name, 'execute_tool unknown');
    assert.equal(attributes['offscreen.tool.outcome'], 'ok');
    assert.equal(status.code, SpanStatusCode.UNSET);
  });

  it('SP-223 a tool that throws leaves an unknown outcome', async () => {
    await assert.rejects(
      new TurnTraceState(runningAttempt).traceTool(invocation, true, () =>
        Promise.reject(new Error('lost')),
      ),
      /lost/,
    );
    assert.equal(onlySpan().attributes['offscreen.tool.outcome'], 'unknown');
  });

  it('SP-226 a call refused without being invoked is a span with its code', () => {
    new TurnTraceState(runningAttempt).traceRefused(
      { ordinal: 4, code: 'submission-not-run' },
      'submit',
    );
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
  });
});
