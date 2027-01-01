// Settling and closing on the real database: which allocation, meter, day and window the money moves
// in, and a charge identity booked once. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import {
  closeOperation,
  financeTransaction,
  settleAttempt,
} from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  ROUTE_A,
  ROUTE_B,
  alloc,
  authorizeRoute,
  entries,
  openBoundTo,
  opening,
  operation,
  reserveRoute,
  rows,
  setScoped,
  settleCost,
  usd,
} from '../fixtures/provisional.js';
import {
  allocationOf,
  meterOf,
  raceForLock,
} from '../fixtures/stored-money.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { DAY, fundedAccount, run, show } from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const LIMITED = { account: 100_000n } as const;

test('USG-154 USG-199 USG-200 settling and closing move the money of the call’s own route and of no route that differs in one part', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const others = [
    { ...ROUTE_A, source: 'image' },
    { ...ROUTE_A, provider: 'fal' },
    { ...ROUTE_A, item: 'another' },
  ];
  // Each has an elapsed window that ROUTE_A's money must not enter; assertReconciled recounts them.
  for (const scope of [
    { source: 'image' },
    { provider: 'fal' },
    { ...ROUTE_A, item: 'another' },
  ]) {
    const set = await setScoped(t.owner, {
      accountId,
      scope,
      window: 'elapsed',
      durationMinutes: 60,
      amountMicrousd: 50_000n,
    });
    assert.equal(set.kind, 'set');
  }
  const operationId = await openBoundTo(
    t.db,
    accountId,
    [ROUTE_A, ...others].map((route) => alloc(route, 1000n)),
    { maxAttempts: 10 },
  );
  for (const route of others) {
    await authorizeRoute(t.db, operationId, route, 10n);
  }
  const settling = await authorizeRoute(t.db, operationId, ROUTE_A, 100n);
  await settleCost(t.db, settling, usd(30n));
  await authorizeRoute(t.db, operationId, ROUTE_A, 200n);
  await reserveRoute(t.db, operationId, ROUTE_A, 300n);
  const expectMoney = async (settled: string, reserved: string) => {
    const own = await allocationOf(t.admin, operationId, ROUTE_A);
    assert.deepEqual(own, { cap: '1000', settled, reserved });
    for (const route of others) {
      assert.deepEqual(
        await allocationOf(t.admin, operationId, route),
        { cap: '1000', settled: '0', reserved: '10' },
        show(route),
      );
    }
  };
  await expectMoney('30', '500');
  const closed = await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
  assert.equal(closed.kind, 'closed');
  await expectMoney('30', '200');
});

test('USG-26 one identity at two providers is two effects, and each attempt keeps it', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const routes = [ROUTE_A, { ...ROUTE_A, provider: 'fal' }];
  const operationId = await openBoundTo(
    t.db,
    accountId,
    routes.map((route) => alloc(route, 1000n)),
  );
  const id = randomUUID();
  for (const route of routes) {
    const attemptId = await authorizeRoute(t.db, operationId, route, 100n);
    await settleCost(t.db, attemptId, usd(30n), id);
  }
  const recorded = await rows<{ effect_id: string | null }>(
    t.admin,
    `
      SELECT
        effect_id
      FROM
        usage_attempt
      WHERE
        operation_id = $1
    `,
    [operationId],
  );
  assert.deepEqual(
    recorded.map((row) => row.effect_id),
    [id, id],
  );
});

/** An account with an elapsed limit, whose window counts beside the day, and what each counts. */
async function countedAccount() {
  const { accountId } = await fundedAccount(t, LIMITED);
  const amountMicrousd = 50_000n;
  await setScoped(t.owner, {
    accountId,
    window: 'elapsed',
    durationMinutes: 300,
    amountMicrousd,
  });
  const countedNow = async () => ({
    ...(await meterOf(t.admin, accountId, {})),
    day: await rows(
      t.admin,
      `
        SELECT
          meter_day.settled_microusd::text AS settled
        FROM
          usage_meter_day AS meter_day
          INNER JOIN usage_meter AS meter ON meter.id = meter_day.meter_id
        WHERE
          meter.account_id = $1
          AND meter.source IS NULL
          AND meter.provider IS NULL
          AND meter_day.day = (now() AT TIME ZONE 'Europe/Vilnius')::date
      `,
      [accountId],
    ),
    window: await rows(
      t.admin,
      `
        SELECT
          limit_window.settled_microusd::text AS settled
        FROM
          usage_limit_window AS limit_window
          INNER JOIN usage_limit AS spending_limit ON spending_limit.id = limit_window.limit_id
        WHERE
          spending_limit.account_id = $1
      `,
      [accountId],
    ),
  });
  return { accountId, countedNow };
}

test('USG-38 USG-241 a settled cost enters the settled money of its scopes, the day and the window', async () => {
  const { accountId, countedNow } = await countedAccount();
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 400n),
    alloc(ROUTE_B, 200n),
  ]);
  const attemptId = await authorizeRoute(t.db, operationId, ROUTE_A, 150n);
  await settleCost(t.db, attemptId, usd(100n));
  for (const scope of [
    { source: 'llm' },
    { provider: 'openrouter' },
    { source: 'llm', provider: 'openrouter' },
    ROUTE_A,
  ]) {
    assert.deepEqual(
      await meterOf(t.admin, accountId, scope),
      { settled: '100' },
      show(scope),
    );
  }
  // Nothing settled on the other route, so no total of it exists.
  assert.equal(await meterOf(t.admin, accountId, ROUTE_B), undefined);
  assert.deepEqual(await countedNow(), {
    settled: '100',
    day: [{ settled: '100' }],
    window: [{ settled: '100' }],
  });
});

test('USG-7 USG-38 a failed operation gives back what it held, and its cost stays counted for the account and the platform', async () => {
  const { accountId, countedNow } = await countedAccount();
  const platformSettled = async () =>
    BigInt((await meterOf(t.admin, null, {}))?.settled ?? 0);
  const before = await platformSettled();
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 100n),
  ]);
  const attemptId = await authorizeRoute(t.db, operationId, ROUTE_A, 50n);
  await settleCost(t.db, attemptId, usd(50n));
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'failed',
    }),
  );
  assert.deepEqual(await countedNow(), {
    settled: '50',
    day: [{ settled: '50' }],
    window: [{ settled: '50' }],
  });
  assert.equal((await platformSettled()) - before, 50n);
});

test('USG-161 USG-254 two settlements at once never book one charge identity to two attempts', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 300n),
  ]);
  const effectId = randomUUID();
  const attempts = [
    await authorizeRoute(t.db, operationId, ROUTE_A, 100n),
    await authorizeRoute(t.db, operationId, ROUTE_A, 100n),
  ];
  const settled = await raceForLock(t, () =>
    attempts.map((attemptId) =>
      financeTransaction(t.db, (tx, fin) =>
        settleAttempt(tx, fin, {
          attemptId,
          outcome: { costUsd: usd(100n), effectId },
        }),
      ),
    ),
  );
  assert.deepEqual(
    settled
      .map((r) =>
        r.kind === 'committed' && r.value.kind === 'settled'
          ? r.value.warnings.join()
          : show(r),
      )
      .sort(),
    ['', 'effect_claimed'],
  );
  assert.equal(
    (await allocationOf(t.admin, operationId, ROUTE_A)).settled,
    '200',
  );
  const { rows: recorded } = await t.admin.query(
    `
      SELECT
        1
      FROM
        usage_attempt
      WHERE
        effect_id = $1
    `,
    [effectId],
  );
  assert.equal(recorded.length, 1);
});

test('USG-242 an opening and a settlement that are rolled back move no meter', async () => {
  const { accountId, countedNow } = await countedAccount();
  const allocations = [alloc(ROUTE_A, 400n)];
  const operationId = await openBoundTo(t.db, accountId, allocations);
  const attemptId = await authorizeRoute(t.db, operationId, ROUTE_A, 150n);
  const before = await countedNow();
  const lost = new Error('the change is lost');

  const change = financeTransaction(t.db, async (tx, fin) => {
    const openOperation = operation(entries.composition, 'openOperation');
    const opened = await openOperation(
      tx,
      fin,
      opening(accountId, allocations),
    );
    const settled = await settleAttempt(tx, fin, {
      attemptId,
      outcome: { costUsd: usd(100n), effectId: randomUUID() },
    });
    assert.deepEqual([settled.kind, opened.kind], ['settled', 'opened']);
    throw lost;
  });

  await assert.rejects(change, lost);
  assert.deepEqual(before, {
    day: [],
    window: [{ settled: '0' }],
  });
  assert.deepEqual(await countedNow(), before);
});

test('USG-242 USG-321 totals that were written are undone when a later one is refused, and the settlement with them', async () => {
  const { accountId, countedNow } = await countedAccount();
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 400n),
  ]);
  const attemptId = await authorizeRoute(t.db, operationId, ROUTE_A, 150n);
  const before = await countedNow();
  // The windows are written last, after the meters and the days.
  await t.admin.query(`
    ALTER TABLE usage_limit_window
    ADD CONSTRAINT refused_window CHECK (settled_microusd = 0) NOT VALID
  `);
  try {
    const result = await financeTransaction(t.db, (tx, fin) =>
      settleAttempt(tx, fin, {
        attemptId,
        outcome: { costUsd: usd(100n), effectId: randomUUID() },
      }),
    );
    assert.deepEqual(result, {
      kind: 'refused',
      code: 'transaction_failed',
      failure: { kind: 'refused', sqlstate: '23514' },
    });
  } finally {
    await t.admin.query(`
      ALTER TABLE usage_limit_window
      DROP CONSTRAINT refused_window
    `);
  }
  assert.deepEqual(await countedNow(), before);
  assert.deepEqual(await allocationOf(t.admin, operationId, ROUTE_A), {
    cap: '400',
    settled: '0',
    reserved: '150',
  });
});

test('USG-38 USG-321 one transaction that settles calls of two payers and of operations opened on two days adds each cost to its own day and payer', async () => {
  const yesterday = new Date(Date.now() - DAY);
  const [one, two] = [
    await fundedAccount(t, LIMITED),
    await fundedAccount(t, LIMITED),
  ];
  const settled: { attemptId: string; cost: bigint }[] = [];
  for (const [{ accountId }, at, cost] of [
    [one, yesterday, 10n],
    [one, undefined, 20n],
    [two, yesterday, 40n],
    [two, undefined, 80n],
  ] as const) {
    const operationId = await openBoundTo(
      t.db,
      accountId,
      [alloc(ROUTE_A, 100n)],
      {},
      at,
    );
    settled.push({
      attemptId: await authorizeRoute(t.db, operationId, ROUTE_A, 100n),
      cost,
    });
  }
  const before = BigInt((await meterOf(t.admin, null, {}))?.settled ?? 0);

  const result = await financeTransaction(t.db, async (tx, fin) => {
    for (const { attemptId, cost } of settled) {
      await settleAttempt(tx, fin, {
        attemptId,
        outcome: { costUsd: usd(cost), effectId: randomUUID() },
      });
    }
  });

  assert.equal(result.kind, 'committed');
  const totals: (string | undefined)[] = [];
  for (const accountId of [null, one.accountId, two.accountId]) {
    totals.push((await meterOf(t.admin, accountId, {}))?.settled);
  }
  assert.deepEqual(totals, [String(before + 150n), '30', '120']);
});
