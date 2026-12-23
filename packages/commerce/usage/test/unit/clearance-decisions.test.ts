// Specification: whether a result may be used, and what an operation adds up to (USG-35, USG-42,
// USG-56, USG-58), decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideAttemptClearance } from '../../src/attempts/attempt.rules.js';
import { decideDeliverability } from '../../src/operations/operation.rules.js';
import {
  sortByRoute,
  totalAllocations,
} from '../../src/reading/operation-view.rules.js';

test('USG-58 an open operation is deliverable with nothing reserved or authorized, and every reason is named', () => {
  for (const [states, reasons] of [
    [[], []],
    [['settled', 'released'], []],
    [['reserved'], ['attempt_reserved']],
    [['settled', 'authorized'], ['attempt_authorized']],
    [
      ['authorized', 'reserved'],
      ['attempt_reserved', 'attempt_authorized'],
    ],
  ] as const) {
    assert.deepEqual(
      decideDeliverability({ closed: false, states }),
      reasons.length === 0
        ? { status: 'clear' }
        : { status: 'blocked', reasons },
    );
    assert.deepEqual(decideDeliverability({ closed: true, states }), {
      status: 'closed',
    });
  }
  assert.deepEqual(decideDeliverability(undefined), { status: 'absent' });
});

test('USG-56 one attempt is clear only once settled', () => {
  const attempt = {
    attemptId: 'attempt',
    amountMicrousd: 100n,
    costMicrousd: null,
    effectId: 'gen-1',
  };
  for (const state of ['reserved', 'authorized', 'released'] as const) {
    const facts = { ...attempt, state };
    assert.deepEqual(decideAttemptClearance(facts), {
      status: 'pending',
      attemptId: 'attempt',
      state,
      amountMicrousd: 100n,
      settlement: null,
    });
  }
  const settled = { ...attempt, state: 'settled', costMicrousd: 0n } as const;
  const answer = decideAttemptClearance(settled);
  assert.ok(answer.status === 'clear');
  assert.deepEqual(answer.settlement, { costMicrousd: 0n, effectId: 'gen-1' });
  assert.deepEqual(decideAttemptClearance(undefined), { status: 'absent' });
});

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
