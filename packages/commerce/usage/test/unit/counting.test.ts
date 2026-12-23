// What a limit counts, decided from the figures already read (USG-5, USG-6), and which figures
// an admission reads. That the SQL finds the right rows is the integration tests'.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { AccountRepository } from '../../src/accounts/account.repository.js';
import { LimitRepository } from '../../src/limits/limit.repository.js';
import {
  countOne,
  type Basis,
  type Limit,
} from '../../src/limits/limit.rules.js';
import { MeterRepository } from '../../src/meters/meter.repository.js';
import { LimitService } from '../../src/limits/limit.service.js';
import { DatabaseClockRepository } from '../../src/finance/database-clock.repository.js';
import { readAccountUsage } from '../fixtures/administration.js';
import { buildScopeKey } from '../../src/meters/meter.rules.js';
import { LIMIT_ACCOUNT as ACCOUNT, limitRow } from '../fixtures/limit-row.js';

const clock = new DatabaseClockRepository();

/** The service whose active limits are exactly `active`; everything else is read from the database. */
const counting = (active: Limit[]) =>
  new LimitService(
    Object.assign(new LimitRepository(), {
      readActiveLimits: () => Promise.resolve(active),
    }),
    new MeterRepository(),
    new AccountRepository(),
    clock,
  );

const METER = '00000000-0000-4000-8000-000000000003';
const AT = '2026-12-22T10:00:00.000000Z';

const limit = limitRow;
const LIMIT = limit().id;

const everything = buildScopeKey({ source: null, provider: null, item: null });
const PERIODS = {
  day: { start: 'day-start', end: 'day-end' },
  week: { start: 'week-start', end: 'week-end' },
  month: { start: 'month-start', end: 'month-end' },
};

/** 300 settled for ever, 50 held now; 10, 20 and 30 settled this day, week and month. */
const basis = (values: Partial<Basis> = {}): Basis => ({
  meters: new Map([
    [`${ACCOUNT}|${everything}`, { id: METER, settled: 300n, held: 50n }],
  ]),
  calendar: {
    day: '2026-12-22',
    weekStart: '2026-12-21',
    monthStart: '2026-12-01',
    periods: PERIODS,
  },
  sums: new Map([[METER, { day: 10n, week: 20n, month: 30n }]]),
  windows: new Map(),
  ...values,
});

const figures = (row: Limit, read: Basis) => {
  const counted = countOne(row, read);
  return {
    settled: counted.settledMicrousd,
    held: counted.heldMicrousd,
    counted: counted.countedMicrousd,
    remaining: counted.remainingMicrousd,
    period: [counted.periodStart, counted.periodEnd],
  };
};

test('USG-6 a lifetime limit counts everything settled and held, and never resets', () => {
  assert.deepEqual(figures(limit(), basis()), {
    settled: 300n,
    held: 50n,
    counted: 350n,
    remaining: 650n,
    period: [null, null],
  });
});

for (const [window, settled] of [
  ['day', 10n],
  ['week', 20n],
  ['month', 30n],
] as const) {
  test(`USG-5 USG-6 a ${window} limit counts what this ${window} settled, plus everything held`, () => {
    assert.deepEqual(figures(limit({ window }), basis()), {
      settled,
      held: 50n,
      counted: settled + 50n,
      remaining: 950n - settled,
      period: [PERIODS[window].start, PERIODS[window].end],
    });
  });
}

test('USG-6 an elapsed limit counts its newest window only while that is current, and holds always', () => {
  const elapsed = limit({ window: 'elapsed', durationMinutes: 60 });
  const newest = { startsAt: 's', endsAt: 'e', settledMicrousd: 70n };
  const within = (current: boolean) =>
    basis({ windows: new Map([[LIMIT, { ...newest, current }]]) });
  assert.deepEqual(figures(elapsed, within(true)), {
    settled: 70n,
    held: 50n,
    counted: 120n,
    remaining: 880n,
    period: ['s', 'e'],
  });
  const none = {
    settled: 0n,
    held: 50n,
    counted: 50n,
    remaining: 950n,
    period: [null, null],
  };
  assert.deepEqual(figures(elapsed, within(false)), none);
  assert.deepEqual(
    figures(elapsed, basis()),
    none,
    'no window was ever opened',
  );
  assert.deepEqual(countOne(elapsed, within(false)).newestWindow, {
    ...newest,
    current: false,
  });
});

test('USG-6 a scope or payer that spent nothing leaves the whole amount', () => {
  const untouched = { settled: 0n, held: 0n, counted: 0n, remaining: 1_000n };
  for (const other of [
    limit({ source: 'openrouter' }),
    limit({ accountId: null }),
  ]) {
    assert.deepEqual(figures(other, basis()), {
      ...untouched,
      period: [null, null],
    });
  }
  assert.deepEqual(
    figures(limit({ window: 'day' }), basis({ meters: new Map() })),
    { ...untouched, period: ['day-start', 'day-end'] },
  );
});

test('USG-6 more held than the amount leaves a negative remainder, never a clamped one', () => {
  assert.equal(
    figures(limit({ amountMicrousd: 100n }), basis()).remaining,
    -250n,
  );
});

test('USG-5 a calendar limit is never counted without the calendar', () => {
  assert.throws(
    () => countOne(limit({ window: 'day' }), basis({ calendar: undefined })),
    /the calendar was not read/,
  );
});

/** Usage's reads by their table, each asked for this account, meter or limit; `asked` lists them. */
function reads() {
  const asked: string[] = [];
  const read = (
    statement: string,
    values: readonly unknown[],
    row: Record<string, unknown>,
  ): ExpectedStatement => ({
    statement,
    values,
    optional: true,
    answer: () => {
      asked.push(statement);
      return [row];
    },
  });
  const { db } = scriptedDatabase([
    read('from usage_meter where', ['live', ACCOUNT, everything], {
      id: METER,
      account_id: ACCOUNT,
      scope_key: everything,
      settled: '300',
      held: '50',
    }),
    read('from usage_meter_day', [METER], {
      meter_id: METER,
      day_total: '10',
      week_total: '20',
      month_total: '30',
    }),
    read('from usage_limit_window', [LIMIT, AT], {
      limit_id: LIMIT,
      starts_at: 's',
      ends_at: 'e',
      settled: '70',
      current: true,
    }),
    read('date_trunc', [AT], {
      day: '2026-12-22',
      week_start: '2026-12-21',
      month_start: '2026-12-01',
      day_start: 'day-start',
      day_end: 'day-end',
      week_begin: 'week-start',
      week_end: 'week-end',
      month_begin: 'month-start',
      month_end: 'month-end',
    }),
  ]);
  return { db, asked };
}

const live = { mode: 'live', accountId: ACCOUNT, at: AT } as const;

test('USG-6 USG-63 each limit is counted from what its own window needs, and nothing else is read', async () => {
  const counts = async (...limits: Limit[]) => {
    const { db, asked } = reads();
    const counted = await counting(limits).countActiveLimits(db, live);
    return { counted: counted.map((c) => c.countedMicrousd), asked };
  };
  const day = limit({ window: 'day' });
  const elapsed = limit({ window: 'elapsed', durationMinutes: 60 });
  assert.deepEqual(await counts(), { counted: [], asked: [] });
  assert.deepEqual(await counts(limit()), {
    counted: [350n],
    asked: ['from usage_meter where'],
  });
  assert.deepEqual(await counts(day), {
    counted: [60n],
    asked: ['from usage_meter where', 'date_trunc', 'from usage_meter_day'],
  });
  assert.deepEqual(await counts(limit(), day, elapsed), {
    counted: [350n, 60n, 120n],
    asked: [
      'from usage_meter where',
      'date_trunc',
      'from usage_meter_day',
      'from usage_limit_window',
    ],
  });
});

test('USG-63 no admission goes on without the database’s time', async () => {
  await assert.rejects(
    clock.readTime(scriptedDatabase([{ statement: 'clock_timestamp()' }]).db),
    /the clock was not read/,
  );
});

test('USG-36 a user without an account reads as having none, and no limit is counted', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "usage_account" where "usage_account"."user_id" = $1',
      values: ['user-1'],
    },
  ]);
  assert.deepEqual(
    await readAccountUsage(db, { userId: 'user-1', mode: 'live' }),
    { status: 'account_missing' },
  );
});

test('USG-36 without an account only the platform’s limits are asked for', async () => {
  const asked = async (accountId: string | null) => {
    const { db, statements } = scriptedDatabase([
      { statement: 'from "usage_limit"', values: ['live'] },
    ]);
    await new LimitRepository().readActiveLimits(db, 'live', accountId);
    const [statement] = statements;
    assert.ok(statement);
    return {
      platform: statement.text.includes('"account_id" is null'),
      values: statement.values,
    };
  };
  assert.deepEqual(await asked(null), { platform: true, values: ['live'] });
  assert.deepEqual(await asked(ACCOUNT), {
    platform: true,
    values: ['live', ACCOUNT],
  });
});
