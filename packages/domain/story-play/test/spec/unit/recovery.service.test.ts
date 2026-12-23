// Specification: one bounded recovery pass: what it does with each unfinished attempt, and the other
// left work it runs beside them (SP-110 to SP-116, SP-199, SP-221).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { AttemptRow } from '../../../src/attempts/attempt.repository.js';
import type { ExecutionAnswer } from '../../../src/story/story-host.types.js';
import {
  ATTEMPT_RUN_TIMEOUT_MS,
  DEFAULT_RECOVERY_LIMITS,
} from '../../../src/writing/recovery/recovery.rules.js';
import { RecoveryService } from '../../../src/writing/recovery/recovery.service.js';
import type { UpkeepTask } from '../../../src/writing/recovery/recovery.types.js';
import { configOver } from './illustration-config.js';
import { NOW } from './illustration-fixtures.js';

const MINUTE = 60_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const { policy } = configOver(scriptedDatabase([]).db).config;
const { deadlineMs } = policy.continuation.scripted;

const attempt = (over: Partial<AttemptRow> = {}): AttemptRow => ({
  id: A,
  storyId: 'story',
  stepId: 'step',
  number: 1,
  state: 'running',
  failureReason: null,
  actorId: 'actor',
  operationId: 'operation',
  capMicrousd: 500,
  executionRef: 'exec',
  cancelRequestedAt: null,
  startDeadline: ago(0),
  startedAt: ago(0),
  proposal: null,
  createdAt: ago(0),
  updatedAt: ago(0),
  recoveryExaminedAt: ago(0),
  ...over,
});

interface Given {
  readonly rows?: AttemptRow[];
  readonly answer?: (attemptId: string) => Promise<ExecutionAnswer>;
  readonly limits?: { rows?: number };
  readonly signal?: AbortSignal;
  /** False: the attempt is gone when it is described. */
  readonly described?: boolean;
  readonly upkeep?: UpkeepTask[];
  readonly listing?: Error;
}

async function pass(given: Given = {}) {
  const events: unknown[][] = [];
  const note = (...event: unknown[]) => {
    events.push(event);
    return Promise.resolve();
  };
  const service = new RecoveryService(
    {
      listUnfinished: (rows) => {
        events.push(['list', rows]);
        return given.listing
          ? Promise.reject(given.listing)
          : Promise.resolve(given.rows ?? [attempt()]);
      },
      markExamined: (id) => note('mark', id),
      describe: () =>
        Promise.resolve(
          given.described === false
            ? undefined
            : { storyId: 'story', kind: 'continuation', mode: 'scripted' },
        ),
      settleLostCalls: (row) => note('settle', row),
      fail: async (failing, reason) => {
        await note('fail', failing, reason);
        return 'other';
      },
    },
    { publish: (id, execution) => note('publish', id, execution) },
    {
      startAttempt: (id) => note('start', id),
      lookupExecution: async (execution) => {
        await note('examine', execution.attemptId, execution.executionRef);
        return (given.answer ?? (() => Promise.resolve('ended')))(
          execution.attemptId,
        );
      },
    },
    given.upkeep ?? [],
    policy,
    () => NOW,
  );
  const outcome = await service
    .recover(given.limits ?? {}, given.signal ?? new AbortController().signal)
    .then(
      () => 'done',
      (error: unknown) => error,
    );
  return { outcome, events };
}

const kinds = (events: unknown[][]) => events.map(([kind]) => kind);
const running = () => Promise.resolve('running' as const);

it('SP-116 each examination is recorded just before it, also when it throws', async () => {
  const { outcome, events } = await pass({
    rows: [attempt(), attempt({ id: B })],
    answer: (id) =>
      id === A ? Promise.reject(new Error('lookup failed')) : running(),
  });
  assert.ok(outcome instanceof AggregateError);
  assert.deepEqual(
    events.slice(1).map(([kind, id]) => [kind, id]),
    [
      ['mark', A],
      ['examine', A],
      ['mark', B],
      ['examine', B],
    ],
  );
});

it('SP-116 a pass that stops records nothing for the attempts it did not reach', async () => {
  const controller = new AbortController();
  const { events } = await pass({
    rows: [attempt(), attempt({ id: B })],
    answer: () => {
      controller.abort();
      return running();
    },
    signal: controller.signal,
  });
  assert.deepEqual(kinds(events), ['list', 'mark', 'examine']);
});

it('SP-110 an admitted attempt within its start deadline is started, without asking the engine', async () => {
  const { events } = await pass({
    rows: [
      attempt({
        state: 'admitted',
        executionRef: null,
        startDeadline: ago(-MINUTE),
      }),
    ],
  });
  assert.deepEqual(events.slice(2), [['start', A]]);
});

it('SP-113 one past its deadline is neither started nor failed without proof that nothing ran it', async () => {
  for (const answer of ['running', 'unknown'] as const) {
    const { events } = await pass({
      rows: [
        attempt({
          state: 'admitted',
          executionRef: null,
          updatedAt: ago(ATTEMPT_RUN_TIMEOUT_MS),
        }),
      ],
      answer: () => Promise.resolve(answer),
    });
    assert.deepEqual(events.slice(2), [['examine', A, null]], answer);
  }
});

it('SP-113 one past its deadline that no execution ran fails for its deadline, with no calls to settle', async () => {
  const { events } = await pass({
    rows: [attempt({ state: 'admitted', executionRef: null })],
  });
  assert.deepEqual(events.slice(3), [
    [
      'fail',
      { attemptId: A, operationId: 'operation', executionRef: null },
      'deadline',
    ],
  ]);
});

it('SP-111 an execution the engine does not know is not ended before its run timeout', async () => {
  for (const state of ['running', 'sealed'] as const) {
    const { events } = await pass({
      rows: [
        attempt({
          state,
          updatedAt: ago(ATTEMPT_RUN_TIMEOUT_MS - MINUTE),
        }),
      ],
      answer: () => Promise.resolve('unknown'),
    });
    assert.deepEqual(kinds(events), ['list', 'mark', 'examine'], state);
  }
});

it('SP-110 a sealed attempt no execution ran is left alone, and the engine is not asked', async () => {
  const { events } = await pass({
    rows: [attempt({ state: 'sealed', executionRef: null })],
  });
  assert.deepEqual(kinds(events), ['list', 'mark']);
});

const settled = [
  'settle',
  {
    id: A,
    storyId: 'story',
    operationId: 'operation',
    executionRef: 'exec',
  },
];

it('SP-110 SP-115 an ended sealed attempt has its calls settled and is then published', async () => {
  const { events } = await pass({ rows: [attempt({ state: 'sealed' })] });
  assert.deepEqual(events.slice(3), [settled, ['publish', A, 'exec']]);
});

it('SP-112 SP-115 an ended attempt without a seal is settled, then fails for its model or, past its work deadline, its deadline', async () => {
  for (const [startedAt, reason] of [
    [ago(deadlineMs - 1), 'model_failure'],
    [ago(deadlineMs), 'deadline'],
  ] as const) {
    const { events } = await pass({ rows: [attempt({ startedAt })] });
    assert.deepEqual(events.slice(3), [
      settled,
      [
        'fail',
        { attemptId: A, operationId: 'operation', executionRef: 'exec' },
        reason,
      ],
    ]);
  }
});

it('SP-110 an attempt that is gone once its execution ended is neither settled nor ended', async () => {
  const { outcome, events } = await pass({ described: false });
  assert.equal(outcome, 'done');
  assert.deepEqual(kinds(events), ['list', 'mark', 'examine']);
});

it('SP-114 SP-199 a pass takes attempts up to its row limit, 100 by default', async () => {
  assert.equal(DEFAULT_RECOVERY_LIMITS.rows, 100);
  for (const [limits, rows] of [
    [{}, 100],
    [{ rows: 3 }, 3],
  ] as const) {
    const { events } = await pass({ limits, rows: [] });
    assert.deepEqual(events, [['list', rows]]);
  }
});

it('SP-221 each other task takes the row limit and the signal, whatever becomes of the attempts and of the others', async () => {
  const controller = new AbortController();
  const taken: unknown[] = [];
  const task: UpkeepTask = (limits, signal) => {
    taken.push([limits, signal === controller.signal]);
    return Promise.resolve();
  };
  const broken: UpkeepTask = () => Promise.reject(new Error('store down'));
  const { outcome } = await pass({
    listing: new Error('database down'),
    upkeep: [broken, task, task],
    limits: { rows: 7 },
    signal: controller.signal,
  });
  assert.ok(outcome instanceof AggregateError);
  assert.equal(outcome.message, 'a recovery pass failed in part');
  assert.equal(outcome.errors.length, 2);
  assert.deepEqual(taken, [
    [{ rows: 7 }, true],
    [{ rows: 7 }, true],
  ]);
});
