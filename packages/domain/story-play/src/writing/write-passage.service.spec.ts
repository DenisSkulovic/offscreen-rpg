// Specification: the two ends of writing a passage: the order in which an attempt is prepared and
// finished, and how it ends (SP-50, SP-52, SP-64, SP-82, SP-172, SP-202), what a turn is prepared
// with (SP-197, SP-245) and the one span of the turn (SP-223, SP-253 to SP-255). Each step is a fake
// here; whole attempts are proved in step.integration, and the turn between the ends in the durable
// cases.
import assert from 'node:assert/strict';
import { beforeEach, it } from 'vitest';
import { z } from 'zod';
import { bindLocalTool } from '@offscreen/agents/composition';
import type {
  BegunAttempt,
  FailedAttempt,
  PublishOutcome,
} from '../attempts/attempt.types.js';
import { exporter } from '../../test/fixtures/run-spans.js';
import type { FinishedTurn } from './turn/turn.types.js';
import { WritePassageService } from './write-passage.service.js';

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
  unrun: [],
};
const failedTurn = (
  reason: 'deadline' | 'model_failure',
  turnCode: 'deadline' | 'generation-failed',
): FinishedTurn => ({
  kind: 'failed',
  reason,
  turnCode,
  tally,
  refused: [],
  unrun: [],
});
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
/** What each step answers; by default the Storyteller submits and the passage is published. */
interface Answers {
  readonly begun?: BegunAttempt;
  readonly sameConfiguration?: boolean;
  readonly turn?: FinishedTurn;
  readonly publication?: PublishOutcome;
  readonly failed?: FailedAttempt;
  readonly withdrawn?: boolean;
  /** The calls that never ran cannot be saved, with this error. */
  readonly unrunLost?: Error;
  /** The run is stopped from outside while the attempt's permission is read, with this reason. */
  readonly runAborted?: Error;
}

function composed(answers: Answers) {
  const done: unknown[] = [];
  const signals: boolean[] = [];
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
      recordNotInvoked: (
        { attemptId }: { readonly attemptId: string },
        calls: readonly unknown[],
      ) => {
        if (calls.length > 0) {
          done.push(['unrun', attemptId, calls]);
        }
        return answers.unrunLost === undefined
          ? Promise.resolve()
          : Promise.reject(answers.unrunLost);
      },
    },
    {
      requireWriter: (mode) => {
        done.push(['writer', mode]);
      },
    },
    {
      publish: (...publishing) =>
        answer(
          ['publish', ...publishing],
          answers.publication ?? { state: 'published', passage: 3 },
        ),
    },
  );
  return { service, execution, done, signals };
}

/** Prepares the attempt and, where it has a turn, finishes it with what the turn answered. */
async function write(answers: Answers) {
  const { service, execution, done, signals } = composed(answers);
  const names = { attemptId: 'attempt', executionRef: 'run-1' };
  const prepared = await service.prepare(names, execution.signal);
  if (prepared.kind === 'end') {
    return { end: prepared.end, done, signals, turn: undefined };
  }
  const { turn, scope: given, span } = prepared;
  const finished = answers.turn ?? sealed;
  const end = await service.finish({
    ...names,
    mode: given.mode,
    span,
    finished,
  });
  return { end, done, signals, turn };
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
const preparing = [['permission'], ['scope'], ['tools'], ['briefing']];

it('SP-50 an attempt is begun, its configuration checked and its tools bound before it is briefed, and finished by publishing its passage', async () => {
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
  const { turn, done } = await write({});
  assert.ok(turn);
  assert.equal(turn.definition.instructions, 'Write.');
  assert.deepEqual(
    turn.definition.tools.map((tool) => tool.name),
    ['submit'],
  );
  assert.deepEqual(Object.keys(turn.definition).sort(), [
    'instructions',
    'terminal',
    'tools',
  ]);
  assert.equal(turn.turn.limits.maxSteps, 2);
  assert.equal(turn.turn.limits.maxToolAttempts, 3);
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

it('SP-253 SP-223 an attempt has one span of its turn, with how it ended', async () => {
  await write({});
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

it('SP-223 an attempt that fails before its turn still has its span, and calls no model', async () => {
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

it('SP-82 an attempt that is not this execution’s to prepare is left as it is', async () => {
  for (const state of ['running', 'sealed', 'published']) {
    const { end, done } = await write({ begun: { kind: 'other', state } });
    assert.deepEqual(end, { state: 'left', reason: state });
    assert.deepEqual(done, begin);
  }
});

it('SP-50 an attempt whose publication did not happen is left as it is', async () => {
  const { end } = await write({ publication: { state: 'fenced' } });
  assert.deepEqual(end, { state: 'left', reason: 'publication fenced' });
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

it('SP-247 a run stopped from outside before its turn records no failure and ends with the reason it was stopped with', async () => {
  const reason = new Error('the Worker shuts down');
  const { service, execution, done, signals } = composed({
    runAborted: reason,
  });
  await assert.rejects(
    service.prepare(
      { attemptId: 'attempt', executionRef: 'run-1' },
      execution.signal,
    ),
    (error) => error === reason,
  );
  assert.deepEqual(
    signals,
    [true],
    'the preparation’s cancellation follows the run’s',
  );
  assert.deepEqual(done.slice(2), [['configuration'], ['permission']]);
  assert.deepEqual(turnSpans(), []);
});

it('SP-301 a withdrawn attempt is recorded as cancelled, also when its run is stopped from outside', async () => {
  const { end, done } = await write({
    withdrawn: true,
    runAborted: new Error('the Worker shuts down'),
  });
  assert.deepEqual(end, { state: 'failed' });
  assert.deepEqual(done.at(-1), ['fail', 'attempt', 'cancelled', undefined]);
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

const unrun = [{ effectKey: 'attempt:s1:c0', tool: 'submit', input: {} }];

it('SP-250 the calls that never ran are recorded after the attempt has ended, however it ends', async () => {
  const cases: readonly [Answers, string][] = [
    [{ turn: { ...sealed, unrun } }, 'publish'],
    [{ turn: { ...failedTurn('deadline', 'deadline'), unrun } }, 'fail'],
  ];
  for (const [given, end] of cases) {
    const { done } = await write(given);
    assert.equal(String(done.at(-2)).split(',')[0], end);
    assert.deepEqual(done.at(-1), ['unrun', 'attempt', unrun]);
  }
});

it('SP-250 SP-257 a record that fails leaves the passage published, and the repeated finish records the calls and writes no span', async () => {
  const lost = new Error('the database is gone');
  const first = composed({ unrunLost: lost });
  const names = { attemptId: 'attempt', executionRef: 'run-1' };
  const prepared = await first.service.prepare(names, first.execution.signal);
  assert.equal(prepared.kind, 'turn');
  const { span } = prepared;
  const finished = { ...sealed, unrun };
  await assert.rejects(
    first.service.finish({ ...names, mode: 'scripted', span, finished }),
    (error) => error === lost,
  );
  assert.equal(String(first.done.at(-2)).split(',')[0], 'publish');
  assert.equal(turnSpans().length, 1);

  exporter.reset();
  const { end, done } = await write({
    turn: finished,
    publication: { state: 'published', passage: 3, foundEnded: true },
  });
  assert.deepEqual(end, { state: 'published', passage: 3 });
  assert.deepEqual(done.at(-1), ['unrun', 'attempt', unrun]);
  assert.deepEqual(turnSpans(), []);
});
