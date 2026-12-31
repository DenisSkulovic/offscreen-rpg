// Opening operations with route allocations on the real database: what an opening holds, the deadline,
// and openings that race. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import { authorizeAttempt, financeTransaction } from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  ROUTE_A,
  ROUTE_B,
  ROUTE_IMAGE,
  alloc,
  count,
  entries,
  open,
  openBoundTo,
  opening,
  operation,
  operationIdOf,
  records,
  reserveRoute,
  rows,
  setScoped,
} from '../fixtures/provisional.js';
import { expire } from '../fixtures/seeded-rows.js';
import type { Route } from '../fixtures/provisional.js';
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

async function operationCount(): Promise<number> {
  return await count(t.admin, 'FROM usage_operation');
}

test('USG-9 USG-62 an opening holds its allocations in every one of their five scopes', async () => {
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

test('USG-116 USG-118 USG-120 allocations that share a scope add up with what it holds against its limit, and a refused opening writes nothing', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const scope = { source: 'llm' };
  await setScoped(t.owner, { accountId, scope, amountMicrousd: 700n });
  await openBoundTo(t.db, accountId, [alloc(ROUTE_A, 400n)]);
  const operationsBefore = await operationCount();
  // Each would fit the 300 left; together they are one over it.
  assert.deepEqual(
    await open(
      t.db,
      opening(accountId, [alloc(ROUTE_A, 200n), alloc(ROUTE_B, 101n)]),
    ),
    { kind: 'refused', code: 'account_limit_exceeded' },
  );
  assert.equal(await operationCount(), operationsBefore);
  assert.deepEqual(await meterOf(t.admin, accountId, scope), {
    settled: '0',
    held: '400',
  });
});

test('USG-12 USG-123 USG-124 operations opened in one transaction each see the earlier holds, and checkHeadroom answers with allocations and writes nothing', async () => {
  const checkHeadroom = operation(entries.composition, 'checkHeadroom');
  const openOperation = operation(entries.composition, 'openOperation');
  const { userId, accountId } = await fundedAccount(t, LIMITED);
  assert.equal(
    (
      await setScoped(t.owner, {
        accountId,
        scope: { source: 'llm' },
        amountMicrousd: 1000n,
      })
    ).kind,
    'set',
  );
  const operationsBefore = await operationCount();
  const answers = await run(t.db, async (tx, fin) => {
    const first = await openOperation(
      tx,
      fin,
      opening(accountId, [alloc(ROUTE_A, 600n)]),
    );
    const second = await openOperation(
      tx,
      fin,
      opening(accountId, [alloc(ROUTE_B, 600n)]),
    );
    const fits = await checkHeadroom(tx, {
      userId,
      mode: 'scripted',
      purpose: 'opening',
      allocations: [alloc(ROUTE_A, 400n)],
    });
    const exceeds = await checkHeadroom(tx, {
      userId,
      mode: 'scripted',
      purpose: 'opening',
      allocations: [alloc(ROUTE_A, 500n)],
    });
    const refused = await openOperation(
      tx,
      fin,
      opening(accountId, [alloc(ROUTE_A, 500n)]),
    );
    return { first, second, fits, exceeds, refused };
  });
  assert.equal(answers.first.kind, 'opened', show(answers));
  assert.deepEqual(answers.second, {
    kind: 'refused',
    code: 'account_limit_exceeded',
  });
  assert.deepEqual(answers.fits, { kind: 'ok' });
  assert.deepEqual(answers.exceeds, answers.refused);
  assert.equal(await operationCount(), operationsBefore + 1);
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

test('USG-43 USG-105 concurrent openings never exceed what any limit counts and create one window', async () => {
  const { userId, accountId } = await fundedAccount(t, LIMITED);
  const route: Route = {
    source: `source-${randomUUID().slice(0, 8)}`,
    provider: 'openrouter',
    item: 'model',
  };
  for (const spec of [
    { window: 'elapsed', durationMinutes: 300, amountMicrousd: 1000n },
    { scope: route, amountMicrousd: 700n },
    {
      accountId: null,
      scope: { source: route.source },
      window: 'month',
      amountMicrousd: 800n,
    },
  ]) {
    assert.equal(
      (await setScoped(t.owner, { accountId, ...spec })).kind,
      'set',
      show(spec),
    );
  }
  const results = await raceForLock(t, () =>
    Array.from({ length: 4 }, () =>
      financeTransaction(t.db, (tx, fin) =>
        operation(entries.composition, 'openOperation')(
          tx,
          fin,
          opening(accountId, [alloc(route, 300n)]),
        ),
      ),
    ),
  );
  const opened = results.flatMap((r) =>
    r.kind === 'committed' && r.value.kind === 'opened'
      ? [r.value.operationId]
      : [],
  );
  assert.equal(opened.length, 2, show(results));
  const usage = await operation(entries.administration, 'readAccountUsage')(
    t.db,
    { userId, mode: 'scripted' },
  );
  for (const limit of records(usage.limits)) {
    const remaining = limit.remainingMicrousd;
    assert.ok(
      typeof remaining === 'bigint' && remaining >= 0n,
      `over limit: ${show(limit)}`,
    );
  }
  assert.equal(
    await count(
      t.admin,
      `FROM usage_limit_window AS limit_window INNER JOIN usage_limit AS spending_limit ON spending_limit.id = limit_window.limit_id WHERE spending_limit.account_id = $1 AND spending_limit."window" = 'elapsed'`,
      [accountId],
    ),
    1,
  );
});
