// Specification: what a limit counts (USG-5, USG-6), whether a change of one is made (USG-4,
// USG-61, USG-67) and whether allocations fit all of them (USG-8 to USG-10, USG-62), decided from
// plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LIMIT_ACCOUNT as ACCOUNT,
  limitRow,
} from '../../../test/fixtures/limit-row.js';
import { buildScopeKey } from '../meters/meter.rules.js';
import {
  admissionRefusal,
  applicableLimits,
  countLimit,
  limitChangeRefusal,
  replayedLimitChange,
  type CountFacts,
  type CountedLimit,
  type Limit,
  type LimitChange,
} from './limit.rules.js';

const METER = '00000000-0000-4000-8000-000000000003';

const limit = limitRow;
const LIMIT = limit().id;

const everything = buildScopeKey({ source: null, provider: null, item: null });

const PERIODS = {
  day: { start: 'day-start', end: 'day-end' },
  week: { start: 'week-start', end: 'week-end' },
  month: { start: 'month-start', end: 'month-end' },
};

/** 300 settled for ever, 50 held now; 10, 20 and 30 settled this day, week and month. */
const countFacts = (values: Partial<CountFacts> = {}): CountFacts => ({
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

const figures = (row: Limit, read: CountFacts) => {
  const counted = countLimit(row, read);
  return {
    settled: counted.settledMicrousd,
    held: counted.heldMicrousd,
    counted: counted.countedMicrousd,
    remaining: counted.remainingMicrousd,
    period: [counted.periodStart, counted.periodEnd],
  };
};

test('USG-6 a lifetime limit counts everything settled and held, and never resets', () => {
  assert.deepEqual(figures(limit(), countFacts()), {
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
    assert.deepEqual(figures(limit({ window }), countFacts()), {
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
    countFacts({ windows: new Map([[LIMIT, { ...newest, current }]]) });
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
    figures(elapsed, countFacts()),
    none,
    'no window was ever opened',
  );
  assert.deepEqual(countLimit(elapsed, within(false)).newestWindow, {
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
    assert.deepEqual(figures(other, countFacts()), {
      ...untouched,
      period: [null, null],
    });
  }
  assert.deepEqual(
    figures(limit({ window: 'day' }), countFacts({ meters: new Map() })),
    { ...untouched, period: ['day-start', 'day-end'] },
  );
});

test('USG-6 more held than the amount leaves a negative remainder, never a clamped one', () => {
  assert.equal(
    figures(limit({ amountMicrousd: 100n }), countFacts()).remaining,
    -250n,
  );
});

test('USG-5 a calendar limit is never counted without the calendar', () => {
  assert.throws(
    () =>
      countLimit(limit({ window: 'day' }), countFacts({ calendar: undefined })),
    /the calendar was not read/,
  );
});

const scope = { source: 'llm', provider: 'openrouter', item: 'model-a' };

const change: LimitChange = {
  kind: 'set',
  changeId: 'change',
  mode: 'scripted',
  accountId: ACCOUNT,
  scope,
  window: 'elapsed',
  durationMinutes: 300,
  amountMicrousd: 5_000n,
  expectedVersion: 1,
  operatorId: 'operator',
  reason: 'why',
};

const recorded = {
  limit: {
    mode: 'scripted',
    accountId: ACCOUNT,
    ...scope,
    window: 'elapsed',
    durationMinutes: 300,
  },
  change: {
    kind: 'set',
    amountMicrousd: 5_000n,
    version: 2,
    operatorId: 'operator',
    reason: 'why',
  },
} as const;

test('USG-4 USG-61 a repeated change identity answers with the version it gave', () => {
  assert.equal(replayedLimitChange(undefined, change), undefined);
  assert.deepEqual(replayedLimitChange(recorded, change), {
    status: 'existing',
    version: 2,
  });
  const first = { ...recorded, change: { ...recorded.change, version: 1 } };
  assert.deepEqual(
    replayedLimitChange(first, { ...change, expectedVersion: null }),
    { status: 'existing', version: 1 },
  );
});

test('USG-4 USG-61 a repeated change identity with any other input conflicts', () => {
  for (const other of [
    { kind: 'retire' },
    { mode: 'live' },
    { accountId: null },
    { scope: { ...scope, source: 'image' } },
    { scope: { ...scope, provider: 'fal' } },
    { scope: { ...scope, item: null } },
    { window: 'day' },
    { durationMinutes: 60 },
    { amountMicrousd: 5_001n },
    { expectedVersion: 2 },
    { expectedVersion: null },
    { operatorId: 'another' },
    { reason: 'another' },
  ] as const) {
    assert.deepEqual(
      replayedLimitChange(recorded, { ...change, ...other }),
      { status: 'conflict' },
      Object.keys(other).join(),
    );
  }
});

const RETIRED = '2026-12-22T10:00:00.000Z';
const current = { version: 1, retiredAt: null };
const facts = { payerExists: true, current, activeLimits: 1 };
const creating = { ...change, expectedVersion: null };

test('USG-4 a limit changes only against its current version, or none before it exists', () => {
  assert.equal(limitChangeRefusal(change, facts), undefined);
  const absent = { ...facts, current: undefined };
  assert.equal(limitChangeRefusal(creating, absent), undefined);
  for (const [stale, of] of [
    [creating, facts],
    [{ ...change, expectedVersion: 2 }, facts],
    [change, absent],
  ] as const) {
    assert.equal(limitChangeRefusal(stale, of), 'version_mismatch');
  }
  assert.equal(
    limitChangeRefusal(creating, { ...facts, payerExists: false }),
    'account_missing',
  );
});

test('USG-61 a retired limit is set again by its version and is not retired twice', () => {
  const retired = { ...facts, current: { version: 1, retiredAt: RETIRED } };
  const retire = { ...change, kind: 'retire', amountMicrousd: null } as const;
  assert.equal(limitChangeRefusal(change, retired), undefined);
  assert.equal(limitChangeRefusal(retire, facts), undefined);
  assert.equal(limitChangeRefusal(retire, retired), 'version_mismatch');
});

test('USG-67 one more active limit than 32 is refused; changing or retiring one of them is not', () => {
  const full = { ...facts, activeLimits: 32 };
  const absent = { ...full, current: undefined };
  const retired = { ...full, current: { version: 1, retiredAt: RETIRED } };
  assert.equal(limitChangeRefusal(creating, absent), 'limit_bound');
  assert.equal(limitChangeRefusal(change, retired), 'limit_bound');
  assert.equal(
    limitChangeRefusal(creating, { ...absent, activeLimits: 31 }),
    undefined,
  );
  assert.equal(limitChangeRefusal(change, full), undefined);
  assert.equal(
    limitChangeRefusal(
      { ...change, kind: 'retire', amountMicrousd: null },
      full,
    ),
    undefined,
  );
});

const TEXT = { source: 'llm', provider: 'openrouter', item: 'model-a' };
const LARGE = { ...TEXT, item: 'model-b' };
const IMAGE = { source: 'image', provider: 'openrouter', item: 'image-a' };
const alloc = (route: typeof TEXT, maxMicrousd: bigint) => ({
  ...route,
  maxMicrousd,
});

const counted = (
  limit: ReturnType<typeof limitRow>,
  remainingMicrousd: bigint,
  newestWindow: CountedLimit['newestWindow'] = null,
): CountedLimit => ({
  limit,
  settledMicrousd: 0n,
  heldMicrousd: 0n,
  countedMicrousd: 0n,
  remainingMicrousd,
  periodStart: null,
  periodEnd: null,
  newestWindow,
});

const allowance = limitRow();

/** The refusal of 400 for each of two text models and 300 for images, given each limit's room. */
const refusalOf = (
  room: readonly (readonly [Parameters<typeof limitRow>[0], bigint])[],
) => {
  const limits = room.map(([values, left]) => counted(limitRow(values), left));
  return admissionRefusal({
    activeLimits: limits.map(({ limit }) => limit),
    counted: limits,
    allocations: [alloc(TEXT, 400n), alloc(LARGE, 400n), alloc(IMAGE, 300n)],
  });
};

test('USG-10 without an allowance nothing opens, whatever other limits there are', () => {
  const ample = 1_000_000n;
  assert.equal(refusalOf([[{}, ample]]), undefined);
  // A used up limit of a route the operation does not ask for refuses nothing.
  assert.equal(
    refusalOf([
      [{}, ample],
      [{ source: 'voice' }, 0n],
    ]),
    undefined,
  );
  for (const other of [
    { accountId: null },
    { window: 'month' },
    { source: 'llm' },
    { provider: 'openrouter' },
    TEXT,
  ] as const) {
    assert.equal(refusalOf([[other, ample]]), 'account_limit_exceeded');
  }
  assert.equal(refusalOf([]), 'account_limit_exceeded');
});

test('USG-9 allocations that share a scope add up against its limit', () => {
  for (const [scope, demanded] of [
    [{}, 1_100n],
    [{ source: 'llm' }, 800n],
    [{ provider: 'openrouter' }, 1_100n],
    [{ source: 'llm', provider: 'openrouter' }, 800n],
    [LARGE, 400n],
  ] as const) {
    const limit = { ...scope, window: 'day' } as const;
    const ask = (room: bigint) =>
      refusalOf([
        [{}, 1_100n],
        [limit, room],
      ]);
    assert.equal(ask(demanded), undefined);
    assert.equal(ask(demanded - 1n), 'account_limit_exceeded');
  }
});

test('USG-10 the account’s limits refuse before the platform’s', () => {
  const platform = { accountId: null } as const;
  const ask = (account: bigint, room: bigint) =>
    refusalOf([
      [platform, room],
      [{}, account],
    ]);
  assert.equal(ask(1_100n, 1_100n), undefined);
  assert.equal(ask(1_100n, 1_099n), 'platform_limit_exceeded');
  assert.equal(ask(1_099n, 1_099n), 'account_limit_exceeded');
});

test('USG-8 a limit lowered below what it counts refuses the smallest opening', () => {
  const refusal = admissionRefusal({
    activeLimits: [allowance],
    counted: [counted(allowance, -500n)],
    allocations: [alloc(TEXT, 1n)],
  });
  assert.equal(refusal, 'account_limit_exceeded');
});

test('USG-62 the limits of exactly the five scopes of a route apply to it', () => {
  const applies = [
    {},
    { source: 'llm' },
    { provider: 'openrouter' },
    { source: 'llm', provider: 'openrouter' },
    TEXT,
  ].map(limitRow);
  const others = [
    { source: 'image' },
    { provider: 'fal' },
    { source: 'image', provider: 'openrouter' },
    LARGE,
    { ...TEXT, provider: 'fal' },
  ].map(limitRow);
  assert.deepEqual(
    applicableLimits([...others, ...applies], [alloc(TEXT, 1n)]),
    applies,
  );
});
