// Specification: what an operation adds up to and the order its allocations are shown in (USG-25,
// USG-35, USG-42), decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sortByRoute, totalAllocations } from './usage-report.rules.js';

const money = (cap: bigint, settled: bigint, reserved: bigint) => ({
  capMicrousd: cap,
  settledMicrousd: settled,
  reservedMicrousd: reserved,
});

test('USG-35 USG-42 while open, what is settled and held is the cap; closed, only reservations stay held', () => {
  const allocations = [money(1_000n, 124n, 300n), money(500n, 0n, 0n)];
  assert.deepEqual(totalAllocations(false, allocations), {
    settledMicrousd: 124n,
    reservedMicrousd: 300n,
    unreservedMicrousd: 1_076n,
    heldMicrousd: 1_376n,
  });
  assert.deepEqual(totalAllocations(true, allocations), {
    settledMicrousd: 124n,
    reservedMicrousd: 300n,
    unreservedMicrousd: 0n,
    heldMicrousd: 300n,
  });
});

test('USG-25 USG-42 an overrun allocation leaves nothing and takes nothing from another', () => {
  assert.deepEqual(
    totalAllocations(false, [money(100n, 1_500n, 0n), money(500n, 0n, 0n)]),
    {
      settledMicrousd: 1_500n,
      reservedMicrousd: 0n,
      unreservedMicrousd: 500n,
      heldMicrousd: 500n,
    },
  );
});

test('USG-35 allocations are shown in route order, whatever order they were read in', () => {
  const route = (source: string, provider: string, item: string) => ({
    source,
    provider,
    item,
  });
  const ordered = [
    route('image', 'openrouter', 'a'),
    route('llm', 'fal', 'b'),
    route('llm', 'openrouter', 'a'),
    route('llm', 'openrouter', 'b'),
  ];
  assert.deepEqual(sortByRoute([...ordered].reverse()), ordered);
});
