// Specification: beside attempt recovery, the recovery pass starts the pending illustrations again,
// whatever becomes of either (SP-221, SP-317), and does no other upkeep (SP-470).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { createStoryPlayWorkerServices } from '../../src/story-play-worker.module.js';
import { MockActivityEnvironment } from '@temporalio/testing';
import { scriptedDatabase } from '@offscreen/db/testing';
import { DEFAULT_RECOVERY_LIMITS } from '../../src/writing/recovery/recovery.rules.js';
import { createRecoveryActivities } from '../../src/worker/recovery.activities.js';
import { configOver } from '../fixtures/illustration-config.js';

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

it('SP-221 SP-470 a recovery pass starts each pending illustration again, up to the row limit, and reads no disposal queue', async () => {
  for (const limits of [undefined, { rows: 7 }]) {
    assert.deepEqual(await illustrationPass(limits, () => Promise.resolve()), {
      outcome: 'done',
      started: ['one job-one', 'two job-two'],
    });
  }
});

it('SP-317 an illustration that cannot be started fails the pass and holds back not the next one', async () => {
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
