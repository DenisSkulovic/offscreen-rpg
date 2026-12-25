import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import { financeTransaction, openOperation } from '../fixtures/funded.js';
import type { OpenInput } from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { assertReconciled } from '../fixtures/reconcile.js';
import {
  defaultAllocations,
  fundedAccount,
  show,
  tomorrow,
} from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

function opening(
  accountId: string,
  overrides: Partial<OpenInput> = {},
): OpenInput {
  return {
    taskKey: `task/${randomUUID()}`,
    mode: 'scripted',
    accountId,
    allocations: defaultAllocations(1000n),
    maxAttempts: 2,
    deadline: tomorrow(),
    actorId: 'actor',
    purpose: 'opening',
    storyId: 'story-1',
    ...overrides,
  };
}

async function held(accountId: string): Promise<string | undefined> {
  return (
    await t.admin.query<{ held: string }>(
      `
        SELECT
          held_microusd::text AS held
        FROM
          usage_meter
        WHERE
          account_id = $1
          AND source IS NULL
          AND provider IS NULL
          AND item IS NULL
      `,
      [accountId],
    )
  ).rows[0]?.held;
}

test('USG-43 concurrent openings never exceed a limit', async () => {
  const { accountId } = await fundedAccount(t, { account: 1000n });
  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
      financeTransaction(t.db, (tx, fin) =>
        openOperation(
          tx,
          fin,
          opening(accountId, { allocations: defaultAllocations(300n) }),
        ),
      ),
    ),
  );
  const opened = results.filter(
    (r) => r.kind === 'committed' && r.value.kind === 'opened',
  );
  assert.equal(opened.length, 3, show(results));
  assert.equal(await held(accountId), '900');
});

test('USG-44 USG-48 a caller waiting longer than the lock wait is refused with busy', async () => {
  const blocker = await t.openClient('admin');
  try {
    await blocker.query('begin');
    await blocker.query(`
      SELECT
        pg_advisory_xact_lock(714092631)
    `);
    const started = Date.now();
    const result = await financeTransaction(t.db, () => Promise.resolve('ran'));
    assert.deepEqual(result, { kind: 'refused', code: 'busy' });
    assert.ok(Date.now() - started >= 900);
  } finally {
    await blocker.query('rollback');
  }
  assert.deepEqual(
    await financeTransaction(t.db, () => Promise.resolve('ran')),
    {
      kind: 'committed',
      value: 'ran',
    },
  );
});
