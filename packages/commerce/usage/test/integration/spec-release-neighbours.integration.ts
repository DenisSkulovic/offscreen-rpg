// Releases next to each other on the meters (USG-300): the release before still moves held money,
// this one names it nowhere, and the release after drops the column. Needs DB_TEST_ADMIN_URL (a
// disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { DatabaseClockRepository } from '../../src/db/database-clock.repository.js';
import { AttemptRepository } from '../../src/spending/attempts/attempt.repository.js';
import { AllocationRepository } from '../../src/spending/operations/allocation.repository.js';
import { OperationRepository } from '../../src/spending/operations/operation.repository.js';
import { SettlementRepository } from '../../src/spending/settlement/settlement.repository.js';
import { SettlementService } from '../../src/spending/settlement/settlement.service.js';
import {
  listUsageAccounts,
  readAccountSpending,
} from '../fixtures/administration.js';
import { closeOperation, settleAttempt } from '../fixtures/funded.js';
import {
  ROUTE_A,
  alloc,
  openBoundTo,
  setScoped,
} from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import {
  MeterMovementBefore,
  moveHeldAsBefore,
  readMeterAsBefore,
} from '../fixtures/release-before.js';
import { authorized, fundedAccount, run, usageOf } from '../fixtures/usage.js';

/** Settlement with the meters moved as the release before moves them. */
const settlementBefore = new SettlementService(
  new SettlementRepository(),
  new AttemptRepository(),
  new OperationRepository(),
  new AllocationRepository(new MeterMovementBefore()),
  new DatabaseClockRepository(),
);

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

async function openStep(accountId: string, db = t.db): Promise<string> {
  return await openBoundTo(db, accountId, [alloc(ROUTE_A, 100n)]);
}

async function settle(operationId: string, db = t.db): Promise<void> {
  const attemptId = await authorized(db, operationId, 100n);
  const settled = await run(db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: { costUsd: '0.00004', effectId: null, basis: 'estimated' },
    }),
  );
  assert.equal(settled.kind, 'settled');
}

async function close(operationId: string): Promise<void> {
  const closed = await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
  assert.equal(closed.kind, 'closed');
}

test('USG-300 an operation that this release opened is settled, corrected down and closed by the release before, whose held total goes below zero', async () => {
  const { accountId } = await fundedAccount(t);
  // A window too, so that every total the release before writes is compared.
  await setScoped(t.owner, {
    accountId,
    window: 'elapsed',
    durationMinutes: 300,
    amountMicrousd: 1000n,
  });
  const operationId = await openStep(accountId);
  const attemptId = await authorized(t.db, operationId, 100n);

  const settled = await run(t.db, (tx, fin) =>
    settlementBefore.settleAttempt(tx, fin, {
      attemptId,
      outcome: { costUsd: '0.00004', effectId: null, basis: 'estimated' },
    }),
  );
  const corrected = await run(t.db, (tx, fin) =>
    settlementBefore.correctAttempt(tx, fin, {
      attemptId,
      costUsd: '0.00003',
    }),
  );
  assert.deepEqual([settled.kind, corrected.kind], ['settled', 'corrected']);
  // The records of a closing are the same in both releases; its meters then release the other 70.
  await close(operationId);
  await moveHeldAsBefore(t.db, {
    operationId,
    accountId,
    route: ROUTE_A,
    held: -70n,
  });

  assert.deepEqual(await readMeterAsBefore(t.admin, accountId), {
    settled: '30',
    held: '-100',
  });
  await assertReconciled(t.admin);
});

test('USG-300 an operation that the release before opened is settled and closed by this one, which leaves its held total', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openStep(accountId);
  // The operation of the release before is the same, and its meters hold the cap.
  await moveHeldAsBefore(t.db, {
    operationId,
    accountId,
    route: ROUTE_A,
    held: 100n,
  });
  // Only that release holds anything: this one's opening added nothing to it.
  assert.deepEqual(await readMeterAsBefore(t.admin, accountId), {
    settled: '0',
    held: '100',
  });
  await settle(operationId);
  await close(operationId);
  assert.deepEqual(await readMeterAsBefore(t.admin, accountId), {
    settled: '40',
    held: '100',
  });
});

test('USG-300 without the held column, as the release after leaves it, the first call of a new account is settled and read', async () => {
  const own = await createTestDatabase();
  try {
    // CASCADE, so that only a statement of the program that names the column can fail.
    await own.admin.query(
      'ALTER TABLE usage_meter DROP COLUMN held_microusd CASCADE',
    );
    const { accountId, userId } = await fundedAccount(own);
    await settle(await openStep(accountId, own.db), own.db);

    const { limits } = await usageOf(own, accountId, 'scripted');
    assert.equal(
      limits.find((limit) => limit.accountId === accountId)?.settledMicrousd,
      40n,
    );
    const page = await readAccountSpending(own.db, {
      userId,
      mode: 'scripted',
      after: null,
      limit: 100,
    });
    assert.ok(page.kind === 'page');
    assert.deepEqual(
      page.scopes.map(({ settledMicrousd }) => settledMicrousd),
      [40n, 40n, 40n, 40n, 40n],
    );
    const listed = await listUsageAccounts(own.db, { after: null, limit: 10 });
    assert.equal(listed.length, 1);
  } finally {
    await own.close();
  }
});
