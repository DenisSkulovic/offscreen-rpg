// Specification tests of the metering statements about route allocations, marked `(not built)` in
// REQUIREMENTS.md (USG-D02): opening with allocations (USG-9, USG-11, USG-12, USG-66), reserving
// within an allocation (USG-16, USG-17), settling (USG-22, USG-25), the meters (USG-38) and
// concurrency (USG-43). Each is a node:test `todo` until the construction issues build it. The
// `allocations` input of openOperation and checkHeadroom, `host` on reserveAttempt and the
// usage_allocation, usage_meter, usage_meter_day and usage_limit_window tables are PROVISIONAL;
// construction adjusts names and shapes and keeps the asserted outcomes.
// Needs USAGE_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import { freeze } from '../fixtures/freeze.js';
import {
  authorizeAttempt,
  closeOperation,
  financeTransaction,
  settleAttempt,
} from '../../src/composition/index.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
import {
  ROUTE_A,
  ROUTE_B,
  ROUTE_IMAGE,
  alloc,
  authorizeRoute,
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
  scopeParts,
  scopesOf,
  setScoped,
  settleCost,
  usd,
  type Route,
} from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount, run, show } from '../fixtures/usage.js';

let t: TestDatabase;
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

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

test('USG-9 opening holds every allocation against every limit of its five scopes at once, and allocations sharing a scope add up', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  // Two allocations are held together; the cap is their sum.
  const other = await fundedAccount(t, LIMITED);
  const plain = operationIdOf(
    await open(
      t.db,
      opening(other.accountId, [alloc(ROUTE_A, 40n), alloc(ROUTE_B, 20n)]),
    ),
  );
  assert.equal(
    await count(t.admin, 'from usage_allocation where operation_id = $1', [
      plain,
    ]),
    2,
  );
  for (const spec of [
    { scope: { source: 'llm' }, amountMicrousd: 700n },
    { scope: ROUTE_B, amountMicrousd: 300n },
  ]) {
    assert.equal(
      (await setScoped(t.owner, { accountId, ...spec })).status,
      'set',
    );
  }
  const operationsBefore = await operationCount();
  const taskKey = `task/${randomUUID()}`;
  assert.deepEqual(
    await open(
      t.db,
      opening(accountId, [alloc(ROUTE_A, 400n), alloc(ROUTE_B, 400n)], {
        taskKey,
      }),
    ),
    { status: 'denied', reason: 'account_limit_exceeded' },
  );
  assert.equal(
    await operationCount(),
    operationsBefore,
    'a refusal writes nothing',
  );
  const opened = await open(
    t.db,
    opening(accountId, [alloc(ROUTE_A, 400n), alloc(ROUTE_B, 200n)]),
  );
  const operationId = operationIdOf(opened);
  const [row] = await rows<{ cap: string }>(
    t.admin,
    'select cap_microusd::text as cap from usage_operation where id = $1',
    [operationId],
  );
  assert.equal(row?.cap, '600', 'the cap is the sum of the allocations');
  assert.deepEqual(await meterOf(accountId, {}), {
    settled: '0',
    held: '600',
  });
  assert.deepEqual(await meterOf(accountId, ROUTE_A), {
    settled: '0',
    held: '400',
  });
  assert.deepEqual(await meterOf(accountId, ROUTE_B), {
    settled: '0',
    held: '200',
  });
  // The two allocations share the source scope: 600 of its 700 is held.
  assert.deepEqual(
    await open(t.db, opening(accountId, [alloc(ROUTE_A, 200n)])),
    { status: 'denied', reason: 'account_limit_exceeded' },
  );
  assert.equal(
    (await open(t.db, opening(accountId, [alloc(ROUTE_A, 100n)]))).status,
    'opened',
  );
  // A supplier-wide limit counts routes of different sources together.
  assert.equal(
    (
      await setScoped(t.owner, {
        accountId,
        scope: { provider: 'openrouter' },
        amountMicrousd: 900n,
      })
    ).status,
    'set',
  );
  assert.deepEqual(
    await open(t.db, opening(accountId, [alloc(ROUTE_IMAGE, 300n)])),
    { status: 'denied', reason: 'account_limit_exceeded' },
  );
  assert.equal(
    (await open(t.db, opening(accountId, [alloc(ROUTE_IMAGE, 200n)]))).status,
    'opened',
  );
  // An allocation is a distinct route with at least 1 micro-USD.
  for (const allocations of [
    [alloc(ROUTE_A, 1n), alloc(ROUTE_A, 2n)],
    [alloc(ROUTE_A, 0n)],
  ]) {
    assert.deepEqual(await open(t.db, opening(accountId, allocations)), {
      status: 'denied',
      reason: 'invalid_input',
    });
  }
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

test('USG-16 a reservation is made within the allocation of its route and records the route and the execution host, and a route that is not allocated is refused', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 500n),
  ]);
  const reserved = await reserveRoute(t.db, operationId, ROUTE_A, 200n, {
    host: 'deepinfra',
  });
  assert.equal(reserved.status, 'reserved', show(reserved));
  const [attempt] = await rows<{
    source: string;
    provider: string;
    item: string;
    host: string | null;
  }>(
    t.admin,
    'select source, provider, item, host from usage_attempt where id = $1',
    [reserved.attemptId],
  );
  assert.deepEqual(attempt, { ...ROUTE_A, host: 'deepinfra' });
  assert.equal((await allocationOf(operationId, ROUTE_A)).reserved, '200');
  const attempts = () =>
    count(t.admin, 'from usage_attempt where operation_id = $1', [operationId]);
  assert.equal(await attempts(), 1);
  for (const route of [
    ROUTE_B,
    ROUTE_IMAGE,
    { ...ROUTE_A, provider: 'other' },
  ]) {
    assert.deepEqual(await reserveRoute(t.db, operationId, route, 1n), {
      status: 'denied',
      reason: 'route_mismatch',
    });
  }
  assert.equal(await attempts(), 1, 'a refusal writes nothing');
});

test('USG-17 a reservation is refused past its own allocation, which no other allocation lends to, and past the attempt, deadline, closure and payer refusals', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 300n),
    alloc(ROUTE_B, 200n),
  ]);
  const refused = (reason: string) => ({ status: 'denied', reason });
  assert.deepEqual(
    await reserveRoute(t.db, operationId, ROUTE_A, 301n),
    refused('envelope_exceeded'),
  );
  assert.equal(
    (await reserveRoute(t.db, operationId, ROUTE_B, 200n)).status,
    'reserved',
  );
  // A still has 300 unreserved, but no allocation lends to another.
  assert.deepEqual(
    await reserveRoute(t.db, operationId, ROUTE_B, 1n),
    refused('envelope_exceeded'),
  );

  const single = await openBoundTo(t.db, accountId, [alloc(ROUTE_A, 300n)], {
    maxAttempts: 1,
  });
  assert.equal(
    (await reserveRoute(t.db, single, ROUTE_A, 100n)).status,
    'reserved',
  );
  assert.deepEqual(
    await reserveRoute(t.db, single, ROUTE_A, 100n),
    refused('attempts_exhausted'),
  );

  const expiring = await openBoundTo(t.db, accountId, [alloc(ROUTE_A, 300n)]);
  const early = await reserveRoute(t.db, expiring, ROUTE_A, 1n);
  assert.ok(typeof early.attemptId === 'string', show(early));
  const attemptId = early.attemptId;
  await t.admin.query(
    "update usage_operation set deadline = now() - interval '1 second' where id = $1",
    [expiring],
  );
  assert.deepEqual(
    await reserveRoute(t.db, expiring, ROUTE_A, 1n),
    refused('operation_expired'),
  );
  // USG-20: the attempt reserved in time is not authorized after the deadline either.
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
    ),
    refused('operation_expired'),
  );

  const closing = await openBoundTo(t.db, accountId, [alloc(ROUTE_A, 300n)]);
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId: closing,
      execution: 'exec-1',
      outcome: 'failed',
    }),
  );
  assert.deepEqual(
    await reserveRoute(t.db, closing, ROUTE_A, 1n),
    refused('operation_closed'),
  );

  const disabled = await openBoundTo(t.db, accountId, [alloc(ROUTE_A, 300n)]);
  await freeze(t, accountId);
  assert.deepEqual(
    await reserveRoute(t.db, disabled, ROUTE_A, 1n),
    refused('frozen'),
  );
  assert.equal(
    await count(t.admin, 'from usage_attempt where operation_id = $1', [
      disabled,
    ]),
    0,
  );
});

test('USG-22 a charged settlement grows the settled total of its allocation by the cost rounded up and returns the rest of the reservation to that allocation', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 1_000n),
    alloc(ROUTE_B, 500n),
  ]);
  const attemptId = await authorizeRoute(t.db, operationId, ROUTE_A, 600n);
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      settleAttempt(tx, fin, {
        attemptId,
        outcome: {
          kind: 'charged',
          costUsd: '0.0001230001',
          effectId: randomUUID(),
        },
      }),
    ),
    { status: 'settled', flags: [] },
  );
  assert.deepEqual(await allocationOf(operationId, ROUTE_A), {
    cap: '1000',
    settled: '124',
    reserved: '0',
  });
  assert.deepEqual(await allocationOf(operationId, ROUTE_B), {
    cap: '500',
    settled: '0',
    reserved: '0',
  });
  assert.equal(
    (await reserveRoute(t.db, operationId, ROUTE_A, 876n)).status,
    'reserved',
    'the rest of the allocation is available again',
  );
});

test('USG-25 a cost above the reservation is recorded in full in every scope, flags overrun and gives no other allocation more room', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  const operationId = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 100n),
    alloc(ROUTE_B, 500n),
  ]);
  const attemptId = await authorizeRoute(t.db, operationId, ROUTE_A, 100n);
  assert.deepEqual(await settleCost(t.db, attemptId, usd(1_500n)), {
    status: 'settled',
    flags: ['overrun'],
  });
  assert.equal((await allocationOf(operationId, ROUTE_A)).settled, '1500');
  for (const scope of scopesOf(ROUTE_A)) {
    const meter = await meterOf(accountId, scope);
    assert.equal(meter?.settled, '1500', show(scope));
  }
  // B keeps exactly its own room: neither more nor less.
  assert.deepEqual(await allocationOf(operationId, ROUTE_B), {
    cap: '500',
    settled: '0',
    reserved: '0',
  });
  assert.deepEqual(await meterOf(accountId, ROUTE_B), {
    settled: '0',
    held: '500',
  });
  assert.equal(
    (await reserveRoute(t.db, operationId, ROUTE_B, 501n)).reason,
    'envelope_exceeded',
  );
  assert.equal(
    (await reserveRoute(t.db, operationId, ROUTE_A, 1n)).reason,
    'envelope_exceeded',
  );
  assert.equal(
    (await reserveRoute(t.db, operationId, ROUTE_B, 500n)).status,
    'reserved',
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

test('USG-38 the meters, meter days and windows change with the money and always equal the totals computed from the allocations', async () => {
  const { accountId } = await fundedAccount(t, LIMITED);
  assert.equal(
    (
      await setScoped(t.owner, {
        accountId,
        window: 'elapsed',
        durationMinutes: 300,
        amountMicrousd: 50_000n,
      })
    ).status,
    'set',
  );
  const first = await openBoundTo(t.db, accountId, [
    alloc(ROUTE_A, 400n),
    alloc(ROUTE_B, 200n),
  ]);
  const attemptId = await authorizeRoute(t.db, first, ROUTE_A, 150n);
  assert.equal(
    (await settleCost(t.db, attemptId, usd(100n))).status,
    'settled',
  );
  for (const [scope, held] of [
    [{}, '500'],
    [{ source: 'llm' }, '500'],
    [{ provider: 'openrouter' }, '500'],
    [{ source: 'llm', provider: 'openrouter' }, '500'],
    [ROUTE_A, '300'],
    [ROUTE_B, '200'],
  ] as const) {
    assert.deepEqual(
      await meterOf(accountId, scope),
      { settled: scope === ROUTE_B ? '0' : '100', held },
      show(scope),
    );
  }
  const day = await rows<{ settled: string }>(
    t.admin,
    `select d.settled_microusd::text as settled from usage_meter_day d join usage_meter m on m.id = d.meter_id
       where m.account_id = $1 and m.source is null and m.provider is null and m.item is null
         and d.day = (now() at time zone 'Europe/Vilnius')::date`,
    [accountId],
  );
  assert.deepEqual(day, [{ settled: '100' }]);
  const window = () =>
    rows<{ settled: string }>(
      t.admin,
      `select w.settled_microusd::text as settled from usage_limit_window w join usage_limit l on l.id = w.limit_id
         where l.account_id = $1`,
      [accountId],
    );
  assert.deepEqual(await window(), [{ settled: '100' }]);

  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId: first,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
  assert.deepEqual(await meterOf(accountId, {}), {
    settled: '100',
    held: '0',
  });

  // A failed operation's cost counts in the account's meters and the platform's.
  const platformBefore = await meterOf(null, {});
  const second = await openBoundTo(t.db, accountId, [alloc(ROUTE_A, 100n)]);
  const failing = await authorizeRoute(t.db, second, ROUTE_A, 50n);
  assert.equal((await settleCost(t.db, failing, usd(50n))).status, 'settled');
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId: second,
      execution: 'exec-1',
      outcome: 'failed',
    }),
  );
  assert.deepEqual(await meterOf(accountId, {}), {
    settled: '150',
    held: '0',
  });
  assert.deepEqual(await window(), [{ settled: '150' }]);
  const platformAfter = await meterOf(null, {});
  assert.equal(
    BigInt(platformAfter?.settled ?? 'x') -
      BigInt(platformBefore?.settled ?? 'x'),
    50n,
  );

  const [computed] = await rows<{ settled: string }>(
    t.admin,
    `select coalesce(sum(a.settled_microusd), 0)::text as settled from usage_allocation a
       join usage_operation o on o.id = a.operation_id
       where o.account_id = $1`,
    [accountId],
  );
  assert.equal(computed?.settled, (await meterOf(accountId, {}))?.settled);
});

test('USG-43 concurrent openings never exceed what any limit counts, create one window, and concurrent settlements never book one charge identity twice', async () => {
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
  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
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
  const [operationId] = opened;
  assert.ok(typeof operationId === 'string');
  await run(t.db, async (tx, fin) =>
    entries.composition.bindExecution(tx, fin, {
      operationId,
      execution: 'exec-1',
    }),
  );
  const effectId = randomUUID();
  const attempts = [
    await authorizeRoute(t.db, operationId, route, 100n),
    await authorizeRoute(t.db, operationId, route, 100n),
  ];
  const settled = await Promise.all(
    attempts.map((attemptId) =>
      financeTransaction(t.db, (tx, fin) =>
        settleAttempt(tx, fin, {
          attemptId,
          outcome: { kind: 'charged', costUsd: usd(100n), effectId },
        }),
      ),
    ),
  );
  assert.deepEqual(
    settled
      .map((r) => (r.status === 'committed' ? r.value.status : r.status))
      .sort(),
    ['settled', 'settled'],
  );
  assert.equal((await allocationOf(operationId, route)).settled, '200');
  const { rows: recorded } = await t.admin.query(
    'select 1 from usage_attempt where effect_id = $1',
    [effectId],
  );
  assert.equal(recorded.length, 1);
});

test('USG-66 an operation closed before metering with no attempts has no allocation and holds and settled nothing', async () => {
  // The history as of the last migration before metering, with an operation of the old shape.
  const old = await createTestDatabase('0024_entitlements_retire_daily_steps');
  try {
    const accountId = randomUUID();
    const operationId = randomUUID();
    await old.admin.query(
      "insert into usage_account (id, user_id, enabled) values ($1, 'before-metering', true)",
      [accountId],
    );
    await old.admin.query(
      `insert into usage_operation (id, task_key, mode, account_id, cap_microusd, max_attempts, deadline, actor_id,
         purpose, opened_at, opened_day, closed_at, outcome, settled_microusd, reserved_microusd, attempt_count)
       values ($1, 'task/before-metering', 'scripted', $2, 500, 2, '2030-01-01', 'actor', 'opening',
         now(), (now() at time zone 'Europe/Vilnius')::date, now(), 'failed', 0, 0, 0)`,
      [operationId, accountId],
    );
    await old.migrate();
    assert.equal(
      await count(old.admin, 'from usage_allocation where operation_id = $1', [
        operationId,
      ]),
      0,
    );
    const [money] = await rows<{ held: string; settled: string }>(
      old.admin,
      `select coalesce(sum(held_microusd), 0)::text as held, coalesce(sum(settled_microusd), 0)::text as settled
       from usage_meter where account_id = $1`,
      [accountId],
    );
    assert.deepEqual(money, { held: '0', settled: '0' });
    await assertReconciled(old.admin);
  } finally {
    await old.close();
  }
});
