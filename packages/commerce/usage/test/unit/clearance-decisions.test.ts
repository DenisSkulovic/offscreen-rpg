// Specification: whether a result may be used, and what an operation adds up to (USG-34, USG-35,
// USG-42, USG-56, USG-58), decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decideAttemptClearance,
  decideClearance,
  decideDeliverability,
  type OpenWork,
} from '../../src/decisions/clearance.js';
import { inRouteOrder, totalsOf } from '../../src/reads.js';

const work = (values: Partial<OpenWork> = {}): OpenWork => ({
  closed: true,
  states: [],
  flagged: false,
  ...values,
});
const blocked = (...reasons: string[]) => ({ status: 'blocked', reasons });
const clear = { status: 'clear' };
/** What each state of an operation's attempts and flags holds back. */
const held = [
  [{}, []],
  [{ states: ['settled', 'released'] }, []],
  [{ states: ['reserved'] }, ['attempt_reserved']],
  [{ states: ['settled', 'authorized'] }, ['attempt_authorized']],
  [{ states: ['settled'], flagged: true }, ['flag_unresolved']],
  [
    { states: ['authorized', 'reserved'], flagged: true },
    ['attempt_reserved', 'attempt_authorized', 'flag_unresolved'],
  ],
] as const satisfies [Partial<OpenWork>, string[]][];

test('USG-34 a closed operation is clear with nothing open; every reason is named', () => {
  for (const [values, reasons] of held) {
    assert.deepEqual(
      decideClearance(work(values)),
      reasons.length === 0 ? clear : blocked(...reasons),
    );
    assert.deepEqual(
      decideClearance(work({ ...values, closed: false })),
      blocked('operation_open', ...reasons),
    );
  }
  assert.deepEqual(decideClearance(undefined), blocked('operation_missing'));
});

test('USG-58 an open operation is deliverable by the same reasons, and a closed one is closed whatever it holds', () => {
  for (const [values, reasons] of held) {
    assert.deepEqual(
      decideDeliverability(work({ ...values, closed: false })),
      reasons.length === 0 ? clear : blocked(...reasons),
    );
    assert.deepEqual(decideDeliverability(work(values)), { status: 'closed' });
  }
  assert.deepEqual(decideDeliverability(undefined), { status: 'absent' });
});

test('USG-56 one attempt is clear only once settled with no open flag', () => {
  const attempt = {
    attemptId: 'attempt',
    amountMicrousd: 100n,
    costMicrousd: null,
    effectId: 'gen-1',
  };
  for (const state of ['reserved', 'authorized', 'released'] as const) {
    const facts = { ...attempt, state };
    const shown = {
      attemptId: 'attempt',
      state,
      amountMicrousd: 100n,
      settlement: null,
    };
    assert.deepEqual(decideAttemptClearance(facts, false), {
      status: 'pending',
      ...shown,
    });
    assert.deepEqual(decideAttemptClearance(facts, true), {
      status: 'flagged',
      ...shown,
    });
  }
  const settled = { ...attempt, state: 'settled', costMicrousd: 0n } as const;
  const answer = decideAttemptClearance(settled, false);
  assert.ok(answer.status === 'clear');
  assert.deepEqual(answer.settlement, { costMicrousd: 0n, effectId: 'gen-1' });
  assert.equal(decideAttemptClearance(settled, true).status, 'flagged');
  assert.deepEqual(decideAttemptClearance(undefined, false), {
    status: 'absent',
  });
});

const money = (cap: bigint, settled: bigint, reserved: bigint) => ({
  capMicrousd: cap,
  settledMicrousd: settled,
  reservedMicrousd: reserved,
});

test('USG-35 USG-42 while open, what is settled and held is the cap; closed, only reservations stay held', () => {
  const allocations = [money(1_000n, 124n, 300n), money(500n, 0n, 0n)];
  assert.deepEqual(totalsOf(false, allocations), {
    settledMicrousd: 124n,
    reservedMicrousd: 300n,
    unreservedMicrousd: 1_076n,
    heldMicrousd: 1_376n,
  });
  assert.deepEqual(totalsOf(true, allocations), {
    settledMicrousd: 124n,
    reservedMicrousd: 300n,
    unreservedMicrousd: 0n,
    heldMicrousd: 300n,
  });
});

test('USG-25 USG-42 an overrun allocation leaves nothing and takes nothing from another', () => {
  assert.deepEqual(
    totalsOf(false, [money(100n, 1_500n, 0n), money(500n, 0n, 0n)]),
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
  assert.deepEqual(inRouteOrder([...ordered].reverse()), ordered);
});
