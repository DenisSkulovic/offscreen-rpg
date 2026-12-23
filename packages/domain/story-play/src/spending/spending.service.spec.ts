// Specification: what a command answers when its transaction ends otherwise than planned, and what
// Usage's answers about a payer, an operation and an attempt's spending mean (SP-30, SP-36, SP-39).
import { SpendingService } from './spending.service.js';
import assert from 'node:assert/strict';
import { it, mock } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  createModelExecutionServices,
  type ModelExecutionServices,
} from '@offscreen/model-execution';
import { Refused } from '../story/story-play.errors.js';
import {
  configOver,
  spendingOver as spendingOf,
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

type OpenCalls = Parameters<
  ModelExecutionServices['budget']['settleOpenCalls']
>[0];

const operationInput: Parameters<SpendingService['openOperation']>[1] = {
  taskKey: 'story-play:test',
  mode: 'scripted',
  accountId: ACCOUNT,
  allocations: [],
  maxAttempts: 1,
  deadline: '2026-06-01T12:05:00.000Z',
  actorId: USER,
  purpose: 'story-play',
  storyId: STORY,
};

const failing = (error: Error) =>
  spendingOver(configOver(scriptedDatabase().db).config).inTransaction(() =>
    Promise.reject(error),
  );

it('SP-39 a refusal thrown inside the transaction is answered as its code', async () => {
  assert.deepEqual(await failing(new Refused({ refused: 'not_found' })), {
    refused: 'not_found',
  });
});

it('SP-39 an error that is no refusal is not answered as one', async () => {
  await assert.rejects(failing(new Error('a defect')), /a defect/);
});

it('SP-39 a transaction Usage refused and a lost commit are told apart', async () => {
  const done = () => Promise.resolve('done');
  for (const reason of ['busy', 'transaction_failed'] as const) {
    const { config, usage } = configOver(scriptedDatabase().db);
    usage.answer('financeTransaction', { status: 'denied', reason });
    await assert.rejects(spendingOver(config).inTransaction(done), {
      name: 'StoryPlayUnavailable',
      message: new RegExp(reason),
    });
  }
  const lost = Object.assign(new Error('driver'), {
    code: '08006',
    severity: 'ERROR',
  });
  const { config } = configOver(
    scriptedDatabase([{ statement: /^commit/i, answer: lost }]).db,
  );
  await assert.rejects(spendingOver(config).inTransaction(done), {
    name: 'StoryPlayOutcomeUnknown',
  });
});

it('SP-36 a payer Usage refuses is refused as the steps and as the illustrations say it', async () => {
  for (const [reason, wording, expected] of [
    ['payer_missing', 'step', { refused: 'writing_unavailable' }],
    ['payer_missing', 'illustration', { refused: 'writing_unavailable' }],
    ['frozen', 'illustration', { refused: 'writing_paused' }],
    ['invalid_input', 'step', 'Usage refused the payer: invalid_input'],
    ['invalid_input', 'illustration', 'Usage refused: invalid_input'],
    ['frozen', 'step', 'Usage refused the payer: frozen'],
  ] as const) {
    const usage = storyUsage();
    usage.answer('lockPayer', { status: 'denied', reason });
    const spending = spendingOver(
      configOver(scriptedDatabase().db, { usage }).config,
    );
    const answered = spending.inTransaction((funding) =>
      spending.lockPayer(funding, { userId: USER }, wording),
    );
    if (typeof expected === 'string') {
      await assert.rejects(answered, { message: expected });
    } else {
      assert.deepEqual(await answered, expected);
    }
  }
});

it('SP-36 an operation Usage refuses for no participant reason is a defect, in either wording', async () => {
  for (const [wording, message] of [
    ['step', 'Usage refused the operation: not_authorized'],
    ['illustration', 'Usage refused: not_authorized'],
  ] as const) {
    const usage = storyUsage();
    usage.answer('openOperation', {
      status: 'denied',
      reason: 'not_authorized',
    });
    const spending = spendingOver(
      configOver(scriptedDatabase().db, { usage }).config,
    );
    await assert.rejects(
      spending.inTransaction((funding) =>
        spending.openOperation(funding, operationInput, wording),
      ),
      { message },
    );
  }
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
    status: 'denied',
    reason: 'not_authorized',
  });
  const unbound = spendingOver(
    configOver(scriptedDatabase().db, { usage }).config,
  );
  await assert.rejects(
    unbound.inCommittedTransaction(
      (funding) => unbound.bindExecution(funding, OPERATION, 'run-1'),
      (status) => status,
    ),
    /the operation was not bound: denied/,
  );
  usage.answer('financeTransaction', { status: 'denied', reason: 'busy' });
  await assert.rejects(
    unbound.inCommittedTransaction(
      () => Promise.resolve(),
      (status) => `not done: ${status}`,
    ),
    /not done: denied/,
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
  });
  mock.method(
    execution.budget,
    'settleOpenCalls',
    async ({ scope, ...input }: OpenCalls) => {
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
