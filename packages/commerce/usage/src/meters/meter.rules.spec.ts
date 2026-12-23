import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildMeterKey,
  buildRouteKey,
  buildScopeKey,
  describeNewPosition,
  describePosition,
  listScopes,
} from './meter.rules.js';

const route = { source: 'llm', provider: 'openrouter', item: 'model-a' };

test('USG-62 a route belongs to five scopes, widest first', () => {
  assert.deepEqual(listScopes(route), [
    { source: null, provider: null, item: null },
    { source: 'llm', provider: null, item: null },
    { source: null, provider: 'openrouter', item: null },
    { source: 'llm', provider: 'openrouter', item: null },
    route,
  ]);
});

test('USG-62 no two scopes share a key, also when a source and a provider have one name', () => {
  const same = { source: 'x', provider: 'x', item: 'x' };
  const keys = listScopes(same).map(buildScopeKey);
  assert.equal(new Set(keys).size, 5);
  assert.equal(keys[0], '\u001f\u001f');
});

test('routes and meters are looked up by keys their parts cannot run together in', () => {
  assert.notEqual(
    buildRouteKey({ source: 'a b', provider: 'c', item: 'd' }),
    buildRouteKey({ source: 'a', provider: 'b c', item: 'd' }),
  );
  assert.equal(buildRouteKey({ ...route }), buildRouteKey(route));
  const scope = buildScopeKey(route);
  assert.notEqual(buildMeterKey(null, scope), buildMeterKey('account', scope));
});

const money = (settled: bigint, reserved: bigint) => ({
  capMicrousd: 1_000n,
  settledMicrousd: settled,
  reservedMicrousd: reserved,
});

test('USG-38 an open allocation holds what is reserved and the unreserved rest, never less than what is reserved', () => {
  const open = { closed: false };
  assert.deepEqual(describePosition(open, money(100n, 200n)), {
    held: 900n,
    settled: 100n,
  });
  assert.deepEqual(describePosition(open, money(1_500n, 200n)), {
    held: 200n,
    settled: 1_500n,
  });
  assert.deepEqual(describeNewPosition(1_000n), {
    held: 1_000n,
    settled: 0n,
  });
});

test('USG-33 USG-38 a closed allocation holds only what is still reserved', () => {
  assert.deepEqual(describePosition({ closed: true }, money(100n, 200n)), {
    held: 200n,
    settled: 100n,
  });
});
