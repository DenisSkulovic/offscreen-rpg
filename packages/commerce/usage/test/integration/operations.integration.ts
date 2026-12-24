import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import {
  financeTransaction,
  openOperation,
  type OpenInput,
} from '../fixtures/funded.js';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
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

const opening = (
  accountId: string,
  overrides: Partial<OpenInput> = {},
): OpenInput => ({
  taskKey: `task/${randomUUID()}`,
  mode: 'scripted',
  accountId,
  allocations: defaultAllocations(1_000n),
  maxAttempts: 2,
  deadline: tomorrow(),
  actorId: 'actor',
  purpose: 'opening',
  storyId: 'story-1',
  ...overrides,
});

const held = async (accountId: string) =>
  (
    await t.admin.query<{ held: string }>(
      'select held_microusd::text as held from usage_meter where account_id = $1 and source is null and provider is null and item is null',
      [accountId],
    )
  ).rows[0]?.held;

test('USG-43 concurrent openings never exceed a limit', async () => {
  const { accountId } = await fundedAccount(t, { account: 1_000n });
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
    (r) => r.status === 'committed' && r.value.status === 'opened',
  );
  assert.equal(opened.length, 3, show(results));
  assert.equal(await held(accountId), '900');
});

test('USG-44 USG-48 a caller waiting longer than the lock wait is refused with busy', async () => {
  const blocker = await t.openClient('admin');
  try {
    await blocker.query('begin');
    await blocker.query('select pg_advisory_xact_lock(714092631)');
    const started = Date.now();
    const result = await financeTransaction(t.db, () => Promise.resolve('ran'));
    assert.deepEqual(result, { status: 'denied', reason: 'busy' });
    assert.ok(Date.now() - started >= 900);
  } finally {
    await blocker.query('rollback');
  }
  assert.deepEqual(
    await financeTransaction(t.db, () => Promise.resolve('ran')),
    {
      status: 'committed',
      value: 'ran',
    },
  );
});
