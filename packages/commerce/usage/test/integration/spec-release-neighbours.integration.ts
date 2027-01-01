// Releases next to each other on the meters (USG-300): the release before names no held money, so
// this one drops the column. The statements of both releases are the same ones, and they run here on
// the schema of the release before and on this one's. Needs DB_TEST_ADMIN_URL (a disposable
// PostgreSQL only).
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  listUsageAccounts,
  readAccountSpending,
} from '../fixtures/administration.js';
import { closeOperation, settleAttempt } from '../fixtures/funded.js';
import { ROUTE_A, alloc, openBoundTo } from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { authorized, fundedAccount, run, usageOf } from '../fixtures/usage.js';

/** The last migration of the release before. */
const SCHEMA_BEFORE = '0078_usage_held_no_longer_moves';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

async function listHeldColumns(db: TestDatabase): Promise<readonly string[]> {
  const { rows } = await db.admin.query<{ name: string }>(
    `
      SELECT
        table_name || '.' || column_name AS name
      FROM
        information_schema.columns
      WHERE
        table_name LIKE 'usage\\_%'
        AND column_name LIKE 'held%'
    `,
  );
  return rows.map(({ name }) => name);
}

async function openStep(accountId: string, db: TestDatabase): Promise<string> {
  return await openBoundTo(db.db, accountId, [alloc(ROUTE_A, 100n)]);
}

async function close(operationId: string, db: TestDatabase): Promise<void> {
  const closed = await run(db.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
  assert.equal(closed.kind, 'closed');
}

test('USG-299 no table of Usage keeps held money', async () => {
  assert.deepEqual(await listHeldColumns(t), []);
});

test('USG-300 the schema changes while a payment of the release before is under way: both go through, and its operation is closed on the new one', async () => {
  const own = await createTestDatabase({ upTo: SCHEMA_BEFORE });
  let commit: () => void = () => undefined;
  try {
    const { accountId } = await fundedAccount(own);
    const operationId = await openStep(accountId, own);
    const attemptId = await authorized(own.db, operationId, 100n);

    let paid: () => void = () => undefined;
    const paying = new Promise<void>((resolve) => {
      paid = resolve;
    });
    const committing = new Promise<void>((resolve) => {
      commit = resolve;
    });
    // It has locked the operation and changed the meters, and has not committed.
    const payment = run(own.db, async (tx, fin) => {
      const settled = await settleAttempt(tx, fin, {
        attemptId,
        outcome: { costUsd: '0.00004', effectId: null, basis: 'estimated' },
      });
      paid();
      await committing;
      return settled;
    });
    await paying;
    const migration = own.migrate();
    await own.waitUntilBlocked();
    commit();

    assert.equal((await payment).kind, 'settled');
    await migration;
    assert.deepEqual(await listHeldColumns(own), []);
    await close(operationId, own);
    const { limits } = await usageOf(own, accountId, 'scripted');
    assert.equal(
      limits.find((limit) => limit.accountId === accountId)?.settledMicrousd,
      40n,
    );
    await assertReconciled(own.admin);
  } finally {
    // A payment that still waits would keep the database from closing.
    commit();
    await own.close();
  }
});

test('USG-300 on the schema of this release, the first call of a new account is settled and read', async () => {
  const { accountId, userId } = await fundedAccount(t);
  const operationId = await openStep(accountId, t);
  const attemptId = await authorized(t.db, operationId, 100n);
  const settled = await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: { costUsd: '0.00004', effectId: null, basis: 'estimated' },
    }),
  );
  assert.equal(settled.kind, 'settled');

  const { limits } = await usageOf(t, accountId, 'scripted');
  assert.equal(
    limits.find((limit) => limit.accountId === accountId)?.settledMicrousd,
    40n,
  );
  const page = await readAccountSpending(t.db, {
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
  const listed = await listUsageAccounts(t.db, { after: null, limit: 10 });
  assert.equal(listed.length, 1);
  await assertReconciled(t.admin);
});
