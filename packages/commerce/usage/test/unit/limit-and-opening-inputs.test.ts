// The input bounds of limits and openings (USG-67, USG-62) and how an opening's allocations are
// read (USG-11, USG-66). Pure parsing: no database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  headroomInput,
  openInput,
} from '../../src/admitting/admission.schema.js';
import { reserveInput } from '../../src/attempting/attempt.schema.js';
import {
  retireLimitInput,
  setLimitInput,
} from '../../src/limiting/limit.schema.js';
import { scopeInput } from '../../src/values/usage-value.schema.js';

const accountId = '00000000-0000-4000-8000-000000000001';
const changeId = '00000000-0000-4000-8000-000000000002';
const limit = (extra: Record<string, unknown>) => ({
  changeId,
  mode: 'scripted',
  accountId,
  window: 'elapsed',
  durationMinutes: 60,
  amountMicrousd: 1_000_000n,
  expectedVersion: null,
  operatorId: 'operator',
  reason: 'test',
  ...extra,
});
const sets = (extra: Record<string, unknown>) =>
  setLimitInput.safeParse(limit(extra)).success;
const retires = (extra: Record<string, unknown>) => {
  const { amountMicrousd: _amount, ...named } = limit(extra);
  return retireLimitInput.safeParse({ ...named, expectedVersion: 1 }).success;
};

test('USG-67 an account elapsed window lasts 60 to 527,040 whole minutes', () => {
  assert.equal(sets({ durationMinutes: 60 }), true);
  assert.equal(sets({ durationMinutes: 527_040 }), true);
  assert.equal(sets({ durationMinutes: 59 }), false);
  assert.equal(sets({ durationMinutes: 527_041 }), false);
  assert.equal(sets({ durationMinutes: null }), false);
  assert.equal(retires({ durationMinutes: 59 }), false);
  assert.equal(retires({ durationMinutes: 300 }), true);
});

test('USG-67 only an account has an elapsed window, and no other window has a duration', () => {
  assert.equal(sets({ accountId: null }), false);
  assert.equal(sets({ window: 'day', durationMinutes: null }), true);
  assert.equal(sets({ window: 'day', durationMinutes: 60 }), false);
  assert.equal(
    sets({ window: 'lifetime', accountId: null, durationMinutes: null }),
    true,
  );
});

test('USG-62 a scope names an item only with its source and provider', () => {
  const scope = (s: Record<string, string | null>) =>
    scopeInput.safeParse({ source: null, provider: null, item: null, ...s })
      .success;
  assert.equal(scope({}), true);
  assert.equal(scope({ provider: 'openrouter' }), true);
  assert.equal(
    scope({ source: 'llm', provider: 'openrouter', item: 'm' }),
    true,
  );
  assert.equal(scope({ source: 'llm', item: 'm' }), false);
  assert.equal(scope({ provider: 'openrouter', item: 'm' }), false);
});

const route = (item: string, maxMicrousd: bigint) => ({
  source: 'llm',
  provider: 'openrouter',
  item,
  maxMicrousd,
});
const opening = (allocations: unknown) => ({
  taskKey: 'task',
  mode: 'scripted',
  accountId,
  allocations,
  maxAttempts: 1,
  deadline: '2026-12-21T00:00:00.000Z',
  actorId: 'actor',
  purpose: 'test',
  storyId: null,
});

test('USG-67 an operation has 1 to 8 distinct routes', () => {
  const opens = (allocations: unknown) =>
    openInput.safeParse(opening(allocations)).success;
  const routes = (count: number) =>
    Array.from({ length: count }, (_, i) => route(`m${String(i)}`, 1n));
  assert.equal(opens(routes(1)), true);
  assert.equal(opens(routes(8)), true);
  assert.equal(opens(routes(0)), false);
  assert.equal(opens(routes(9)), false);
  assert.equal(opens([route('m', 1n), route('m', 2n)]), false);
  assert.equal(opens([route('m', 0n)]), false);
  assert.equal(opens([route('a', 2n ** 63n - 1n), route('b', 1n)]), false);
});

test('USG-11 USG-66 two spellings of one allocation set read the same, and their sum is the cap', () => {
  const a = route('a', 300n);
  const b = route('b', 200n);
  const forward = openInput.parse(opening([a, b]));
  const backward = openInput.parse(opening([b, a]));
  assert.deepEqual(forward.allocations, backward.allocations);
  assert.equal(forward.capMicrousd, 500n);
  const headroom = headroomInput.parse({
    accountId,
    mode: 'scripted',
    allocations: [b, a],
  });
  assert.deepEqual(headroom.allocations, forward.allocations);
  assert.equal(headroom.capMicrousd, 500n);
});

test('USG-46 a key, a purpose and an actor are 1 to 256 UTF-8 bytes, and attempts 1 to 1,000', () => {
  const opens = (over: Record<string, unknown>) =>
    openInput.safeParse({ ...opening([route('m', 1n)]), ...over }).success;
  for (const name of ['taskKey', 'purpose', 'actorId', 'storyId']) {
    assert.equal(opens({ [name]: 'é'.repeat(128) }), true, name);
    assert.equal(opens({ [name]: 'é'.repeat(129) }), false, name);
    assert.equal(opens({ [name]: '' }), false, name);
    assert.equal(opens({ [name]: 'a\0b' }), false, name);
  }
  for (const [attempts, accepted] of [
    [0, false],
    [1, true],
    [1_000, true],
    [1_001, false],
    [1.5, false],
  ] as const) {
    assert.equal(opens({ maxAttempts: attempts }), accepted, String(attempts));
  }
});

test('USG-46 a call’s route parts are at most 256 bytes and its amount fits Usage’s range', () => {
  const reserves = (over: Record<string, unknown>) =>
    reserveInput.safeParse({
      operationId: accountId,
      execution: 'exec-1',
      attemptKey: 'k',
      source: 'llm',
      provider: 'openrouter',
      item: 'm',
      amountMicrousd: 0n,
      ...over,
    }).success;
  assert.equal(reserves({}), true);
  for (const part of ['source', 'provider', 'item', 'attemptKey']) {
    assert.equal(reserves({ [part]: 'x'.repeat(256) }), true, part);
    assert.equal(reserves({ [part]: 'x'.repeat(257) }), false, part);
  }
  assert.equal(reserves({ amountMicrousd: 2n ** 63n - 1n }), true);
  assert.equal(reserves({ amountMicrousd: 2n ** 63n }), false);
  assert.equal(reserves({ amountMicrousd: -1n }), false);
});
