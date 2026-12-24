import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import { createAccount, setLimit } from '../fixtures/administration.js';
import { financeTransaction, openOperation } from '../fixtures/funded.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { defaultAllocations, run, tomorrow } from '../fixtures/usage.js';

// A database of its own: it has no platform limit until a test sets one.
let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const openLive = (accountId: string) =>
  financeTransaction(t.db, (tx, fin) =>
    openOperation(tx, fin, {
      taskKey: `task/${randomUUID()}`,
      mode: 'live',
      accountId,
      allocations: defaultAllocations(100n),
      maxAttempts: 3,
      deadline: tomorrow(),
      actorId: 'actor',
      purpose: 'opening',
      storyId: null,
    }),
  );

test('USG-2 USG-10 a new account with an allowance and no platform limit can spend live', async () => {
  const userId = `user-${randomUUID()}`;
  const account = await run(t.db, (tx, fin) => createAccount(tx, fin, userId));
  assert.ok(account.status === 'account');
  const { accountId } = account;
  await run(t.owner, (tx, fin) =>
    setLimit(tx, fin, {
      changeId: randomUUID(),
      mode: 'live',
      accountId,
      window: 'lifetime',
      amountMicrousd: 100n,
      expectedVersion: null,
      operatorId: 'operator',
      reason: 'test',
    }),
  );
  const opened = await openLive(accountId);
  assert.ok(opened.status === 'committed');
  assert.equal(opened.value.status, 'opened');
});
