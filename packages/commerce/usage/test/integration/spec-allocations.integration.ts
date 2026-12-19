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
import { after, before, test } from 'node:test';
import { setAccountEnabled } from '../../src/account-administration.js';
import {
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
import { fundedAccount, run, show } from '../fixtures/usage.js';

let t: TestDatabase;
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
  await t.close();
});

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

test(
  'USG-9 opening holds every allocation against every limit of its five scopes at once, and allocations sharing a scope add up',
  { todo: 'not built: allocations are not built (USG-D02-02)' },
  async () => {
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
  },
);

test(
  'USG-11 the same task key returns the operation when every input is the same, the allocations compared as a set, and conflict otherwise',
  { todo: 'not built: allocations are not built (USG-D02-02)' },
  async () => {
    const { accountId } = await fundedAccount(t, LIMITED);
    const base = {
      taskKey: `task/${randomUUID()}`,
      deadline: '2030-01-01T00:00:00.000Z',
    };
    const allocations = [alloc(ROUTE_A, 300n), alloc(ROUTE_B, 200n)];
    const first = await open(t.db, opening(accountId, allocations, base));
    const operationId = operationIdOf(first);
    assert.equal(first.status, 'opened');
    assert.deepEqual(
      await open(t.db, opening(accountId, [...allocations].reverse(), base)),
      { status: 'existing', operationId },
    );
    const metersBefore = await meterOf(accountId, {});
    for (const changed of [
      [alloc(ROUTE_A, 301n), alloc(ROUTE_B, 200n)],
      [alloc(ROUTE_A, 300n)],
      [...allocations, alloc(ROUTE_IMAGE, 1n)],
      [alloc(ROUTE_A, 300n), alloc({ ...ROUTE_B, item: 'model-c' }, 200n)],
    ]) {
      assert.deepEqual(await open(t.db, opening(accountId, changed, base)), {
        status: 'conflict',
      });
    }
    assert.deepEqual(await meterOf(accountId, {}), metersBefore);
    assert.equal(
      await count(t.admin, 'from usage_allocation where operation_id = $1', [
        operationId,
      ]),
      2,
    );
  },
);

test(
  'USG-12 operations opened in one transaction each see the earlier holds, and checkHeadroom answers with allocations and writes nothing',
  { todo: 'not built: allocations are not built (USG-D02-02)' },
  async () => {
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
  },
);

test(
  'USG-16 a reservation is made within the allocation of its route and records the route and the execution host, and a route that is not allocated is refused',
  {
    todo: 'not built: route allocations on reservations are not built (USG-D02-02)',
  },
  async () => {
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
      count(t.admin, 'from usage_attempt where operation_id = $1', [
        operationId,
      ]);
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
  },
);

test(
  'USG-17 a reservation is refused past its own allocation, which no other allocation lends to, and past the attempt, deadline, closure and payer refusals',
  { todo: 'not built: per-allocation envelopes are not built (USG-D02-02)' },
  async () => {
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
    await t.admin.query(
      "update usage_operation set deadline = now() - interval '1 second' where id = $1",
      [expiring],
    );
    assert.deepEqual(
      await reserveRoute(t.db, expiring, ROUTE_A, 1n),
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
    await run(t.db, (tx, fin) =>
      setAccountEnabled(tx, fin, { accountId, enabled: false }),
    );
    assert.deepEqual(
      await reserveRoute(t.db, disabled, ROUTE_A, 1n),
      refused('payer_disabled'),
    );
    assert.equal(
      await count(t.admin, 'from usage_attempt where operation_id = $1', [
        disabled,
      ]),
      0,
    );
  },
);

test(
  'USG-22 a charged settlement grows the settled total of its allocation by the cost rounded up and returns the rest of the reservation to that allocation',
  { todo: 'not built: allocation totals are not built (USG-D02-02)' },
  async () => {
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
  },
);

test(
  'USG-25 a cost above the reservation is recorded in full in every scope, flags overrun and gives no other allocation more room',
  { todo: 'not built: overruns by allocation are not built (USG-D02-02)' },
  async () => {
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
  },
);

test(
  'USG-38 the meters, meter days and windows change with the money and always equal the totals computed from the allocations',
  {
    todo: 'not built: meters, meter days and window totals are not built (USG-D02-02)',
  },
  async () => {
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

    // A failed operation's cost stays in the platform's meters and leaves the account's.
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
      settled: '100',
      held: '0',
    });
    assert.deepEqual(await window(), [{ settled: '100' }]);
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
       where o.account_id = $1 and o.outcome is distinct from 'failed'`,
      [accountId],
    );
    assert.equal(computed?.settled, (await meterOf(accountId, {}))?.settled);
  },
);

test(
  'USG-43 concurrent openings never exceed what any limit counts, create one window, and concurrent settlements never book one charge identity twice',
  {
    todo: 'not built: concurrency over scopes and windows is not built (USG-D02-02)',
  },
  async () => {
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
      ['held', 'settled'],
    );
    assert.equal((await allocationOf(operationId, route)).settled, '100');
  },
);

test(
  'USG-66 an operation opened under metering has allocations whose maximum amounts sum to its cap',
  { todo: 'not built: allocations are not built (USG-D02-02)' },
  async () => {
    const { accountId } = await fundedAccount(t, LIMITED);
    const operationId = operationIdOf(
      await open(
        t.db,
        opening(accountId, [
          alloc(ROUTE_A, 400n),
          alloc(ROUTE_B, 250n),
          alloc(ROUTE_IMAGE, 350n),
        ]),
      ),
    );
    const [row] = await rows<{ cap: string; total: string; n: string }>(
      t.admin,
      `select o.cap_microusd::text as cap, sum(a.cap_microusd)::text as total, count(*)::text as n
       from usage_operation o join usage_allocation a on a.operation_id = o.id
       where o.id = $1 group by o.cap_microusd`,
      [operationId],
    );
    assert.deepEqual(row, { cap: '1000', total: '1000', n: '3' });
  },
);

test(
  'USG-66 an operation closed before metering with no attempts has no allocation and holds and settled nothing',
  { todo: 'not built: the metering migration is not built (USG-D02-02)' },
  async () => {
    // The history as of the last migration before metering, with an operation of the old shape.
    const old = await createTestDatabase('0023_story_play_legacy_drop');
    try {
      const { accountId } = await fundedAccount(old, LIMITED);
      const opened = await run(old.db, (tx, fin) =>
        entries.composition.openOperation(tx, fin, {
          taskKey: 'task/before-metering',
          mode: 'scripted',
          accountId,
          capMicrousd: 500n,
          maxAttempts: 2,
          deadline: '2030-01-01T00:00:00.000Z',
          actorId: 'actor',
          purpose: 'opening',
          storyId: null,
        }),
      );
      assert.equal(opened.status, 'opened', show(opened));
      const operationId = (opened as { operationId: string }).operationId;
      await run(old.db, (tx, fin) =>
        closeOperation(tx, fin, {
          operationId,
          execution: null,
          outcome: 'failed',
        }),
      );
      await old.migrate();
      assert.equal(
        await count(
          old.admin,
          'from usage_allocation where operation_id = $1',
          [operationId],
        ),
        0,
      );
      const [money] = await rows<{ held: string; settled: string }>(
        old.admin,
        `select coalesce(sum(held_microusd), 0)::text as held, coalesce(sum(settled_microusd), 0)::text as settled
         from usage_meter where account_id = $1`,
        [accountId],
      );
      assert.deepEqual(money, { held: '0', settled: '0' });
    } finally {
      await old.close();
    }
  },
);
