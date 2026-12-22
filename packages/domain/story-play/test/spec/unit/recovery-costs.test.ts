// Specification: the recovery pass corrects estimated costs from the suppliers its host gives it,
// whatever becomes of attempt recovery (SP-221). The pass itself is MEX-55's.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { MockActivityEnvironment } from '@temporalio/testing';
import { scriptedDatabase } from '@offscreen/db/testing';
import { fakeUsage } from '@offscreen/usage/testing';
import { composeStoryPlayConfig } from '../../../src/compose.js';
import type { StoryPlayConfig } from '../../../src/commands/shared.js';
import { createRecoveryActivities } from '../../../src/worker/recovery.js';
import { routes } from './illustration-config.js';

const OPERATION = '00000000-0000-4000-8000-0000000000a1';
const NOW = new Date('2026-06-01T01:00:00.000Z');

const suppliers: StoryPlayConfig['suppliers'] = [
  {
    supplier: 'scripted',
    readGeneration: () =>
      Promise.resolve(
        new Response(
          '{"data":{"id":"gen-1","model":"scripted/model","provider_name":"scripted","is_byok":false,"total_cost":0.0003}}',
        ),
      ),
  },
];

/** One pass over a due estimate of 0.0002 USD, with attempt recovery's read answered by `attempts`. */
async function pass(
  given: StoryPlayConfig['suppliers'],
  attempts: () => { rows: never[]; rowCount: number },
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
    routes,
    deployment: 'development',
    startAttempt: () => Promise.resolve(),
    notify: () => undefined,
    suppliers: given,
    clock: () => NOW,
  });
  const activities = createRecoveryActivities({
    config: { ...config, usage: usage.operations },
    lookupExecution: () => Promise.resolve('running'),
  });
  const outcome = await new MockActivityEnvironment()
    .run(() => activities.recoveryPass())
    .then(
      () => 'done',
      () => 'failed',
    );
  const cost = usage.operation(OPERATION)?.attempts[0]?.costMicrousd;
  return { outcome, cost, calls: usage.calls.length };
}

const none = () => ({ rows: [], rowCount: 0 });

it('SP-221 a recovery pass corrects an estimated cost, also when attempt recovery fails', async () => {
  const done = await pass(suppliers, none);
  assert.deepEqual([done.outcome, done.cost], ['done', 300n]);
  const failed = await pass(suppliers, () => {
    throw new Error('database down');
  });
  assert.deepEqual([failed.outcome, failed.cost], ['failed', 300n]);
});

it('SP-221 a host without a supplier reads and changes no cost', async () => {
  for (const given of [undefined, []]) {
    assert.deepEqual(await pass(given, none), {
      outcome: 'done',
      cost: 200n,
      calls: 0,
    });
  }
});
