import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import {
  authorizeAttempt,
  closeOperation,
  financeTransaction,
  openOperation,
  settleAttempt,
} from '../../src/composition/index.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
import {
  defaultAllocations,
  fundedAccount,
  openBound,
  reserved,
  run,
  tomorrow,
} from '../fixtures/usage.js';

// A database of its own: USG-50 restricts every live operation, whatever the account.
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
const authorize = (attemptId: string) =>
  financeTransaction(t.db, (tx, fin) =>
    authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
  );
const busy = {
  status: 'committed',
  value: { status: 'denied', reason: 'live_busy' },
};

test('USG-50 live spending runs one operation and one unsettled authorized call at a time; scripted does not', async () => {
  const live = await fundedAccount(t, { mode: 'live' });
  const other = await fundedAccount(t, { mode: 'live' });
  const operationId = await openBound(t.db, live.accountId, { mode: 'live' });
  assert.deepEqual(await openLive(other.accountId), busy);

  const first = await reserved(t.db, operationId, 10n);
  const second = await reserved(t.db, operationId, 10n);
  assert.equal(
    (
      await run(t.db, (tx, fin) =>
        authorizeAttempt(tx, fin, { attemptId: first, execution: 'exec-1' }),
      )
    ).status,
    'authorized',
  );
  assert.deepEqual(await authorize(second), busy);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, { attemptId: first, outcome: { kind: 'unknown' } }),
  );
  assert.deepEqual(await authorize(second), busy);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId: first,
      outcome: { kind: 'not_charged', effectId: `gen-${randomUUID()}` },
    }),
  );
  assert.deepEqual(await authorize(second), {
    status: 'committed',
    value: { status: 'authorized' },
  });
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId: second,
      outcome: {
        kind: 'charged',
        costUsd: '0.00001',
        effectId: `gen-${randomUUID()}`,
      },
    }),
  );
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
  assert.equal((await openLive(other.accountId)).status, 'committed');

  const scripted = await fundedAccount(t);
  const a = await openBound(t.db, scripted.accountId);
  const b = await openBound(t.db, scripted.accountId);
  for (const op of [a, b]) {
    const attemptId = await reserved(t.db, op, 10n);
    assert.deepEqual(await authorize(attemptId), {
      status: 'committed',
      value: { status: 'authorized' },
    });
  }
});
