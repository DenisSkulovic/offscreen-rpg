import { expect, test } from 'vitest';
import { toRouteOrder } from './operation-input.mapper.js';

function makeAllocation(item: string, maxMicrousd: bigint) {
  return { source: 'source', provider: 'provider', item, maxMicrousd };
}

test('USG-11 USG-66 allocations are put in route order, and their sum is the cap', () => {
  const allocations = [
    makeAllocation('c', 4n),
    makeAllocation('a', 1n),
    makeAllocation('b', 2n),
  ];

  const ordered = toRouteOrder({ allocations });

  expect(ordered).toStrictEqual({
    allocations: [
      makeAllocation('a', 1n),
      makeAllocation('b', 2n),
      makeAllocation('c', 4n),
    ],
    capMicrousd: 7n,
  });
});
