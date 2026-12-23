// The input bounds of an opening (USG-46, USG-67) and how its allocations are read (USG-11,
// USG-66). Pure parsing: no database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headroomInput, openInput } from './operation.schema.js';

const accountId = '00000000-0000-4000-8000-000000000001';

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
