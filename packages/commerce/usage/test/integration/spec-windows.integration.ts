// Specification tests of windows and admission time: calendar and elapsed periods (USG-5), elapsed
// windows (USG-64) and what a limit has spent (USG-292). Every case works at a chosen admission time, never
// the wall clock. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { DatabaseClockRepository } from '../../src/db/database-clock.repository.js';
import {
  ROUTE_A,
  alloc,
  authorizeRoute,
  entries,
  financeAt,
  later,
  open,
  openBoundTo,
  operation,
  opening,
  rows,
  retireScoped,
  setScoped,
  settleCost,
  spend,
  usd,
} from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount } from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const ROUTE = ROUTE_A;

function at(instant: string): Date {
  return new Date(instant);
}

// Midnight in Vilnius is 21:00Z in summer (UTC+3) and 22:00Z in winter (UTC+2).
test.each([
  ['day', 'a summer day', '2026-06-13T21:00:00Z', '2026-06-14T21:00:00Z'],
  [
    'day',
    'the 23 hours of 2026-03-29',
    '2026-03-28T22:00:00Z',
    '2026-03-29T21:00:00Z',
  ],
  [
    'day',
    'the 25 hours of 2026-10-25',
    '2026-10-24T21:00:00Z',
    '2026-10-25T22:00:00Z',
  ],
  ['week', 'Monday to Sunday', '2026-06-07T21:00:00Z', '2026-06-14T21:00:00Z'],
  [
    'week',
    'the week that ends in summer time',
    '2026-03-22T22:00:00Z',
    '2026-03-29T21:00:00Z',
  ],
  [
    'week',
    'the week that ends in winter time',
    '2026-10-18T21:00:00Z',
    '2026-10-25T22:00:00Z',
  ],
  ['month', 'February', '2026-01-31T22:00:00Z', '2026-02-28T22:00:00Z'],
  [
    'month',
    'December, into the next year',
    '2026-11-30T22:00:00Z',
    '2026-12-31T22:00:00Z',
  ],
] as const)(
  'USG-5 a %s is the half-open calendar period in Europe/Vilnius: %s',
  async (window, _which, start, end) => {
    const periodAt = async (instant: number) => {
      const calendar = await new DatabaseClockRepository().readCalendar(
        t.db,
        new Date(instant).toISOString(),
      );
      const period = calendar.periods[window];
      return [Date.parse(period.start), Date.parse(period.end)];
    };
    const [from, to] = [Date.parse(start), Date.parse(end)];
    assert.deepEqual(await periodAt(from), [from, to]);
    assert.deepEqual(await periodAt(to - 1), [from, to]);
    assert.equal((await periodAt(from - 1))[1], from);
    assert.equal((await periodAt(to))[0], to);
  },
);

const T0 = at('2026-06-14T10:00:00Z');

/** An account of 5,000 with an elapsed limit of 1,000 for 300 minutes, and the windows it has had. */
async function elapsedAccount() {
  const { userId, accountId } = await fundedAccount(t, { account: 5000n });
  await setScoped(t.owner, {
    accountId,
    window: 'elapsed',
    durationMinutes: 300,
    amountMicrousd: 1000n,
  });
  const windows = () =>
    rows(
      t.admin,
      `
        SELECT
          limit_window.starts_at AS start,
          limit_window.ends_at AS "end"
        FROM
          usage_limit_window AS limit_window
          INNER JOIN usage_limit AS spending_limit ON spending_limit.id = limit_window.limit_id
        WHERE
          spending_limit.account_id = $1
        ORDER BY
          limit_window.starts_at
      `,
      [accountId],
    );
  return { userId, accountId, windows };
}

function windowFrom(start: Date): { start: Date; end: Date } {
  return { start, end: later(start, 300) };
}

test('USG-104 a refused opening, a check of one and a read start no window', async () => {
  const { userId, accountId, windows } = await elapsedAccount();
  const asked = {
    userId,
    mode: 'scripted',
    purpose: 'opening',
    routes: [ROUTE],
  };
  assert.deepEqual(await financeAt(t.db, 'checkOpeningAt', asked, T0), {
    kind: 'ok',
  });
  // A limit of nothing on this route is used up from the start.
  await setScoped(t.owner, { accountId, scope: ROUTE, amountMicrousd: 0n });
  assert.deepEqual(
    await open(t.db, opening(accountId, [alloc(ROUTE, 1n)]), T0),
    { kind: 'refused', code: 'account_limit_exceeded' },
  );
  await operation(entries.administration, 'readAccountUsage')(t.db, {
    userId,
    mode: 'scripted',
  });
  assert.deepEqual(await windows(), []);
});

test('USG-64 USG-105 USG-106 an admission opens a window at its own time, later ones join it, and the first after its end opens the next', async () => {
  const { accountId, windows } = await elapsedAccount();
  const admit = (minutes: number) =>
    openBoundTo(t.db, accountId, [alloc(ROUTE, 100n)], {}, later(T0, minutes));
  const admitted = [await admit(0), await admit(299), await admit(300)];
  assert.deepEqual(await windows(), [
    windowFrom(T0),
    windowFrom(later(T0, 300)),
  ]);
  const joined = await rows<{ starts_at: Date }>(
    t.admin,
    `
      SELECT
        starts_at
      FROM
        usage_operation_window
      WHERE
        operation_id = any ($1::uuid[])
      ORDER BY
        array_position($1::uuid[], operation_id)
    `,
    [admitted],
  );
  assert.deepEqual(
    joined.map((w) => w.starts_at),
    [T0, T0, later(T0, 300)],
  );
});

test('USG-104 USG-122 the replay of an opening starts no window, though its own has ended', async () => {
  const { accountId, windows } = await elapsedAccount();
  const first = opening(accountId, [alloc(ROUTE, 400n)]);
  await open(t.db, first, T0);
  const replay = await open(t.db, first, later(T0, 301));
  assert.equal(replay.kind, 'existing');
  assert.deepEqual(await windows(), [windowFrom(T0)]);
});

test('USG-99 an operation opened while an elapsed limit is retired is in none of its windows, also after the limit is set again', async () => {
  const { accountId } = await elapsedAccount();
  const limit = {
    accountId,
    window: 'elapsed',
    durationMinutes: 300,
    amountMicrousd: 1000n,
  };
  await spend(t.db, accountId, ROUTE, 100n, T0);
  await retireScoped(t.owner, { ...limit, expectedVersion: 1 });
  const operationId = await openBoundTo(
    t.db,
    accountId,
    [alloc(ROUTE, 300n)],
    {},
    later(T0, 10),
  );
  const again = await setScoped(t.owner, { ...limit, expectedVersion: 2 });
  const attemptId = await authorizeRoute(t.db, operationId, ROUTE, 300n);
  await settleCost(t.db, attemptId, usd(300n));

  const windows = await rows(
    t.admin,
    `
      SELECT
        limit_window.settled_microusd::int AS settled,
        (
          SELECT
            count(*)::int
          FROM
            usage_operation_window AS recorded
          WHERE
            recorded.operation_id = $2
        ) AS recorded
      FROM
        usage_limit_window AS limit_window
        INNER JOIN usage_limit AS spending_limit ON spending_limit.id = limit_window.limit_id
      WHERE
        spending_limit.account_id = $1
    `,
    [accountId, operationId],
  );

  assert.deepEqual(again, { kind: 'set', version: 3 });
  assert.deepEqual(windows, [{ settled: 100, recorded: 0 }]);
});

test('USG-108 USG-292 an elapsed limit has spent the settled cost of its current window alone, nothing that runs', async () => {
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  assert.equal(
    (
      await setScoped(t.owner, {
        accountId,
        window: 'elapsed',
        durationMinutes: 60,
        amountMicrousd: 1000n,
      })
    ).kind,
    'set',
  );
  const openAt = (minutes: number) =>
    open(t.db, opening(accountId, [alloc(ROUTE, 600n)]), later(T0, minutes));
  const first = await openBoundTo(
    t.db,
    accountId,
    [alloc(ROUTE, 600n)],
    {},
    T0,
  );
  await spend(t.db, accountId, ROUTE, 1000n, later(T0, 1));
  assert.deepEqual(await openAt(59), {
    kind: 'refused',
    code: 'account_limit_exceeded',
  });
  // The first window has ended, so its cost is no longer spent.
  assert.equal((await openAt(61)).kind, 'opened');
  // A late settlement goes to the ended window and counts nothing in the current one.
  const attemptId = await authorizeRoute(t.db, first, ROUTE, 600n);
  assert.equal((await settleCost(t.db, attemptId, usd(600n))).kind, 'settled');
  // Asked under another purpose: three of this one are under way (USG-290).
  const next = opening(accountId, [alloc(ROUTE, 600n)], { purpose: 'another' });
  assert.equal((await open(t.db, next, later(T0, 62))).kind, 'opened');
});

test('USG-108 USG-292 a calendar limit has spent the settled cost admitted in its current period', async () => {
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  const amountMicrousd = 1000n;
  await setScoped(t.owner, { accountId, window: 'day', amountMicrousd });
  const openAt = (instant: string) =>
    open(t.db, opening(accountId, [alloc(ROUTE, 1n)]), at(instant));
  const refused = { kind: 'refused', code: 'account_limit_exceeded' };
  // The first moment of 15 June in Vilnius, still 14 June in UTC.
  await spend(t.db, accountId, ROUTE, 1000n, at('2026-06-14T21:00:00Z'));
  assert.deepEqual(await openAt('2026-06-15T20:59:59Z'), refused);
  // The next day has spent none of it.
  assert.equal((await openAt('2026-06-15T21:00:00Z')).kind, 'opened');
});

test.each(['lifetime', 'day'])(
  'USG-97 USG-108 a %s limit that is set again counts what was spent while it was retired',
  async (window) => {
    const { accountId } = await fundedAccount(t, { account: 100_000n });
    // One kind of usage: the account's allowance itself stays, so it may spend meanwhile.
    const limit = {
      accountId,
      scope: { source: ROUTE.source },
      window,
      amountMicrousd: 1000n,
    };
    await setScoped(t.owner, limit);
    await retireScoped(t.owner, { ...limit, expectedVersion: 1 });
    await spend(t.db, accountId, ROUTE, 1000n, T0);
    const again = await setScoped(t.owner, { ...limit, expectedVersion: 2 });
    assert.deepEqual(again, { kind: 'set', version: 3 });

    assert.deepEqual(
      await open(t.db, opening(accountId, [alloc(ROUTE, 1n)]), later(T0, 10)),
      { kind: 'refused', code: 'account_limit_exceeded' },
    );
  },
);
