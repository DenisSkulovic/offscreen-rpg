import { expect, test } from 'vitest';
import {
  DEMAND,
  LARGE,
  makeAllocation,
  makeCounted,
  makeCountFacts,
  makeLimitChange,
  makeRecordedChange,
  makeWindow,
  SCOPE,
} from '../../../test/fixtures/limit-facts.js';
import { limitRow } from '../../../test/fixtures/limit-row.js';
import {
  admissionRefusal,
  applicableLimits,
  countLimit,
  limitChangeRefusal,
  replayedLimitChange,
} from './limit.rules.js';

const ELAPSED = limitRow({ window: 'elapsed', durationMinutes: 60 });
const RETIRED = { version: 1, retiredAt: '2026-12-22T10:00:00.000Z' };
const RETIREMENT = { kind: 'retire', amountMicrousd: null } as const;
const ACTIVE = {
  payerExists: true,
  current: { version: 1, retiredAt: null },
  activeLimits: 1,
};

type Room = Parameters<typeof makeCounted>;

/** The refusal of the demand for two text models and images, given each limit's room. */
function refusalOf(...rooms: readonly Room[]) {
  const counted = rooms.map(([limit, room]) => makeCounted(limit, room));
  return admissionRefusal({
    activeLimits: counted.map(({ limit }) => limit),
    counted,
    allocations: DEMAND,
  });
}

test('USG-6 USG-100 USG-108 a lifetime limit counts everything settled and held, in no period', () => {
  const limit = limitRow();

  expect(countLimit(limit, makeCountFacts())).toStrictEqual({
    limit,
    settledMicrousd: 300n,
    heldMicrousd: 50n,
    countedMicrousd: 350n,
    remainingMicrousd: 650n,
    periodStart: null,
    periodEnd: null,
    newestWindow: undefined,
  });
});

test.each([
  { window: 'day', settled: 10n, counted: 60n, remaining: 940n },
  { window: 'week', settled: 20n, counted: 70n, remaining: 930n },
  { window: 'month', settled: 30n, counted: 80n, remaining: 920n },
] as const)(
  'USG-5 USG-6 USG-108 USG-109 a $window limit counts what this $window settled, plus everything held',
  ({ window, settled, counted, remaining }) => {
    const limit = limitRow({ window });

    expect(countLimit(limit, makeCountFacts())).toStrictEqual({
      limit,
      settledMicrousd: settled,
      heldMicrousd: 50n,
      countedMicrousd: counted,
      remainingMicrousd: remaining,
      periodStart: `${window}-start`,
      periodEnd: `${window}-end`,
      newestWindow: undefined,
    });
  },
);

test('USG-6 USG-108 an elapsed limit counts what its current window settled, plus everything held', () => {
  const newestWindow = makeWindow();
  const facts = makeCountFacts({
    windows: new Map([[ELAPSED.id, newestWindow]]),
  });

  expect(countLimit(ELAPSED, facts)).toStrictEqual({
    limit: ELAPSED,
    settledMicrousd: 70n,
    heldMicrousd: 50n,
    countedMicrousd: 120n,
    remainingMicrousd: 880n,
    periodStart: 'window-start',
    periodEnd: 'window-end',
    newestWindow,
  });
});

test.each([
  { when: 'has ended', newestWindow: makeWindow({ current: false }) },
  { when: 'was never opened', newestWindow: undefined },
])(
  'USG-6 USG-108 USG-109 an elapsed limit whose window $when counts only what is held, in no period',
  ({ newestWindow }) => {
    const windows = new Map(
      newestWindow === undefined ? [] : [[ELAPSED.id, newestWindow]],
    );

    expect(countLimit(ELAPSED, makeCountFacts({ windows }))).toStrictEqual({
      ...makeCounted(ELAPSED, 950n),
      heldMicrousd: 50n,
      countedMicrousd: 50n,
      newestWindow,
    });
  },
);

test.each([
  { of: 'scope', values: { source: 'openrouter' } },
  { of: 'payer', values: { accountId: null } },
])(
  'USG-6 the limit of another $of counts nothing of the account’s spending',
  ({ values }) => {
    const counted = countLimit(limitRow(values), makeCountFacts());

    expect(counted).toStrictEqual(makeCounted(values, 1000n));
  },
);

test('USG-6 a calendar limit on which nothing was ever spent has its period and its whole amount', () => {
  const day = limitRow({ window: 'day' });

  const counted = countLimit(day, makeCountFacts({ meters: new Map() }));

  expect(counted).toStrictEqual({
    ...makeCounted(day, 1000n),
    periodStart: 'day-start',
    periodEnd: 'day-end',
  });
});

test('USG-216 a limit below what it counts has a negative remainder', () => {
  const limit = limitRow({ amountMicrousd: 100n });

  const { remainingMicrousd } = countLimit(limit, makeCountFacts());

  expect(remainingMicrousd).toBe(-250n);
});

test('USG-5 a calendar limit is never counted without the calendar', () => {
  const facts = makeCountFacts({ calendar: undefined });

  expect(() => countLimit(limitRow({ window: 'day' }), facts)).toThrow(
    'the calendar was not read',
  );
});

test('USG-4 a change identity never used has no earlier answer', () => {
  expect(replayedLimitChange(undefined, makeLimitChange())).toBeUndefined();
});

test.each([
  { of: 'a later', version: 2, expectedVersion: 1 },
  { of: 'the first', version: 1, expectedVersion: null },
])(
  'USG-88 USG-261 a repeat of $of change answers with the version it gave',
  ({ version, expectedVersion }) => {
    const replay = replayedLimitChange(
      makeRecordedChange({ version }),
      makeLimitChange({ expectedVersion }),
    );

    expect(replay).toStrictEqual({ kind: 'existing', version });
  },
);

test('USG-88 USG-93 a repeated retirement answers with the version it gave', () => {
  const replay = replayedLimitChange(
    makeRecordedChange(RETIREMENT),
    makeLimitChange(RETIREMENT),
  );

  expect(replay).toStrictEqual({ kind: 'existing', version: 2 });
});

test.each([
  { field: 'kind', change: { kind: 'retire' } },
  { field: 'mode', change: { mode: 'live' } },
  { field: 'payer', change: { accountId: null } },
  { field: 'source', change: { scope: { ...SCOPE, source: 'image' } } },
  { field: 'provider', change: { scope: { ...SCOPE, provider: 'fal' } } },
  { field: 'item', change: { scope: { ...SCOPE, item: null } } },
  { field: 'window', change: { window: 'day' } },
  { field: 'duration', change: { durationMinutes: 60 } },
  { field: 'amount', change: { amountMicrousd: 5001n } },
  { field: 'version (2)', change: { expectedVersion: 2 } },
  { field: 'version (none)', change: { expectedVersion: null } },
  { field: 'operator', change: { operatorId: 'another' } },
  { field: 'reason', change: { reason: 'another' } },
] as const)(
  'USG-85 USG-89 USG-93 a recorded change identity with another $field is a conflict',
  ({ change }) => {
    const replay = replayedLimitChange(
      makeRecordedChange(),
      makeLimitChange(change),
    );

    expect(replay).toStrictEqual({ kind: 'conflict' });
  },
);

test.each([
  {
    of: 'an active limit by its version',
    expected: 1,
    current: ACTIVE.current,
  },
  { of: 'a limit that does not exist yet', expected: null, current: undefined },
])('USG-4 setting $of is accepted', ({ expected, current }) => {
  const change = makeLimitChange({ expectedVersion: expected });

  expect(limitChangeRefusal(change, { ...ACTIVE, current })).toBeUndefined();
});

test.each([
  { names: 'none, of a limit that exists', expected: null, exists: true },
  { names: 'a later one', expected: 2, exists: true },
  { names: 'one, of no limit', expected: 1, exists: false },
])(
  'USG-87 USG-93 a change is refused when the version it names is $names',
  ({ expected, exists }) => {
    const facts = { ...ACTIVE, current: exists ? ACTIVE.current : undefined };
    const named = { expectedVersion: expected };

    const set = limitChangeRefusal(makeLimitChange(named), facts);
    const retired = limitChangeRefusal(
      makeLimitChange({ ...RETIREMENT, ...named }),
      facts,
    );

    expect(set).toBe('version_mismatch');
    expect(retired).toBe('version_mismatch');
  },
);

test('USG-90 USG-93 a change for an account that does not exist is refused', () => {
  const facts = { ...ACTIVE, payerExists: false };

  const set = makeLimitChange({ expectedVersion: null });
  const retirement = makeLimitChange(RETIREMENT);

  expect(limitChangeRefusal(set, facts)).toBe('account_missing');
  expect(limitChangeRefusal(retirement, facts)).toBe('account_missing');
});

test('USG-61 USG-97 a retired limit is set again by its version and is not retired twice', () => {
  const retired = { ...ACTIVE, current: RETIRED };
  const retirement = makeLimitChange(RETIREMENT);

  expect(limitChangeRefusal(makeLimitChange(), retired)).toBeUndefined();
  expect(limitChangeRefusal(retirement, ACTIVE)).toBeUndefined();
  expect(limitChangeRefusal(retirement, retired)).toBe('version_mismatch');
});

test.each([
  { of: 'a new limit', expected: null, current: undefined },
  {
    of: 'a retired limit',
    expected: 1,
    current: RETIRED,
  },
])(
  'USG-67 setting $of is accepted as the 32nd active one and refused as the 33rd',
  ({ expected, current }) => {
    const change = makeLimitChange({ expectedVersion: expected });
    const facts = { payerExists: true, current };

    const last = limitChangeRefusal(change, { ...facts, activeLimits: 31 });
    const over = limitChangeRefusal(change, { ...facts, activeLimits: 32 });

    expect(last).toBeUndefined();
    expect(over).toBe('limit_bound');
  },
);

test.each([
  { action: 'setting', change: makeLimitChange() },
  { action: 'retiring', change: makeLimitChange(RETIREMENT) },
])('USG-67 $action one of 32 active limits is accepted', ({ change }) => {
  const full = { ...ACTIVE, activeLimits: 32 };

  expect(limitChangeRefusal(change, full)).toBeUndefined();
});

test('USG-117 an allowance with room admits, with no other limit', () => {
  expect(refusalOf([{}, 1_000_000n])).toBeUndefined();
});

test('USG-9 a used up limit of a route that is not asked for refuses nothing', () => {
  const usedUp: Room = [{ source: 'voice' }, 0n];

  expect(refusalOf([{}, 1_000_000n], usedUp)).toBeUndefined();
});

test.each([
  { limit: 'the platform’s lifetime limit', values: { accountId: null } },
  { limit: 'a month limit', values: { window: 'month' } },
  { limit: 'a source’s limit', values: { source: 'llm' } },
  { limit: 'a provider’s limit', values: { provider: 'openrouter' } },
  { limit: 'a route’s limit', values: SCOPE },
] as const)(
  'USG-10 $limit alone, however wide, is no allowance and admits nothing',
  ({ values }) => {
    expect(refusalOf([values, 1_000_000n])).toBe('account_limit_exceeded');
  },
);

test('USG-10 without any limit nothing is admitted', () => {
  expect(refusalOf()).toBe('account_limit_exceeded');
});

test.each([
  { scope: 'everything', values: {}, demand: 1100n },
  { scope: 'the source', values: { source: 'llm' }, demand: 800n },
  { scope: 'the provider', values: { provider: 'openrouter' }, demand: 1100n },
  {
    scope: 'the source and provider',
    values: { source: 'llm', provider: 'openrouter' },
    demand: 800n,
  },
  { scope: 'one route', values: LARGE, demand: 400n },
])(
  'USG-9 USG-116 USG-118 a limit of $scope has room for the allocations of its scope together, and for no less',
  ({ values, demand }) => {
    const limit = { ...values, window: 'day' } as const;

    expect(refusalOf([{}, 1100n], [limit, demand])).toBeUndefined();
    expect(refusalOf([{}, 1100n], [limit, demand - 1n])).toBe(
      'account_limit_exceeded',
    );
  },
);

test.each([
  { lacks: 'nobody', account: 1100n, platform: 1100n, refusal: undefined },
  {
    lacks: 'the platform',
    account: 1100n,
    platform: 1099n,
    refusal: 'platform_limit_exceeded',
  },
  {
    lacks: 'the account, and the platform too,',
    account: 1099n,
    platform: 1099n,
    refusal: 'account_limit_exceeded',
  },
])(
  'USG-118 USG-119 when $lacks lacks room the refusal is $refusal',
  ({ account, platform, refusal }) => {
    expect(refusalOf([{ accountId: null }, platform], [{}, account])).toBe(
      refusal,
    );
  },
);

test('USG-112 a limit below what it counts refuses the smallest opening', () => {
  const counted = [makeCounted({}, -500n)];

  const refusal = admissionRefusal({
    activeLimits: [limitRow()],
    counted,
    allocations: [makeAllocation()],
  });

  expect(refusal).toBe('account_limit_exceeded');
});

test('USG-9 USG-62 the limits of exactly the five scopes of a route apply to it', () => {
  const applying = [
    {},
    { source: 'llm' },
    { provider: 'openrouter' },
    { source: 'llm', provider: 'openrouter' },
    SCOPE,
  ].map(limitRow);
  const others = [
    { source: 'image' },
    { provider: 'fal' },
    { source: 'image', provider: 'openrouter' },
    LARGE,
    { ...SCOPE, provider: 'fal' },
  ].map(limitRow);

  const applied = applicableLimits(
    [...others, ...applying],
    [makeAllocation()],
  );

  expect(applied).toStrictEqual(applying);
});
