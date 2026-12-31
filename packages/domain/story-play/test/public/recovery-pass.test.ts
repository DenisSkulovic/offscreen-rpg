// Specification: beside attempt recovery, the recovery pass corrects estimated costs from the
// suppliers its host gives it, starts the pending illustrations again and works the disposal queue,
// whatever becomes of the others (SP-221). The cost correction and the drain are MEX-55's and IMJ-59's.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { createStoryPlayWorkerServices } from '../../src/story-play-worker.module.js';
import { MockActivityEnvironment } from '@temporalio/testing';
import { scriptedDatabase, type ScriptedAnswer } from '@offscreen/db/testing';
import { fakeUsage } from '@offscreen/usage/testing';
import { openAccounts } from '../fixtures/open-accounts.js';
import { composeStoryPlayConfig } from '../../src/story-play-config.module.js';
import { DEFAULT_RECOVERY_LIMITS } from '../../src/writing/recovery/recovery.rules.js';
import type { StoryPlayConfig } from '../../src/story-play-config.types.js';
import { createRecoveryActivities } from '../../src/worker/recovery.activities.js';
import {
  configOver,
  quietLogger,
  routes,
} from '../fixtures/illustration-config.js';

const OPERATION = '00000000-0000-4000-8000-0000000000a1';
const NOW = new Date('2026-06-01T01:00:00.000Z');

const suppliers: StoryPlayConfig['suppliers'] = [
  {
    supplier: 'scripted',
    resolveCharge: () =>
      Promise.resolve({ kind: 'cost' as const, costUsd: '0.0003' }),
  },
];

/** One pass over a due estimate of 0.0002 USD, with attempt recovery's read answered by `attempts`. */
async function pass(
  given: StoryPlayConfig['suppliers'],
  attempts: ScriptedAnswer,
) {
  const usage = fakeUsage({
    now: () => NOW,
    operations: [
      {
        operationId: OPERATION,
        attempts: [
          {
            attemptId: '00000000-0000-4000-8000-000000000001',
            attemptKey: 'k1',
            state: 'settled',
            basis: 'estimated',
            provider: 'scripted',
            item: 'scripted/model',
            host: 'scripted',
            effectId: 'gen-1',
            amountMicrousd: 500n,
            costUsd: '0.0002',
            endedAt: '2026-06-01T00:00:00.000Z',
            reconcileAfter: '2026-06-01T00:00:00.000Z',
          },
        ],
      },
    ],
  });
  const { db } = scriptedDatabase([
    { statement: 'from "story_attempt" where', answer: attempts },
  ]);
  const config = composeStoryPlayConfig({
    db,
    closures: openAccounts,
    routes,
    deployment: 'development',
    cacheBuiltinStorytellers: true,
    logger: quietLogger,
    startAttempt: () => Promise.resolve(),
    notify: () => undefined,
    suppliers: given,
    clock: () => NOW,
  });
  const activities = createRecoveryActivities(
    createStoryPlayWorkerServices(
      {
        ...config,
        usage: usage.services,
        lookupExecution: () => Promise.resolve('running'),
      },
      {},
    ).recovery,
  );
  const outcome = await new MockActivityEnvironment()
    .run(() => activities.recoveryPass())
    .then(
      () => 'done',
      () => 'failed',
    );
  const cost = usage.operation(OPERATION)?.attempts[0]?.costMicrousd;
  return { outcome, cost, calls: usage.calls.length };
}

it('SP-316 a recovery pass corrects an estimated cost, also when attempt recovery fails', async () => {
  const done = await pass(suppliers, []);
  assert.deepEqual([done.outcome, done.cost], ['done', 300n]);
  const failed = await pass(suppliers, new Error('database down'));
  assert.deepEqual([failed.outcome, failed.cost], ['failed', 300n]);
});

it('SP-316 a host without a supplier reads and changes no cost', async () => {
  for (const given of [undefined, []]) {
    assert.deepEqual(await pass(given, []), {
      outcome: 'done',
      cost: 200n,
      calls: 0,
    });
  }
});

/** One pass over the jobs `one` and `two`, both pending; starting `one` ends as `first` says. */
async function illustrationPass(
  limits: { rows: number } | undefined,
  first: (worker: MockActivityEnvironment) => Promise<void>,
) {
  const rows = limits?.rows ?? DEFAULT_RECOVERY_LIMITS.rows;
  const started: string[] = [];
  const worker = new MockActivityEnvironment();
  const { db } = scriptedDatabase([
    { statement: 'from "story_attempt" where' },
    {
      statement: /from "model_image_job" where .* order by .*"created_at" asc/,
      values: ['pending', rows],
      answer: ['one', 'two'].map((name) => ({
        id: `job-${name}`,
        subject: name,
      })),
    },
    // Who asked for each, read for the start's share of the queue (SP-467).
    ...['one', 'two'].map((name) => ({
      statement: 'from "story_illustration" where "story_illustration"."id"',
      values: [name],
      optional: true,
    })),
    {
      statement: 'from "model_image_job_disposal" inner join "model_image_job"',
      values: [rows],
    },
  ]);
  const { config } = configOver(db, {
    start: ({ illustrationId, jobId }) => {
      started.push(`${illustrationId} ${jobId}`);
      return illustrationId === 'one' ? first(worker) : Promise.resolve();
    },
  });
  const activities = createRecoveryActivities(
    createStoryPlayWorkerServices(
      { ...config, lookupExecution: () => Promise.resolve('running') },
      {},
    ).recovery,
    limits,
  );
  const outcome = await worker
    .run(() => activities.recoveryPass())
    .then(
      () => 'done',
      () => 'failed',
    );
  return { outcome, started };
}

it('SP-221 SP-315 a recovery pass starts each pending illustration again and works the disposal queue, up to the row limit', async () => {
  for (const limits of [undefined, { rows: 7 }]) {
    assert.deepEqual(await illustrationPass(limits, () => Promise.resolve()), {
      outcome: 'done',
      started: ['one job-one', 'two job-two'],
    });
  }
});

it('SP-317 an illustration that cannot be started fails the pass and holds back neither the next one nor the disposals', async () => {
  const down = () => Promise.reject(new Error('Temporal down'));
  assert.deepEqual(await illustrationPass(undefined, down), {
    outcome: 'failed',
    started: ['one job-one', 'two job-two'],
  });
});

it('SP-221 a recovery pass that is cancelled starts no further illustration', async () => {
  const { started } = await illustrationPass(undefined, (worker) => {
    worker.cancel();
    return Promise.resolve();
  });
  assert.deepEqual(started, ['one job-one']);
});
