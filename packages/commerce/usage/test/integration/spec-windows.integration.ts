// Specification tests of windows and admission time: calendar and elapsed periods (USG-5), elapsed
// windows (USG-64) and what a limit counts (USG-6). Every case works at a chosen admission time, never
// the wall clock. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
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
const at = (instant: string) => new Date(instant);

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
  const { userId, accountId } = await fundedAccount(t, { account: 5_000n });
  await setScoped(t.owner, {
    accountId,
    window: 'elapsed',
    durationMinutes: 300,
    amountMicrousd: 1_000n,
  });
  const windows = () =>
    rows(
      t.admin,
      `select w.starts_at as start, w.ends_at as end from usage_limit_window w join usage_limit l on l.id = w.limit_id
       where l.account_id = $1 order by w.starts_at`,
      [accountId],
    );
  return { userId, accountId, windows };
}

const windowFrom = (start: Date) => ({ start, end: later(start, 300) });

test('USG-64 a refused opening, a headroom check and a read start no window', async () => {
  const { userId, accountId, windows } = await elapsedAccount();
  assert.deepEqual(
    await open(t.db, opening(accountId, [alloc(ROUTE, 1_001n)]), T0),
    { status: 'denied', reason: 'account_limit_exceeded' },
  );
  const allocations = [alloc(ROUTE, 100n)];
  const input = { accountId, mode: 'scripted', allocations };
  assert.deepEqual(await financeAt(t.db, 'checkHeadroomAt', input, T0), {
    status: 'ok',
  });
  await operation(entries.administration, 'readAccountUsage')(t.db, {
    userId,
    mode: 'scripted',
  });
  assert.deepEqual(await windows(), []);
});

test('USG-64 an admission opens a window at its own time, later ones join it, and the first after its end opens the next', async () => {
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
    `select starts_at from usage_operation_window where operation_id = any($1::uuid[])
     order by array_position($1::uuid[], operation_id)`,
    [admitted],
  );
  assert.deepEqual(
    joined.map((w) => w.starts_at),
    [T0, T0, later(T0, 300)],
  );
});

test('USG-64 the replay of an opening starts no window, though its own has ended', async () => {
  const { accountId, windows } = await elapsedAccount();
  const first = opening(accountId, [alloc(ROUTE, 400n)]);
  await open(t.db, first, T0);
  const replay = await open(t.db, first, later(T0, 301));
  assert.equal(replay.status, 'existing');
  assert.deepEqual(await windows(), [windowFrom(T0)]);
});

test('USG-6 an elapsed limit counts the settled cost of its current window and every hold, whatever window it was admitted in', async () => {
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  assert.equal(
    (
      await setScoped(t.owner, {
        accountId,
        window: 'elapsed',
        durationMinutes: 60,
        amountMicrousd: 1_000n,
      })
    ).status,
    'set',
  );
  const first = await openBoundTo(
    t.db,
    accountId,
    [alloc(ROUTE, 600n)],
    {},
    T0,
  );
  // The first window has ended, but its hold still counts: 600 held leaves 400.
  assert.deepEqual(
    await open(t.db, opening(accountId, [alloc(ROUTE, 600n)]), later(T0, 61)),
    { status: 'denied', reason: 'account_limit_exceeded' },
  );
  assert.equal(
    (await open(t.db, opening(accountId, [alloc(ROUTE, 400n)]), later(T0, 61)))
      .status,
    'opened',
  );
  // Its late settlement goes to the ended window and counts nothing in the current one.
  const attemptId = await authorizeRoute(t.db, first, ROUTE, 600n);
  assert.equal(
    (await settleCost(t.db, attemptId, usd(600n))).status,
    'settled',
  );
  assert.equal(
    (await open(t.db, opening(accountId, [alloc(ROUTE, 600n)]), later(T0, 62)))
      .status,
    'opened',
  );
});

test('USG-6 a calendar limit counts the settled cost admitted in its current period, and a hold stays counted when its period ends', async () => {
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  const amountMicrousd = 1_000n;
  await setScoped(t.owner, { accountId, window: 'day', amountMicrousd });
  const openAt = (instant: string, cap: bigint) =>
    open(t.db, opening(accountId, [alloc(ROUTE, cap)]), at(instant));
  const refused = { status: 'denied', reason: 'account_limit_exceeded' };
  // The first moment of 15 June in Vilnius, still 14 June in UTC.
  await spend(t.db, accountId, ROUTE, 600n, at('2026-06-14T21:00:00Z'));
  assert.deepEqual(await openAt('2026-06-15T20:59:59Z', 401n), refused);
  // The next day counts none of the 600.
  const next = await openAt('2026-06-15T21:00:00Z', 1_000n);
  assert.equal(next.status, 'opened');
  // That hold counts on every later day.
  assert.deepEqual(await openAt('2026-06-18T10:00:00Z', 1n), refused);
});
