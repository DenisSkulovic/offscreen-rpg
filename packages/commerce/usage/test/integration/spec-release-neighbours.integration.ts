// Releases next to each other on the meters (USG-300): the release before names no held money, so
// this one drops the column. What was opened on the schema of the release before is closed here on
// this one's. Needs DB_TEST_ADMIN_URL (a disposable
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

// This release names the parts of a total when it settles, so it settles after the change. What the
// release before adds to a total while the schema changes is in spec-meter-parts (USG-329).
test('USG-300 an operation opened and authorized before the schema changes is settled and closed after it', async () => {
  const own = await createTestDatabase({ upTo: SCHEMA_BEFORE });
  try {
    const { accountId } = await fundedAccount(own);
    const operationId = await openStep(accountId, own);
    const attemptId = await authorized(own.db, operationId, 100n);

    await own.migrate();
    const settled = await run(own.db, (tx, fin) =>
      settleAttempt(tx, fin, {
        attemptId,
        outcome: { costUsd: '0.00004', effectId: null, basis: 'estimated' },
      }),
    );

    assert.equal(settled.kind, 'settled');
    assert.deepEqual(await listHeldColumns(own), []);
    await close(operationId, own);
    const { limits } = await usageOf(own, accountId, 'scripted');
    assert.equal(
      limits.find((limit) => limit.accountId === accountId)?.settledMicrousd,
      40n,
    );
    await assertReconciled(own.admin);
  } finally {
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
