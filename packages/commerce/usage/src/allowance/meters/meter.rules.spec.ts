import { expect, test } from 'vitest';
import {
  buildMeterKey,
  buildRouteKey,
  buildScopeKey,
  listScopes,
} from './meter.rules.js';

const ROUTE = { source: 'llm', provider: 'openrouter', item: 'model-a' };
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
