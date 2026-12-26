// Specification: the four Activities of an attempt each hand their step to its service under the
// attempt's Workflow execution (SP-50, SP-51, SP-242), with the cancellation that the heartbeats
// bring and as whose end a stopped step ends (SP-64), and give their sign of life often enough for the limit after which a step counts
// as lost (SP-260). A call runs under the span planned for its turn (SP-253).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { context as telemetry, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { CancelledFailure } from '@temporalio/common';
import { MockActivityEnvironment } from '@temporalio/testing';
import { createPlannedSpans } from '@offscreen/observability/planned-span';
import { exporter } from '../../test/fixtures/run-spans.js';
import { createAttemptActivities } from './attempt.activities.js';

telemetry.setGlobalContextManager(
  new AsyncLocalStorageContextManager().enable(),
);

beforeEach(() => {
  exporter.reset();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

type Activities = ReturnType<typeof createAttemptActivities>;
type Name = keyof Activities;

const scope = {
  own: { collectionId: 'library', edition: 0 },
  references: [],
  skillVersionIds: [],
  nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
  mode: 'scripted' as const,
};
const span = createPlannedSpans().plan('a1');
const request = {
  stepId: 'a1:s1',
  instructions: 'Write.',
  messages: [],
  exposure: [],
  finalOnly: false,
  terminal: { tool: 'submit' },
  remaining: { deadlineAt: 0, inputTokens: 0, outputTokens: 0 },
};
const call = {
  ordinal: 0,
  effectKey: 'a1:e0',
  toolName: 'submit',
  toolCallId: 'call',
  input: {},
};
const finished = {
  kind: 'sealed' as const,
  turnCode: 'ok' as const,
  tally: { toolCalls: 1, refusedCalls: 0 },
  refused: [],
};

/** The four Activities over services that only note what they were given. */
function registered(env: MockActivityEnvironment, during: () => void) {
  const given: unknown[] = [];
  const signals: AbortSignal[] = [];
  const answer = <T>(input: unknown, value: T, signal?: AbortSignal) => {
    given.push(input);
    if (signal !== undefined) {
      signals.push(signal);
    }
    trace.getTracer('probe').startSpan('call').end();
    during();
    return Promise.resolve(value);
  };
  const end = { state: 'failed' } as const;
  const activities = createAttemptActivities({
    writePassage: {
      prepare: (execution, signal) =>
        answer(execution, { kind: 'end', end }, signal),
      finish: (input) => answer(input, end),
    },
    modelStep: {
      generate: (input, signal) =>
        answer(
          input,
          {
            observation: { kind: 'cancelled', code: 'cancelled' },
            withdrawn: false,
          },
          signal,
        ),
    },
    toolCalls: {
      answerCall: (input, signal) =>
        answer(
          input,
          {
            outcome: { kind: 'ok', output: {} },
            filesRead: [],
            withdrawn: false,
          },
          signal,
        ),
    },
  });
  const executionRef = () => {
    const { workflowExecution } = env.context.info;
    return `${String(workflowExecution?.workflowId)}/${String(workflowExecution?.runId)}`;
  };
  return { activities, given, signals, executionRef };
}

/** Each Activity with its input, and what its service is given beside the execution. */
const STEPS: {
  readonly name: Name;
  readonly input: object;
  readonly passed: object;
  readonly underSpan: boolean;
}[] = [
  {
    name: 'attemptPrepare',
    input: { attemptId: 'a1' },
    passed: { attemptId: 'a1' },
    underSpan: false,
  },
  {
    name: 'attemptModelStep',
    input: { attemptId: 'a1', scope, span, request },
    passed: { attemptId: 'a1', scope, request },
    underSpan: true,
  },
  {
    name: 'attemptToolCall',
    input: { attemptId: 'a1', scope, span, call, filesRead: [] },
    passed: { attemptId: 'a1', scope, call, filesRead: [] },
    underSpan: true,
  },
  {
    name: 'attemptFinish',
    input: { attemptId: 'a1', mode: 'scripted', span, finished },
    passed: { attemptId: 'a1', mode: 'scripted', span, finished },
    underSpan: false,
  },
];

const run =
  (activities: Activities, name: Name, input: object) =>
  async (): Promise<unknown> => {
    const answer: unknown = await Reflect.apply(activities[name], activities, [
      input,
    ]);
    return answer;
  };

it('SP-242 an attempt has these four Activities', () => {
  const { activities } = registered(new MockActivityEnvironment(), () => 0);
  assert.deepEqual(Object.keys(activities).sort(), [
    'attemptFinish',
    'attemptModelStep',
    'attemptPrepare',
    'attemptToolCall',
  ]);
});

it.each(STEPS)(
  'SP-50 SP-51 SP-64 SP-260 $name runs under its execution, heartbeats and is told of a cancellation',
  async ({ name, input, passed, underSpan }) => {
    const env = new MockActivityEnvironment({ heartbeatTimeoutMs: 30_000 });
    let beats = 0;
    env.on('heartbeat', () => {
      beats += 1;
    });
    const made = registered(env, () => {
      vi.advanceTimersByTime(10_000);
      env.cancel();
    });

    await env.run(run(made.activities, name, input));

    assert.deepEqual(made.given, [
      { ...passed, executionRef: made.executionRef() },
    ]);
    assert.deepEqual(
      made.signals.map((signal) => signal.aborted),
      name === 'attemptFinish' ? [] : [true],
    );
    assert.equal(beats, 2);
    assert.equal(vi.getTimerCount(), 0, 'the heartbeat ends with the run');
    const [probe] = exporter.getFinishedSpans();
    assert.equal(
      probe?.parentSpanContext?.spanId,
      underSpan
        ? createHash('sha256').update('a1').digest('hex').slice(0, 16)
        : undefined,
    );
  },
);

it.each(STEPS)(
  'SP-301 SP-247 $name stopped from outside ends with the stop, whatever it threw',
  async ({ name, input }) => {
    const env = new MockActivityEnvironment({ heartbeatTimeoutMs: 30_000 });
    const made = registered(env, () => {
      env.cancel();
      throw new Error('wire not captured');
    });

    await assert.rejects(
      env.run(run(made.activities, name, input)),
      CancelledFailure,
    );
  },
);

it.each(STEPS)(
  'SP-301 $name that was not stopped ends with what it threw',
  async ({ name, input }) => {
    const env = new MockActivityEnvironment({ heartbeatTimeoutMs: 30_000 });
    const thrown = new Error('wire not captured');
    const made = registered(env, () => {
      throw thrown;
    });

    await assert.rejects(
      env.run(run(made.activities, name, input)),
      (error) => error === thrown,
    );
  },
);

// Temporal reports 0 for an Activity whose Workflow set no limit.
it('SP-260 without a limit an Activity gives no sign of life', async () => {
  const env = new MockActivityEnvironment({ heartbeatTimeoutMs: 0 });
  // Counted and not run: a beat every 0 ms would never let the clock move on.
  let timers: number | undefined;
  const made = registered(env, () => {
    timers = vi.getTimerCount();
  });

  await env.run(run(made.activities, 'attemptPrepare', { attemptId: 'a1' }));

  assert.equal(timers, 0);
});
