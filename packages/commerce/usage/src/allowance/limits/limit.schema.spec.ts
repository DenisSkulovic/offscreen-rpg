import { expect, test } from 'vitest';
import { retireLimitInput, setLimitInput } from './limit.schema.js';

const NAMED = {
  changeId: '00000000-0000-4000-8000-000000000002',
  mode: 'scripted',
  accountId: '00000000-0000-4000-8000-000000000001',
  window: 'elapsed',
  durationMinutes: 60,
  operatorId: 'operator',
  reason: 'test',
};

function makeSetting(changes: Record<string, unknown> = {}) {
  return {
    ...NAMED,
    amountMicrousd: 1_000_000n,
    expectedVersion: null,
    ...changes,
  };
}

function makeRetirement(changes: Record<string, unknown> = {}) {
  return { ...NAMED, expectedVersion: 1, ...changes };
}

test.each([
  { minutes: 59, accepted: false },
  { minutes: 60, accepted: true },
  { minutes: 300, accepted: true },
  { minutes: 527_040, accepted: true },
  { minutes: 527_041, accepted: false },
  { minutes: null, accepted: false },
])(
  'USG-268 whether a limit with an elapsed window of $minutes minutes is set or retired: $accepted',
  ({ minutes, accepted }) => {
    const duration = { durationMinutes: minutes };

    const set = setLimitInput.safeParse(makeSetting(duration));
    const retired = retireLimitInput.safeParse(makeRetirement(duration));

    expect(set.success).toBe(accepted);
    expect(retired.success).toBe(accepted);
  },
);

test('USG-102 an elapsed window that is not of whole minutes is refused', () => {
  const setting = makeSetting({ durationMinutes: 60.5 });

  expect(setLimitInput.safeParse(setting).success).toBe(false);
});

test.each([
  { window: 'lifetime' },
  { window: 'day' },
  { window: 'week' },
  { window: 'month' },
])(
  'USG-85 a $window limit of the platform is accepted without a duration alone',
  ({ window }) => {
    const limit = { window, accountId: null };

    const without = makeSetting({ ...limit, durationMinutes: null });
    const withOne = makeSetting({ ...limit, durationMinutes: 60 });

    expect(setLimitInput.safeParse(without).success).toBe(true);
    expect(setLimitInput.safeParse(withOne).success).toBe(false);
  },
);

test('USG-91 an elapsed limit of the platform is refused', () => {
  const setting = makeSetting({ accountId: null });

  expect(setLimitInput.safeParse(setting).success).toBe(false);
});

test('USG-85 a limit that names no scope is of everything', () => {
  const setting = setLimitInput.parse(makeSetting());

  expect(setting.scope).toStrictEqual({
    source: null,
    provider: null,
    item: null,
  });
});

test.each([
  { fault: 'a mode there is not', change: { mode: 'test' } },
  { fault: 'no mode', change: { mode: undefined } },
])('USG-3 a limit with $fault is refused', ({ change }) => {
  expect(setLimitInput.safeParse(makeSetting(change)).success).toBe(false);
});

test('USG-84 a limit whose scope names an item without its source is refused', () => {
  const scope = { source: null, provider: 'openrouter', item: 'model-a' };

  expect(setLimitInput.safeParse(makeSetting({ scope })).success).toBe(false);
});

test.each([
  { amount: 0n, accepted: true },
  { amount: 9_223_372_036_854_775_807n, accepted: true },
  { amount: -1n, accepted: false },
  { amount: 9_223_372_036_854_775_808n, accepted: false },
])(
  'USG-265 whether a limit may be set to $amount micro-USD: $accepted',
  ({ amount, accepted }) => {
    const setting = makeSetting({ amountMicrousd: amount });

    expect(setLimitInput.safeParse(setting).success).toBe(accepted);
  },
);

test.each([
  { fault: 'no operator', change: { operatorId: '' } },
  { fault: 'a long reason', change: { reason: 'r'.repeat(1025) } },
])(
  'USG-263 a limit change with $fault is refused, set or retired',
  ({ change }) => {
    const set = setLimitInput.safeParse(makeSetting(change));
    const retired = retireLimitInput.safeParse(makeRetirement(change));

    expect(set.success).toBe(false);
    expect(retired.success).toBe(false);
  },
);

test('USG-61 a limit is retired only by its version, never by none', () => {
  const retirement = makeRetirement({ expectedVersion: null });

  expect(retireLimitInput.safeParse(retirement).success).toBe(false);
});
