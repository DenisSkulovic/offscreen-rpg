import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import { createAccount, setLimit } from '../../src/account-administration.js';
import {
  authorizeAttempt,
  bindExecution,
  financeTransaction,
  openOperation,
} from '../../src/composition/index.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
import {
  defaultAllocations,
  fundedAccount,
  reserved,
  run,
  show,
  tomorrow,
} from '../fixtures/usage.js';

// A database of its own: it has no platform limit until a test sets one.
let t: TestDatabase;
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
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

test('USG-43 concurrent live operations of one account never exceed its allowance, and every one that fits is admitted', async () => {
  const { accountId } = await fundedAccount(t, {
    mode: 'live',
    account: 300n,
  });
  const results = await Promise.all(
    Array.from({ length: 6 }, () => openLive(accountId)),
  );
  const answers = results.map((r) => {
    assert.ok(r.status === 'committed', show(r));
    return r.value.status === 'denied' ? r.value.reason : r.value.status;
  });
  assert.deepEqual(answers.sort(), [
    'account_limit_exceeded',
    'account_limit_exceeded',
    'account_limit_exceeded',
    'opened',
    'opened',
    'opened',
  ]);
  const opened = results.flatMap((r) =>
    r.status === 'committed' && r.value.status === 'opened'
      ? [r.value.operationId]
      : [],
  );
  // Each admitted operation may have its own call sent at the same time.
  for (const operationId of opened) {
    await run(t.db, (tx, fin) =>
      bindExecution(tx, fin, { operationId, execution: 'exec-1' }),
    );
    const attemptId = await reserved(t.db, operationId, 100n);
    assert.deepEqual(
      await run(t.db, (tx, fin) =>
        authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
      ),
      { status: 'authorized' },
    );
  }
});
