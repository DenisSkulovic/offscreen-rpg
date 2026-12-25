import { expect, test } from 'vitest';
import {
  buildMeterKey,
  buildRouteKey,
  buildScopeKey,
  describeNewPosition,
  describePosition,
  listScopes,
} from './meter.rules.js';
import type { AllocationMoney } from './meter.rules.js';

const ROUTE = { source: 'llm', provider: 'openrouter', item: 'model-a' };
const OPEN = { closed: false };
const CLOSED = { closed: true };

/** An allocation of 1,000 of which 100 is settled and 200 reserved for attempts. */
function makeMoney(changes: Partial<AllocationMoney> = {}): AllocationMoney {
  return {
    capMicrousd: 1000n,
    settledMicrousd: 100n,
    reservedMicrousd: 200n,
    ...changes,
  };
}

test('USG-62 a route belongs to exactly five scopes, widest first', () => {
  expect(listScopes(ROUTE)).toStrictEqual([
    { source: null, provider: null, item: null },
    { source: 'llm', provider: null, item: null },
    { source: null, provider: 'openrouter', item: null },
    { source: 'llm', provider: 'openrouter', item: null },
    ROUTE,
  ]);
});

test('USG-62 no two scopes of a route share a key, also when its three parts have one name', () => {
  const scopes = listScopes({ source: 'x', provider: 'x', item: 'x' });

  expect(scopes.map(buildScopeKey)).toStrictEqual([
    '\u001F\u001F',
    'x\u001F\u001F',
    '\u001Fx\u001F',
    'x\u001Fx\u001F',
    'x\u001Fx\u001Fx',
  ]);
});

test('USG-82 equal routes have one key', () => {
  expect(buildRouteKey({ ...ROUTE })).toBe(buildRouteKey(ROUTE));
});

test.each([
  { differs: 'source', route: { ...ROUTE, source: 'image' } },
  { differs: 'provider', route: { ...ROUTE, provider: 'fal' } },
  { differs: 'item', route: { ...ROUTE, item: 'model-b' } },
])(
  'USG-82 routes that differ in their $differs have different keys',
  ({ route }) => {
    expect(buildRouteKey(route)).not.toBe(buildRouteKey(ROUTE));
  },
);

test('USG-82 a route key keeps apart parts that would read alike when joined', () => {
  const one = buildRouteKey({ source: 'a b', provider: 'c', item: 'd' });
  const other = buildRouteKey({ source: 'a', provider: 'b c', item: 'd' });

  expect(one).not.toBe(other);
});

test('USG-241 the platform and an account have different meters of one scope', () => {
  const scope = buildScopeKey(ROUTE);

  expect(buildMeterKey(null, scope)).not.toBe(buildMeterKey('account', scope));
});

test('USG-9 a new allocation holds its whole cap', () => {
  expect(describeNewPosition(1000n)).toStrictEqual({
    held: 1000n,
    settled: 0n,
  });
});

test('USG-38 USG-110 an open allocation holds what is reserved and the unreserved rest', () => {
  expect(describePosition(OPEN, makeMoney())).toStrictEqual({
    held: 900n,
    settled: 100n,
  });
});

test('USG-38 USG-160 an allocation with an overrun holds only what is reserved, never less', () => {
  const money = makeMoney({ settledMicrousd: 1500n });

  expect(describePosition(OPEN, money)).toStrictEqual({
    held: 200n,
    settled: 1500n,
  });
});

test('USG-7 USG-38 USG-199 USG-200 a closed allocation holds only what is still reserved and keeps what it settled', () => {
  expect(describePosition(CLOSED, makeMoney())).toStrictEqual({
    held: 200n,
    settled: 100n,
  });
});

test('USG-111 a reservation of a closed allocation that was released leaves nothing held and adds no cost', () => {
  const money = makeMoney({ reservedMicrousd: 0n });

  expect(describePosition(CLOSED, money)).toStrictEqual({
    held: 0n,
    settled: 100n,
  });
});
