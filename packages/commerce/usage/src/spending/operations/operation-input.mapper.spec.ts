import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toRouteOrder } from './operation-input.mapper.js';

test('USG-67 allocations are put in route order and their sum is the cap', () => {
  const allocation = (item: string, maxMicrousd: bigint) => ({
    source: 'source',
    provider: 'provider',
    item,
    maxMicrousd,
  });
  const ordered = toRouteOrder({
    allocations: [allocation('b', 2n), allocation('a', 1n)],
  });
  assert.deepEqual(ordered.allocations, [
    allocation('a', 1n),
    allocation('b', 2n),
  ]);
  assert.equal(ordered.capMicrousd, 3n);
});
