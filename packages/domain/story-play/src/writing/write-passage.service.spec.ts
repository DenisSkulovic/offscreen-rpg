// Specification: the two ends of writing a passage and the turn between them: the order of an attempt
// and how it ends (SP-50, SP-52, SP-64, SP-82, SP-172, SP-202), what a turn is prepared with (SP-197,
// SP-245) and the one span of the turn (SP-223, SP-253 to SP-255). Each step is a fake here; whole
// attempts are proved in step.integration.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, it } from 'vitest';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { z } from 'zod';
import { bindLocalTool } from '@offscreen/agents/composition';
import type {
  BegunAttempt,
  FailedAttempt,
  PublishOutcome,
} from '../attempts/attempt.types.js';
import { exporter } from '../../test/fixtures/run-spans.js';
import type {
  FinishedTurn,
  PreparedTurn,
  TurnSteps,
} from './turn/turn.types.js';
import { WritePassageService } from './write-passage.service.js';

context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());

beforeEach(() => {
  exporter.reset();
});

const attempt = {
  attemptId: 'attempt',
  storyId: 'story',
  stepId: 'step',
  kind: 'opening',
  mode: 'scripted',
  actorId: 'actor',
  operationId: 'operation',
  executionRef: 'run-1',
  startedAt: new Date(1000),
  capMicrousd: 1,
} as const;
const tally = { toolCalls: 2, refusedCalls: 1 };
const sealed: FinishedTurn = {
  kind: 'sealed',
  turnCode: 'ok',
  tally,
  refused: [],
};
const failedTurn = (
  reason: 'deadline' | 'model_failure',
  turnCode: 'deadline' | 'generation-failed',
): FinishedTurn => ({ kind: 'failed', reason, turnCode, tally, refused: [] });
const scope = {
  own: { collectionId: 'library', edition: 0 },
  references: [],
  skillVersionIds: [],
  nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
  mode: 'scripted' as const,
};
const submit = bindLocalTool(
  {
    name: 'submit',
    description: 'Submits.',
    kind: 'write',
    inputSchema: z.strictObject({}),
    outputSchema: z.strictObject({}),
  },
  () => Promise.reject(new Error('no tool is run by the binding')),
);
const proposed = {
  ordinal: 0,
  effectKey: 'attempt:e0',
  toolName: 'submit',
  toolCallId: 'call',
  input: {},
};
const asked = {
  stepId: 'attempt:s1',
  instructions: 'Write.',
  messages: [],
  exposure: ['submit'],
  finalOnly: false,
  terminal: { tool: 'submit' },
  remaining: { deadlineAt: 0, inputTokens: 0, outputTokens: 0 },
};

/** What each step answers; by default the Storyteller submits and the passage is published. */
interface Answers {
  readonly begun?: BegunAttempt;
  readonly sameConfiguration?: boolean;
  readonly turn?: FinishedTurn | Error;
  /** What the turn does with the steps it is given. */
  readonly conducting?: (steps: TurnSteps) => Promise<void>;
  readonly publication?: PublishOutcome;
  readonly failed?: FailedAttempt;
  readonly withdrawn?: boolean;
  /** The run is stopped from outside while the attempt's permission is read, with this reason. */
  readonly runAborted?: Error;
  /** The run is stopped from outside during the turn, with this reason. */
  readonly abortedInTurn?: Error;
  /** A model call finds the attempt withdrawn, and the run is then stopped from outside. */
  readonly withdrawnInStep?: boolean;
}

/** A span made by a step, as the model call and the tool call make theirs. */
const probe = (name: string) => {
  trace.getTracer('probe').startSpan(name).end();
};

function composed(answers: Answers) {
  const done: unknown[] = [];
  const signals: boolean[] = [];
  const prepared: PreparedTurn[] = [];
  const given: unknown[] = [];
  const execution = new AbortController();
  const answer = <T>(step: readonly unknown[], value: T) => {
    done.push(step);
    return Promise.resolve(value);
  };
  const service = new WritePassageService(
    {
      readOwned: ({ attemptId, executionRef }, mode) =>
        answer(['attempt', attemptId, executionRef, mode], attempt),
      begin: ({ attemptId, executionRef }, requireWriter) => {
        requireWriter('scripted');
        return answer(
          ['begin', attemptId, executionRef],
          answers.begun ?? { kind: 'running', attempt },
        );
      },
      stopIfWithdrawn: (_attempt, cancellation) => {
        if (answers.runAborted !== undefined) {
          execution.abort(answers.runAborted);
        }
        signals.push(cancellation.signal.aborted);
        if (answers.withdrawn === true) {
          cancellation.stop();
        }
        return answer(['permission'], undefined);
      },
      fail: (failing, reason, counted) =>
        answer(
          ['fail', failing.attemptId, reason, counted],
          answers.failed ?? { reason },
        ),
    },
    {
      matchesAdmitted: () =>
        answer(['configuration'], answers.sameConfiguration ?? true),
      readToolScope: () => answer(['scope'], scope),
      compose: () =>
        answer(['briefing'], {
          instructions: 'Write.',
          userInput: 'Begin.',
          limits: {
            cap: '1',
            steps: 2,
            toolCalls: 3,
            tokens: 100,
            deadlineMs: 500,
          },
        }),
    },
    {
      bind: () => answer(['tools'], [submit]),
      answerCall: (input, signal) => {
        given.push(['tool', input, signal.aborted]);
        probe('tool call');
        return Promise.resolve({
          outcome: { kind: 'ok' as const, output: {} },
          filesRead: input.filesRead,
          withdrawn: false,
        });
      },
    },
    {
      requireWriter: (mode) => {
        done.push(['writer', mode]);
      },
      generate: (input) => {
        given.push(['model', input]);
        probe('model call');
        return Promise.resolve({
          observation: { kind: 'cancelled', code: 'cancelled' },
          withdrawn: answers.withdrawnInStep === true,
        });
      },
    },
    {
      publish: (...publishing) =>
        answer(
          ['publish', ...publishing],
          answers.publication ?? { state: 'published', passage: 3 },
        ),
    },
    {
      conduct: async (turn, steps) => {
        done.push(['turn']);
        prepared.push(turn);
        if (answers.abortedInTurn !== undefined) {
          execution.abort(answers.abortedInTurn);
        }
        await answers.conducting?.(steps);
        if (answers.withdrawnInStep === true) {
          await steps.generate(asked);
          execution.abort(new Error('the Worker shuts down'));
        }
        if (answers.turn instanceof Error) {
          throw answers.turn;
        }
        return answers.turn ?? sealed;
      },
    },
  );
  return { service, execution, done, signals, prepared, given };
}

async function write(answers: Answers) {
  const { service, execution, done, signals, prepared, given } =
    composed(answers);
  const writing = () =>
    service.write({
      attemptId: 'attempt',
      executionRef: 'run-1',
      signal: execution.signal,
    });
  const thrown =
    answers.turn instanceof Error
      ? answers.turn
      : (answers.abortedInTurn ??
        (answers.withdrawn === true ? undefined : answers.runAborted));
  if (thrown !== undefined) {
    await assert.rejects(writing(), (error) => error === thrown);
    return { end: undefined, done, signals, prepared, given };
  }
  return { end: await writing(), done, signals, prepared, given };
}

const turnSpans = () =>
  exporter
    .getFinishedSpans()
    .filter((span) => span.name === 'invoke_agent storyteller');

const begin = [
  ['writer', 'scripted'],
  ['begin', 'attempt', 'run-1'],
];
const finishing = ['attempt', 'attempt', 'run-1', 'scripted'];
const preparing = [
  ['permission'],
  ['scope'],
  ['tools'],
  ['briefing'],
  ['turn'],
];

it('SP-50 an attempt is begun, its configuration checked, its tools bound before it is briefed, its turn taken and its passage published', async () => {
  const { end, done } = await write({});
  assert.deepEqual(end, { state: 'published', passage: 3 });
  assert.deepEqual(done, [
    ...begin,
    ['configuration'],
    ...preparing,
    finishing,
    ['publish', 'attempt', 'run-1', tally],
  ]);
});

it('SP-245 SP-197 the turn is prepared once, with its instructions, first message, tools and deadline', async () => {
  const { prepared, done } = await write({});
  const [turn] = prepared;
  assert.ok(turn);
  assert.equal(turn.definition.instructions, 'Write.');
  assert.deepEqual(
    turn.definition.tools.map((tool) => tool.name),
    ['submit'],
  );
  assert.deepEqual(turn.definition.limits, { maxSteps: 2, maxToolCalls: 3 });
  assert.equal(turn.turn.turnId, 'attempt');
  assert.equal(turn.turn.userInput, 'Begin.');
  assert.equal(turn.turn.limits.deadlineAt, 1500);
  assert.deepEqual(JSON.parse(JSON.stringify(turn)), turn);
  assert.equal(
    done.filter((step) => String(step) === 'briefing').length,
    1,
    'composed once',
  );
});

it('SP-50 SP-64 the steps of the turn are the attempt’s model step and its bound tools', async () => {
  const { given } = await write({
    conducting: async (steps) => {
      await steps.generate(asked);
      assert.deepEqual(await steps.invokeTool(proposed, []), {
        outcome: { kind: 'ok', output: {} },
        filesRead: [],
        withdrawn: false,
      });
      assert.equal(steps.isCancelled(), false);
    },
  });
  const execution = { attemptId: 'attempt', executionRef: 'run-1', scope };
  assert.deepEqual(given, [
    ['model', { ...execution, request: asked }],
    ['tool', { ...execution, call: proposed, filesRead: [] }, false],
  ]);
});

it('SP-253 SP-223 the turn is one span, and every step of it runs as its child', async () => {
  await write({
    conducting: async (steps) => {
      await steps.generate(asked);
      await steps.invokeTool(proposed, []);
    },
  });
  const planned = createHash('sha256')
    .update('attempt')
    .digest('hex')
    .slice(0, 16);
  const parents = exporter
    .getFinishedSpans()
    .filter((span) => span.name.endsWith(' call'))
    .map((span) => span.parentSpanContext?.spanId);
  assert.deepEqual(parents, [planned, planned]);
  const [span, ...rest] = turnSpans();
  assert.ok(span);
  assert.equal(rest.length, 0);
  assert.equal(span.attributes['offscreen.story.attempt.outcome'], 'published');
  assert.equal(span.attributes['offscreen.story.turn.code'], 'ok');
});

it('SP-255 the calls the turn refused are written when it ends', async () => {
  await write({
    turn: {
      ...sealed,
      refused: [
        { ordinal: 1, tool: 'submit', code: 'tool-limit', atMs: Date.now() },
      ],
    },
  });
  assert.equal(
    exporter.getFinishedSpans().filter((s) => s.name === 'execute_tool submit')
      .length,
    1,
  );
});

it('SP-254 an attempt left to recovery has no span of its turn written', async () => {
  await write({ turn: new Error('the database is gone') });
  assert.deepEqual(turnSpans(), []);
});

it('SP-52 SP-223 an attempt whose configuration changed fails without a turn', async () => {
  const { end, done } = await write({ sameConfiguration: false });
  assert.deepEqual(end, { state: 'failed' });
  assert.deepEqual(done, [
    ...begin,
    ['configuration'],
    ['fail', 'attempt', 'model_failure', undefined],
  ]);
  const [span] = turnSpans();
  assert.equal(span?.attributes['offscreen.story.attempt.outcome'], 'failed');
});

it('SP-50 SP-172 a turn that failed is recorded with its reason and publishes nothing', async () => {
  const { end, done } = await write({
    turn: failedTurn('deadline', 'deadline'),
  });
  assert.deepEqual(end, { state: 'failed' });
  assert.deepEqual(done.at(-1), ['fail', 'attempt', 'deadline', tally]);
  const [span] = turnSpans();
  assert.equal(span?.attributes['offscreen.story.attempt.reason'], 'deadline');
});

it('SP-82 a failed turn whose attempt is sealed after all is published', async () => {
  const { end, done } = await write({
    turn: failedTurn('model_failure', 'generation-failed'),
    failed: 'other',
  });
  assert.deepEqual(end, { state: 'published', passage: 3 });
  assert.deepEqual(done.at(-1), ['publish', 'attempt', 'run-1', tally]);
});

it('SP-82 SP-175 an attempt an earlier run sealed or published takes no turn and is published once more', async () => {
  for (const state of ['sealed', 'published']) {
    const { end, done } = await write({ begun: { kind: 'other', state } });
    assert.deepEqual(end, { state: 'published', passage: 3 });
    assert.deepEqual(done, [
      ...begin,
      ['publish', 'attempt', 'run-1', undefined],
    ]);
  }
});

it('SP-50 an attempt that is not this run’s, or whose publication did not happen, is left as it is', async () => {
  const other = await write({ begun: { kind: 'other', state: 'running' } });
  assert.deepEqual(other.end, { state: 'left', reason: 'running' });
  assert.deepEqual(other.done, begin);
  const fenced = await write({ publication: { state: 'fenced' } });
  assert.deepEqual(fenced.end, {
    state: 'left',
    reason: 'publication fenced',
  });
});

it('SP-64 SP-131 an attempt withdrawn before its turn reads and sends nothing, and fails as cancelled', async () => {
  const { end, done } = await write({ withdrawn: true });
  assert.deepEqual(end, { state: 'failed' });
  assert.deepEqual(done.slice(2), [
    ['configuration'],
    ['permission'],
    ['fail', 'attempt', 'cancelled', undefined],
  ]);
});

it('SP-64 a run stopped from outside before its turn records no failure and ends with the reason it was stopped with', async () => {
  const { done, signals } = await write({
    runAborted: new Error('the Worker shuts down'),
  });
  assert.deepEqual(
    signals,
    [true],
    'the turn’s cancellation follows the run’s',
  );
  assert.deepEqual(done.slice(2), [['configuration'], ['permission']]);
  assert.deepEqual(turnSpans(), []);
});

it('SP-64 a run stopped from outside during its turn neither records an end nor publishes', async () => {
  for (const turn of [
    sealed,
    failedTurn('model_failure', 'generation-failed'),
  ]) {
    const { done } = await write({
      turn,
      abortedInTurn: new Error('the Worker shuts down'),
    });
    assert.deepEqual(done.at(-1), ['turn']);
    assert.deepEqual(turnSpans(), []);
  }
});

it('SP-64 a withdrawn attempt is recorded as cancelled, also when its run is stopped from outside', async () => {
  const { end, done } = await write({
    withdrawn: true,
    runAborted: new Error('the Worker shuts down'),
  });
  assert.deepEqual(end, { state: 'failed' });
  assert.deepEqual(done.at(-1), ['fail', 'attempt', 'cancelled', undefined]);
});

it('SP-64 a turn whose step found the attempt withdrawn is ended, also when its run is then stopped from outside', async () => {
  const { end, done } = await write({
    withdrawnInStep: true,
    turn: failedTurn('model_failure', 'generation-failed'),
  });
  assert.deepEqual(end, { state: 'failed' });
  assert.deepEqual(done.at(-1), ['fail', 'attempt', 'model_failure', tally]);
});

/** The value as it arrives over JSON, which must be the value that was sent. */
function overJson<Value>(value: Value): Value {
  const arrived: unknown = JSON.parse(JSON.stringify(value));
  assert.deepEqual(arrived, value);
  return arrived;
}

it('SP-242 each end of an attempt takes and answers what goes through JSON and comes back equal', async () => {
  const { service } = composed({});
  const execution = { attemptId: 'attempt', executionRef: 'run-1' };
  const prepared = overJson(
    await service.prepare(overJson(execution), new AbortController().signal),
  );
  assert.equal(prepared.kind, 'turn');
  const { scope: given, span } = prepared;
  const input = { ...execution, mode: given.mode, span, finished: sealed };
  const end = overJson(await service.finish(overJson(input)));
  assert.deepEqual(end, { state: 'published', passage: 3 });
});

it('SP-257 SP-253 an end that is found recorded already writes no span of the turn or of its refused calls', async () => {
  const refused = [
    { ordinal: 1, tool: 'submit', code: 'tool-limit', atMs: Date.now() },
  ] as const;
  const cases: readonly Answers[] = [
    {
      turn: { ...sealed, refused },
      publication: { state: 'published', passage: 3, foundEnded: true },
    },
    {
      turn: { ...sealed, refused },
      publication: { state: 'refused', foundEnded: true },
    },
    {
      turn: { ...failedTurn('deadline', 'deadline'), refused },
      failed: { reason: 'deadline', foundEnded: true },
    },
    {
      sameConfiguration: false,
      failed: { reason: 'model_failure', foundEnded: true },
    },
  ];
  for (const given of cases) {
    exporter.reset();
    await write(given);
    assert.deepEqual(exporter.getFinishedSpans(), []);
  }
});

it.todo(
  'SP-250 every proposed call that never ran is recorded once, under an identity of its own',
);
