// Specification tests of the metering statements about route allocations
// (USG-D02): opening with allocations (USG-9, USG-12), the deadline (USG-17, USG-20),
// settling (USG-22, USG-33, USG-26), the meters (USG-7, USG-38) and
// concurrency (USG-43).
// Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import {
  authorizeAttempt,
  closeOperation,
  financeTransaction,
  settleAttempt,
} from '../fixtures/funded.js';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import {
  ROUTE_A,
  ROUTE_B,
  ROUTE_IMAGE,
  alloc,
  authorizeRoute,
  count,
  entries,
  expire,
  open,
  openBoundTo,
  opening,
  operation,
  operationIdOf,
  records,
  reserveRoute,
  rows,
  scopeParts,
  setScoped,
  settleCost,
  usd,
  type Route,
} from '../fixtures/provisional.js';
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

const USAGE_LOCK = 714_092_631;
const LIMITED = { account: 100_000n } as const;
const operationCount = () => count(t.admin, 'from usage_operation');
const allocationOf = async (operationId: string, route: Route) => {
  const [row] = await rows<{
    cap: string;
    settled: string;
    reserved: string;
  }>(
    t.admin,
    `select cap_microusd::text as cap, settled_microusd::text as settled, reserved_microusd::text as reserved
     from usage_allocation where operation_id = $1 and source = $2 and provider = $3 and item = $4`,
    [operationId, route.source, route.provider, route.item],
  );
  assert.ok(row, `no allocation for ${show(route)}`);
  return row;
};
/** Settled and held money of the account's meter of one scope. */
const meterOf = async (accountId: string | null, scope: Partial<Route>) => {
  const { source, provider, item } = scopeParts(scope);
  const [row] = await rows<{ settled: string; held: string }>(
    t.admin,
    `select settled_microusd::text as settled, held_microusd::text as held from usage_meter
     where mode = 'scripted' and account_id is not distinct from $1
       and source is not distinct from $2 and provider is not distinct from $3 and item is not distinct from $4`,
    [accountId, source, provider, item],
  );
  return row ? { settled: row.settled, held: row.held } : undefined;
};

/** Starts every call while another session holds Usage's lock, so that all of them wait for it. */
async function raceForLock<T>(calls: () => Promise<T>[]): Promise<T[]> {
  await t.admin.query('begin');
  await t.admin.query('select pg_advisory_xact_lock($1)', [USAGE_LOCK]);
  const started = calls();
  const results = Promise.all(started);
  try {
    await t.waitUntilBlocked(started.length);
  } finally {
    await t.admin.query('commit');
  }
  return results;
}

test('USG-9 an opening holds its allocations in every one of their five scopes', async () => {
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
      await meterOf(accountId, scope),
      { settled: '0', held },
      show(scope),
    );
  }
});

test('USG-9 allocations that share a scope add up with what it holds against its limit, and a refused opening writes nothing', async () => {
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
    { status: 'denied', reason: 'account_limit_exceeded' },
  );
  assert.equal(await operationCount(), operationsBefore);
  assert.deepEqual(await meterOf(accountId, scope), {
    settled: '0',
    held: '400',
  });
});

test('USG-12 operations opened in one transaction each see the earlier holds, and checkHeadroom answers with allocations and writes nothing', async () => {
  const checkHeadroom = operation(entries.composition, 'checkHeadroom');
  const openOperation = operation(entries.composition, 'openOperation');
  const { accountId } = await fundedAccount(t, LIMITED);
  assert.equal(
    (
      await setScoped(t.owner, {
        accountId,
        scope: { source: 'llm' },
        amountMicrousd: 1_000n,
      })
    ).status,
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
    const fits = await checkHeadroom(tx, fin, {
      accountId,
      mode: 'scripted',
      allocations: [alloc(ROUTE_A, 400n)],
    });
    const exceeds = await checkHeadroom(tx, fin, {
      accountId,
      mode: 'scripted',
      allocations: [alloc(ROUTE_A, 500n)],
    });
    const refused = await openOperation(
      tx,
      fin,
      opening(accountId, [alloc(ROUTE_A, 500n)]),
    );
    return { first, second, fits, exceeds, refused };
  });
  assert.equal(answers.first.status, 'opened', show(answers));
  assert.deepEqual(answers.second, {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
  assert.deepEqual(answers.fits, { status: 'ok' });
  assert.deepEqual(answers.exceeds, answers.refused);
  assert.equal(await operationCount(), operationsBefore + 1);
});

test('USG-17 USG-20 after the deadline nothing is reserved, and what was reserved in time is not authorized', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 300n),
  ]);
  const { attemptId } = await reserveRoute(t.db, operationId, ROUTE_A, 1n);
  assert.ok(typeof attemptId === 'string');
  await expire(t.admin, operationId);
  const expired = { status: 'denied', reason: 'operation_expired' };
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
      'select state from usage_attempt where operation_id = $1',
      [operationId],
    ),
    [{ state: 'reserved' }],
  );
});

test('USG-22 USG-33 settling and closing move the money of the call’s own route and of no route that differs in one part', async () => {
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
    assert.equal(set.status, 'set');
  }
  const operationId = await openBoundTo(
    t.db,
    accountId,
    [ROUTE_A, ...others].map((route) => alloc(route, 1_000n)),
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
    const own = await allocationOf(operationId, ROUTE_A);
    assert.deepEqual(own, { cap: '1000', settled, reserved });
    for (const route of others) {
      assert.deepEqual(
        await allocationOf(operationId, route),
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
  assert.equal(closed.status, 'closed');
  await expectMoney('30', '200');
});

test('USG-26 one identity at two providers is two effects, and each attempt keeps it', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const routes = [ROUTE_A, { ...ROUTE_A, provider: 'fal' }];
  const operationId = await openBoundTo(
    t.db,
    accountId,
    routes.map((route) => alloc(route, 1_000n)),
  );
  const id = randomUUID();
  for (const route of routes) {
    const attemptId = await authorizeRoute(t.db, operationId, route, 100n);
    await settleCost(t.db, attemptId, usd(30n), id);
  }
  const recorded = await rows<{ effect_id: string | null }>(
    t.admin,
    'select effect_id from usage_attempt where operation_id = $1',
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
    ...(await meterOf(accountId, {})),
    day: await rows(
      t.admin,
      `select d.settled_microusd::text as settled from usage_meter_day d join usage_meter m on m.id = d.meter_id
       where m.account_id = $1 and m.source is null and m.provider is null
         and d.day = (now() at time zone 'Europe/Vilnius')::date`,
      [accountId],
    ),
    window: await rows(
      t.admin,
      `select w.settled_microusd::text as settled from usage_limit_window w join usage_limit l on l.id = w.limit_id
       where l.account_id = $1`,
      [accountId],
    ),
  });
  return { accountId, countedNow };
}

test('USG-38 a settled cost leaves what its scopes hold and enters their settled money, the day and the window', async () => {
  const { accountId, countedNow } = await countedAccount();
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 400n),
    alloc(ROUTE_B, 200n),
  ]);
  const attemptId = await authorizeRoute(t.db, operationId, ROUTE_A, 150n);
  await settleCost(t.db, attemptId, usd(100n));
  for (const [scope, settled, held] of [
    [{ source: 'llm' }, '100', '500'],
    [{ provider: 'openrouter' }, '100', '500'],
    [{ source: 'llm', provider: 'openrouter' }, '100', '500'],
    [ROUTE_A, '100', '300'],
    [ROUTE_B, '0', '200'],
  ] as const) {
    assert.deepEqual(
      await meterOf(accountId, scope),
      { settled, held },
      show(scope),
    );
  }
  assert.deepEqual(await countedNow(), {
    settled: '100',
    held: '500',
    day: [{ settled: '100' }],
    window: [{ settled: '100' }],
  });
});

test('USG-7 USG-38 a failed operation gives back what it held, and its cost stays counted for the account and the platform', async () => {
  const { accountId, countedNow } = await countedAccount();
  const platformSettled = async () =>
    BigInt((await meterOf(null, {}))?.settled ?? 0);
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
    held: '0',
    day: [{ settled: '50' }],
    window: [{ settled: '50' }],
  });
  assert.equal((await platformSettled()) - before, 50n);
});

test('USG-43 concurrent openings never exceed what any limit counts and create one window', async () => {
  const { userId, accountId } = await fundedAccount(t, LIMITED);
  const route: Route = {
    source: `source-${randomUUID().slice(0, 8)}`,
    provider: 'openrouter',
    item: 'model',
  };
  for (const spec of [
    { window: 'elapsed', durationMinutes: 300, amountMicrousd: 1_000n },
    { scope: route, amountMicrousd: 700n },
    {
      accountId: null,
      scope: { source: route.source },
      window: 'month',
      amountMicrousd: 800n,
    },
  ]) {
    assert.equal(
      (await setScoped(t.owner, { accountId, ...spec })).status,
      'set',
      show(spec),
    );
  }
  const results = await raceForLock(() =>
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
    r.status === 'committed' && r.value.status === 'opened'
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
      `from usage_limit_window w join usage_limit l on l.id = w.limit_id where l.account_id = $1 and l."window" = 'elapsed'`,
      [accountId],
    ),
    1,
  );
});

test('USG-43 two settlements at once never book one charge identity to two attempts', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 300n),
  ]);
  const effectId = randomUUID();
  const attempts = [
    await authorizeRoute(t.db, operationId, ROUTE_A, 100n),
    await authorizeRoute(t.db, operationId, ROUTE_A, 100n),
  ];
  const settled = await raceForLock(() =>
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
        r.status === 'committed' && r.value.status === 'settled'
          ? r.value.warnings.join()
          : show(r),
      )
      .sort(),
    ['', 'effect_claimed'],
  );
  assert.equal((await allocationOf(operationId, ROUTE_A)).settled, '200');
  const { rows: recorded } = await t.admin.query(
    'select 1 from usage_attempt where effect_id = $1',
    [effectId],
  );
  assert.equal(recorded.length, 1);
});
