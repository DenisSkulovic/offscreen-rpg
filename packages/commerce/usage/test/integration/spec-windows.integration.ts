// Specification tests of the metering statements about windows and admission time, marked `(not
// built)` in REQUIREMENTS.md (USG-D02): calendar and elapsed periods (USG-5), the admission time
// (USG-63), elapsed windows (USG-64) and what a limit counts (USG-6). The admission-time seam (an
// internal admission step taking `at`, see fixtures/provisional.ts), the scoped limit shapes and
// the usage_limit_window and usage_operation_window tables are PROVISIONAL; construction adjusts
// names and shapes and keeps the asserted outcomes. Every case is written against the admission
// time, never the wall clock.
// Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { must } from '../fixtures/must.js';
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
  type LimitSpec,
} from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount, show } from '../fixtures/usage.js';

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

/**
 * Spends 500 at `spentAt` under a 500 limit of `window`, then probes the last instant of the
 * period (a further cap of 1 is refused) and the first instant of the next (a cap of 500 is
 * admitted): periods are half-open.
 */
async function probePeriod(
  limit: Pick<LimitSpec, 'window' | 'durationMinutes'>,
  spentAt: string,
  lastInPeriod: string,
  firstOfNext: string,
): Promise<void> {
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  const set = await setScoped(t.owner, {
    accountId,
    amountMicrousd: 500n,
    ...limit,
  });
  assert.equal(set.status, 'set', show(set));
  await spend(t.db, accountId, ROUTE, 500n, at(spentAt));
  assert.deepEqual(
    await open(t.db, opening(accountId, [alloc(ROUTE, 1n)]), at(lastInPeriod)),
    { status: 'denied', reason: 'account_limit_exceeded' },
    `${show(limit)} at ${lastInPeriod}`,
  );
  const next = await open(
    t.db,
    opening(accountId, [alloc(ROUTE, 500n)]),
    at(firstOfNext),
  );
  assert.equal(next.status, 'opened', `${show(limit)} at ${firstOfNext}`);
}

test('USG-5 a day, week or month is the calendar period of the admission time in Europe/Vilnius, half-open, weeks from Monday', async () => {
  // Midnight in Vilnius is 21:00Z in summer (UTC+3) and 22:00Z in winter (UTC+2).
  await probePeriod(
    { window: 'day' },
    '2026-06-14T10:00:00Z',
    '2026-06-14T20:59:59.999Z',
    '2026-06-14T21:00:00.000Z',
  );
  // The day of the spring clock change (2026-03-29) has 23 hours.
  await probePeriod(
    { window: 'day' },
    '2026-03-29T10:00:00Z',
    '2026-03-29T20:59:59.999Z',
    '2026-03-29T21:00:00.000Z',
  );
  await probePeriod(
    { window: 'day' },
    '2026-03-28T23:00:00Z',
    '2026-03-29T20:59:59.999Z',
    '2026-03-29T21:00:00.000Z',
  );
  // Monday 2026-06-08 to Sunday 2026-06-14 is one week; Monday 2026-06-15 starts the next.
  await probePeriod(
    { window: 'week' },
    '2026-06-08T10:00:00Z',
    '2026-06-14T20:59:59.999Z',
    '2026-06-14T21:00:00.000Z',
  );
  await probePeriod(
    { window: 'month' },
    '2026-06-01T09:00:00Z',
    '2026-06-30T20:59:59.999Z',
    '2026-06-30T21:00:00.000Z',
  );
});

test('USG-5 the autumn clock change day has 25 hours, and the weeks around both clock changes stay Monday to Sunday in Vilnius', async () => {
  // Vilnius midnight is 21:00Z until 2026-10-25 03:00 local (UTC+3) and 22:00Z after (UTC+2).
  await probePeriod(
    { window: 'day' },
    '2026-10-25T10:00:00Z',
    '2026-10-25T21:59:59.999Z',
    '2026-10-25T22:00:00.000Z',
  );
  await probePeriod(
    { window: 'day' },
    '2026-10-24T21:00:00Z',
    '2026-10-25T21:59:59.999Z',
    '2026-10-25T22:00:00.000Z',
  );
  // The week of Monday 2026-03-23 ends at Vilnius midnight of Monday 2026-03-30 (21:00Z the day before).
  await probePeriod(
    { window: 'week' },
    '2026-03-23T10:00:00Z',
    '2026-03-29T20:59:59.999Z',
    '2026-03-29T21:00:00.000Z',
  );
  // The week of Monday 2026-10-19 ends at Vilnius midnight of Monday 2026-10-26 (22:00Z the day before).
  await probePeriod(
    { window: 'week' },
    '2026-10-19T10:00:00Z',
    '2026-10-25T21:59:59.999Z',
    '2026-10-25T22:00:00.000Z',
  );
  // A month ends at the Vilnius midnight of its first day: February to March, and December to January.
  await probePeriod(
    { window: 'month' },
    '2026-02-10T10:00:00Z',
    '2026-02-28T21:59:59.999Z',
    '2026-02-28T22:00:00.000Z',
  );
  await probePeriod(
    { window: 'month' },
    '2026-12-10T10:00:00Z',
    '2026-12-31T21:59:59.999Z',
    '2026-12-31T22:00:00.000Z',
  );
});

interface WindowRow {
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly settled: string;
}

test('USG-64 an elapsed window starts at the first admission while none is current, windows never overlap, and a settled cost goes to the window its operation was counted in', async () => {
  const { userId, accountId } = await fundedAccount(t, { account: 5_000n });
  const set = await setScoped(t.owner, {
    accountId,
    window: 'elapsed',
    durationMinutes: 300,
    amountMicrousd: 1_000n,
  });
  assert.equal(set.status, 'set', show(set));
  const limitId = must(
    (
      await rows<{ id: string }>(
        t.admin,
        `select id from usage_limit where account_id = $1 and "window" = 'elapsed'`,
        [accountId],
      )
    )[0],
  ).id;
  const windows = () =>
    rows<WindowRow>(
      t.admin,
      'select starts_at, ends_at, settled_microusd::text as settled from usage_limit_window where limit_id = $1 order by starts_at',
      [limitId],
    );
  const t0 = at('2026-06-14T10:00:00Z');

  // A refusal, checkHeadroom and a read start no window.
  assert.deepEqual(
    await open(t.db, opening(accountId, [alloc(ROUTE, 6_000n)]), t0),
    { status: 'denied', reason: 'account_limit_exceeded' },
  );
  assert.equal(
    (
      await financeAt(
        t.db,
        'checkHeadroomAt',
        { accountId, mode: 'scripted', allocations: [alloc(ROUTE, 100n)] },
        t0,
      )
    ).status,
    'ok',
  );
  await operation(entries.administration, 'readAccountUsage')(t.db, {
    userId,
    mode: 'scripted',
  });
  assert.deepEqual(await windows(), []);

  // The first admission opens [t0, t0 + 300 min); a later one inside it joins it.
  const shared = {
    taskKey: 'task/first',
    deadline: '2030-01-01T00:00:00.000Z',
  };
  const first = await openBoundTo(
    t.db,
    accountId,
    [alloc(ROUTE, 400n)],
    shared,
    t0,
  );
  await openBoundTo(t.db, accountId, [alloc(ROUTE, 300n)], {}, later(t0, 299));
  let current = await windows();
  assert.equal(current.length, 1);
  const firstWindow = must(current[0]);
  assert.equal(firstWindow.starts_at.getTime(), t0.getTime());
  assert.equal(firstWindow.ends_at.getTime(), later(t0, 300).getTime());

  // The replay of an existing operation starts nothing.
  const replay = await open(
    t.db,
    opening(accountId, [alloc(ROUTE, 400n)], shared),
    later(t0, 14_400),
  );
  assert.equal(replay.status, 'existing');
  assert.equal((await windows()).length, 1);

  // At the end of the window (half-open) the next admission starts a window at its own time.
  await openBoundTo(t.db, accountId, [alloc(ROUTE, 100n)], {}, later(t0, 300));
  assert.equal((await windows()).length, 2);
  // Days of inactivity create nothing; the next admission starts a window at its own time.
  await openBoundTo(
    t.db,
    accountId,
    [alloc(ROUTE, 100n)],
    {},
    later(t0, 14_400),
  );
  current = await windows();
  assert.deepEqual(
    current.map((w) => w.starts_at.getTime()),
    [0, 300, 14_400].map((minutes) => later(t0, minutes).getTime()),
  );
  for (const [i, window] of current.entries()) {
    const next = current[i + 1];
    assert.ok(next === undefined || window.ends_at <= next.starts_at);
  }

  // The first operation's cost goes to its own window, though it settles in the last one.
  const attemptId = await authorizeRoute(t.db, first, ROUTE, 400n);
  assert.equal(
    (await settleCost(t.db, attemptId, usd(400n))).status,
    'settled',
  );
  assert.deepEqual(
    (await windows()).map((w) => w.settled),
    ['400', '0', '0'],
  );
  assert.equal(
    (
      await rows<{ n: string }>(
        t.admin,
        'select count(*)::text as n from usage_operation_window where limit_id = $1',
        [limitId],
      )
    )[0]?.n,
    '4',
    'every admitted operation records the window it was counted in',
  );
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
  const t0 = at('2026-06-14T10:00:00Z');
  const first = await openBoundTo(
    t.db,
    accountId,
    [alloc(ROUTE, 600n)],
    {},
    t0,
  );
  // The first window has ended, but its hold still counts: 600 held leaves 400.
  assert.deepEqual(
    await open(t.db, opening(accountId, [alloc(ROUTE, 600n)]), later(t0, 61)),
    { status: 'denied', reason: 'account_limit_exceeded' },
  );
  assert.equal(
    (await open(t.db, opening(accountId, [alloc(ROUTE, 400n)]), later(t0, 61)))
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
    (await open(t.db, opening(accountId, [alloc(ROUTE, 600n)]), later(t0, 62)))
      .status,
    'opened',
  );
});

test('USG-6 a calendar limit counts the settled cost admitted in its current period, and a hold stays counted when its period ends', async () => {
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  assert.equal(
    (
      await setScoped(t.owner, {
        accountId,
        window: 'day',
        amountMicrousd: 1_000n,
      })
    ).status,
    'set',
  );
  await spend(t.db, accountId, ROUTE, 600n, at('2026-06-14T10:00:00Z'));
  // The next day counts none of the 600 settled yesterday.
  assert.equal(
    (
      await open(
        t.db,
        opening(accountId, [alloc(ROUTE, 1_000n)]),
        at('2026-06-15T10:00:00Z'),
      )
    ).status,
    'opened',
  );
  // That hold counts on every later day.
  assert.deepEqual(
    await open(
      t.db,
      opening(accountId, [alloc(ROUTE, 1n)]),
      at('2026-06-16T10:00:00Z'),
    ),
    { status: 'denied', reason: 'account_limit_exceeded' },
  );
});
