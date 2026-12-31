import assert from 'node:assert/strict';
import { scriptedDatabase } from '@offscreen/db/testing';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { fakeUsage } from '@offscreen/usage/testing';
import { test } from 'vitest';
import {
  createCostChore,
  createPictureChore,
} from './story-play-chores.module.js';

const OPERATION = '00000000-0000-4000-8000-0000000000a1';
const NOW = new Date('2026-06-01T01:00:00.000Z');
const signal = new AbortController().signal;

/** One estimate of 0.0002 USD that is due, at the supplier `scripted`. */
const due = () =>
  fakeUsage({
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

test('SP-471: a pass of costs corrects a due estimate from its supplier, and a second pass changes nothing', async () => {
  const usage = due();
  let reads = 0;
  const parts = {
    db: scriptedDatabase([]).db,
    logger: { warn: () => undefined, error: () => undefined },
    suppliers: [
      {
        supplier: 'scripted',
        resolveCharge: () => {
          reads += 1;
          return Promise.resolve({ kind: 'cost' as const, costUsd: '0.0003' });
        },
      },
    ],
  } as const;
  const pass = createCostChore(parts, usage.services);
  await pass(signal);
  await pass(signal);
  assert.equal(usage.operation(OPERATION)?.attempts[0]?.costMicrousd, 300n);
  assert.equal(reads, 1);
});

test('SP-471: a pass of pictures takes given-up pictures 100 at a time', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "model_image_job_disposal" inner join "model_image_job"',
      values: [100],
    },
  ]);
  const pass = createPictureChore({
    db,
    deployment: 'release',
    storage: new MemoryObjectStorage(),
  });
  await pass(signal);
});
