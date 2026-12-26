// Specification: the order in which a passage is written and how an attempt ends (SP-50, SP-52, SP-64,
// SP-82, SP-172, SP-202). Each step is a fake here; whole attempts are proved in step.integration.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type {
  BegunAttempt,
  FailedAttempt,
  PublishOutcome,
} from '../attempts/attempt.types.js';
import type { FinishedTurn } from './turn/storyteller-turn.service.js';
import { WritePassageService } from './write-passage.service.js';

const attempt = {
  attemptId: 'attempt',
  storyId: 'story',
  stepId: 'step',
  kind: 'opening',
  mode: 'scripted',
  actorId: 'actor',
  operationId: 'operation',
  executionRef: 'run-1',
  startedAt: new Date(0),
  capMicrousd: 1,
} as const;
const tally = { toolCalls: 2, refusedCalls: 1 };

/** What each step answers; by default the Storyteller submits and the passage is published. */
interface Answers {
  readonly begun?: BegunAttempt;
  readonly sameConfiguration?: boolean;
  readonly turn?: FinishedTurn;
  readonly publication?: PublishOutcome;
  readonly failed?: FailedAttempt;
  readonly withdrawn?: boolean;
  /** The run is cancelled while the attempt's permission is read. */
  readonly runAborted?: boolean;
}

async function write(answers: Answers) {
  const done: unknown[] = [];
  const signals: boolean[] = [];
  const execution = new AbortController();
  const answer = <T>(step: readonly unknown[], value: T) => {
    done.push(step);
    return Promise.resolve(value);
  };
  const service = new WritePassageService(
    {
      begin: ({ attemptId, executionRef }, requireWriter) => {
        requireWriter('scripted');
        return answer(
          ['begin', attemptId, executionRef],
          answers.begun ?? { kind: 'running', attempt },
        );
      },
      stopIfWithdrawn: (_attempt, cancellation) => {
        if (answers.runAborted === true) {
          execution.abort();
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
      readToolScope: () =>
        answer(['scope'], {
          own: { collectionId: 'library', edition: 0 },
          references: [],
          skillVersionIds: [],
          nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
        }),
      compose: () =>
        answer(['briefing'], {
          instructions: 'Write.',
          userInput: 'Begin.',
          limits: {
            cap: '1',
            steps: 1,
            toolCalls: 1,
            tokens: 1,
            deadlineMs: 1,
          },
        }),
    },
    {
      requireWriter: (mode) => {
        done.push(['writer', mode]);
      },
      bindTools: () =>
        answer(['tools'], {
          bindings: [],
          names: new Set<string>(),
          invoke: () => Promise.reject(new Error('no tool is called here')),
        }),
      takeTurn: () =>
        answer(
          ['turn'],
          answers.turn ?? { kind: 'sealed', turnCode: 'ok', tally },
        ),
    },
    {
      publish: (...asked) =>
        answer(
          ['publish', ...asked],
          answers.publication ?? { state: 'published', passage: 3 },
        ),
    },
  );
  const end = await service.write({
    attemptId: 'attempt',
    executionRef: 'run-1',
    signal: execution.signal,
  });
  return { end, done, signals };
}

const begin = [
  ['writer', 'scripted'],
  ['begin', 'attempt', 'run-1'],
];
const prepared = [['permission'], ['scope'], ['tools'], ['briefing'], ['turn']];

it('SP-50 an attempt is begun, its configuration checked, its tools bound before it is briefed, its turn taken and its passage published', async () => {
  const { end, done } = await write({});
  assert.deepEqual(end, { state: 'published', passage: 3 });
  assert.deepEqual(done, [
    ...begin,
    ['configuration'],
    ...prepared,
    ['publish', 'attempt', 'run-1', tally],
  ]);
});

it('SP-52 an attempt whose configuration changed fails without a turn', async () => {
  const { end, done } = await write({ sameConfiguration: false });
  assert.deepEqual(end, { state: 'failed' });
  assert.deepEqual(done, [
    ...begin,
    ['configuration'],
    ['fail', 'attempt', 'model_failure', undefined],
  ]);
});

it('SP-50 SP-172 a turn that failed is recorded with its reason and publishes nothing', async () => {
  const { end, done } = await write({
    turn: { kind: 'failed', reason: 'deadline', turnCode: 'deadline', tally },
  });
  assert.deepEqual(end, { state: 'failed' });
  assert.deepEqual(done.at(-1), ['fail', 'attempt', 'deadline', tally]);
});

it('SP-82 a failed turn whose attempt is sealed after all is published', async () => {
  const { end, done } = await write({
    turn: {
      kind: 'failed',
      reason: 'model_failure',
      turnCode: 'generation-failed',
      tally,
    },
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

it('SP-64 the turn’s cancellation follows the run’s', async () => {
  const { signals } = await write({ runAborted: true });
  assert.deepEqual(signals, [true]);
});

it.todo(
  'SP-245 the instructions and the first message are composed once, when the attempt begins',
);
it.todo(
  'SP-250 every proposed call that never ran is recorded once, under an identity of its own',
);
