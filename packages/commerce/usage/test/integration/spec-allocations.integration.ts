// Opening operations with route allocations on the real database: what an opening holds, the deadline,
// and openings that race. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import { authorizeAttempt, financeTransaction } from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  ROUTE_A,
  ROUTE_IMAGE,
  alloc,
  count,
  entries,
  open,
  openBoundTo,
  opening,
  operation,
  operationIdOf,
  reserveRoute,
  rows,
  setScoped,
} from '../fixtures/provisional.js';
import { expire } from '../fixtures/seeded-rows.js';
import { meterOf, raceForLock } from '../fixtures/stored-money.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount, run, show } from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const LIMITED = { account: 100_000n } as const;

test('USG-38 USG-62 an opening holds its allocations in every one of their five scopes', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const allocations = [alloc(ROUTE_A, 400n), alloc(ROUTE_IMAGE, 200n)];
  operationIdOf(await open(t.db, opening(accountId, allocations)));
  for (const [scope, held] of [
    [{}, '600'],
    [{ provider: 'openrouter' }, '600'],
    [{ source: 'llm' }, '400'],
    [{ source: 'llm', provider: 'openrouter' }, '400'],
    [ROUTE_A, '400'],
    [ROUTE_IMAGE, '200'],
  ] as const) {
    assert.deepEqual(
      await meterOf(t.admin, accountId, scope),
      { settled: '0', held },
      show(scope),
    );
  }
});

test('USG-20 USG-134 USG-142 after the deadline nothing is reserved, and what was reserved in time is not authorized', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 300n),
  ]);
  const { attemptId } = await reserveRoute(t.db, operationId, ROUTE_A, 1n);
  assert.ok(typeof attemptId === 'string');
  await expire(t.admin, operationId);
  const expired = { kind: 'refused', code: 'operation_expired' };
  assert.deepEqual(await reserveRoute(t.db, operationId, ROUTE_A, 1n), expired);
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
    ),
    expired,
  );
  assert.deepEqual(
    await rows(
      t.admin,
      `
        SELECT
          state
        FROM
          usage_attempt
        WHERE
          operation_id = $1
      `,
      [operationId],
    ),
    [{ state: 'reserved' }],
  );
});

test('USG-105 concurrent openings create one window', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const elapsed = {
    accountId,
    window: 'elapsed',
    durationMinutes: 300,
    amountMicrousd: 1000n,
  };
  assert.equal((await setScoped(t.owner, elapsed)).kind, 'set');
  const results = await raceForLock(t, () =>
    Array.from({ length: 3 }, () =>
      financeTransaction(t.db, (tx, fin) =>
        operation(entries.composition, 'openOperation')(
          tx,
          fin,
          opening(accountId, [alloc(ROUTE_A, 300n)]),
        ),
      ),
    ),
  );
  assert.ok(
    results.every((r) => r.kind === 'committed' && r.value.kind === 'opened'),
    show(results),
  );
  assert.equal(
    await count(
      t.admin,
      `FROM usage_limit_window AS limit_window INNER JOIN usage_limit AS spending_limit ON spending_limit.id = limit_window.limit_id WHERE spending_limit.account_id = $1 AND spending_limit."window" = 'elapsed'`,
      [accountId],
    ),
    1,
  );
});
