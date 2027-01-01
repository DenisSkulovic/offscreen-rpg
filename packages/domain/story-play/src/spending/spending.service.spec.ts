// Specification: what a command answers when its transaction ends otherwise than planned, and what
// Usage's answers about a payer, an operation and an attempt's spending mean (SP-30, SP-36, SP-39).
import { SpendingService } from './spending.service.js';
import assert from 'node:assert/strict';
import { it, vi } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createModelExecutionServices } from '@offscreen/model-execution';
import { Refused } from '../story/story-play.errors.js';
import {
  configOver,
  spendingOver as spendingOf,
  quietLogger,
} from '../../test/fixtures/illustration-config.js';
import {
  ACCOUNT,
  ATTEMPT,
  OPERATION,
  STORY,
  USER,
  storyUsage,
} from '../../test/fixtures/illustration-fixtures.js';

/** The service this spec is about, over a configuration. */
const spendingOver = (config: ReturnType<typeof configOver>['config']) =>
  spendingOf(config, SpendingService);

const operationInput: Parameters<SpendingService['openOperation']>[1] = {
  taskKey: 'story-play:test',
  mode: 'scripted',
  accountId: ACCOUNT,
  allocations: [],
  maxAttempts: 1,
  deadline: '2026-06-01T12:05:00.000Z',
  actorId: USER,
  purpose: 'story-play',
  subjectId: STORY,
};

const failing = (error: Error) =>
  spendingOver(configOver(scriptedDatabase().db).config).inTransaction(
    { userId: USER },
    () => Promise.reject(error),
  );

it('SP-39 a refusal thrown inside the transaction is answered as its code', async () => {
  assert.deepEqual(await failing(new Refused({ refused: 'not_found' })), {
    refused: 'not_found',
  });
});

it('SP-39 an error that is no refusal is not answered as one', async () => {
  await assert.rejects(failing(new Error('a defect')), /a defect/);
});

it('SP-271 a transaction Usage refused and a lost commit are told apart', async () => {
  const done = () => Promise.resolve('done');
  for (const reason of ['busy', 'transaction_failed'] as const) {
    const { config, usage } = configOver(scriptedDatabase().db);
    usage.answer('financeTransaction', { kind: 'refused', code: reason });
    await assert.rejects(
      spendingOver(config).inTransaction({ userId: USER }, done),
      {
        name: 'StoryPlayUnavailable',
        message: new RegExp(reason),
      },
    );
  }
  const lost = Object.assign(new Error('driver'), {
    code: '08006',
    severity: 'ERROR',
  });
  const { config } = configOver(
    scriptedDatabase([{ statement: /^commit/i, answer: lost }]).db,
  );
  await assert.rejects(
    spendingOver(config).inTransaction({ userId: USER }, done),
    {
      name: 'StoryPlayOutcomeUnknown',
    },
  );
});

it('SP-36 a payer Usage refuses is refused in the participant’s words, or is a defect', async () => {
  for (const [reason, expected] of [
    ['payer_missing', { refused: 'writing_unavailable' }],
    ['frozen', { refused: 'writing_paused' }],
    ['invalid_input', 'Usage refused the payer: invalid_input'],
  ] as const) {
    const usage = storyUsage();
    usage.answer('lockPayer', { kind: 'refused', code: reason });
    const spending = spendingOver(
      configOver(scriptedDatabase().db, { usage }).config,
    );
    const answered = spending.inTransaction({ userId: USER }, (funding) =>
      spending.lockPayer(funding, { userId: USER }),
    );
    if (typeof expected === 'string') {
      await assert.rejects(answered, { message: expected });
    } else {
      assert.deepEqual(await answered, expected);
    }
  }
});

it('SP-36 an operation Usage refuses for no participant reason is a defect', async () => {
  const usage = storyUsage();
  usage.answer('openOperation', {
    kind: 'refused',
    code: 'not_authorized',
  });
  const spending = spendingOver(
    configOver(scriptedDatabase().db, { usage }).config,
  );
  await assert.rejects(
    spending.inTransaction({ userId: USER }, (funding) =>
      spending.openOperation(funding, operationInput),
    ),
    { message: 'Usage refused the operation: not_authorized' },
  );
});

it('SP-30 an attempt’s operation that is missing, unbound or uncommitted is an error', async () => {
  const spending = spendingOver(
    configOver(scriptedDatabase().db, { usage: storyUsage() }).config,
  );
  await assert.rejects(
    spending.readOperation(ATTEMPT, OPERATION),
    /has no Usage operation/,
  );
  const usage = storyUsage({});
  usage.answer('bindExecution', {
    kind: 'refused',
    code: 'not_authorized',
  });
  const unbound = spendingOver(
    configOver(scriptedDatabase().db, { usage }).config,
  );
  await assert.rejects(
    unbound.inCommittedTransaction(
      { operationId: OPERATION },
      (funding) => unbound.bindExecution(funding, OPERATION, 'run-1'),
      (kind) => kind,
    ),
    /the operation was not bound: refused/,
  );
  usage.answer('financeTransaction', { kind: 'refused', code: 'busy' });
  await assert.rejects(
    unbound.inCommittedTransaction(
      { operationId: OPERATION },
      () => Promise.resolve(),
      (kind) => `not done: ${kind}`,
    ),
    /not done: refused/,
  );
});

it('SP-30 the calls of a lost attempt are settled under its operation, its execution and a lock of its story', async () => {
  const { db } = scriptedDatabase();
  const { config } = configOver(db);
  const locked: unknown[] = [];
  const asked: unknown[] = [];
  const execution = createModelExecutionServices({
    db,
    usage: config.usage,
    clock: () => new Date(0),
    logger: quietLogger,
  });
  vi.spyOn(execution.budget, 'settleOpenCalls').mockImplementation(
    async ({ scope, ...input }) => {
      assert.ok(scope);
      asked.push({ ...input, scope: scope.id });
      await db.transaction((tx) => scope.lock(tx));
    },
  );
  const spending = new SpendingService(db, config.usage, execution, {
    lockStory: (_tx, storyId) => {
      locked.push(storyId);
      return Promise.resolve(undefined);
    },
  });
  await spending.settleLostCalls({
    storyId: STORY,
    operationId: OPERATION,
    executionRef: 'run-1',
    attemptId: ATTEMPT,
  });
  assert.deepEqual(asked, [
    {
      operationId: OPERATION,
      execution: 'run-1',
      scope: STORY,
      traceAttributes: {
        'offscreen.story.id': STORY,
        'offscreen.story.attempt.id': ATTEMPT,
      },
    },
  ]);
  assert.deepEqual(locked, [STORY]);
});
