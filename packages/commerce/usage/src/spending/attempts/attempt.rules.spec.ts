import { expect, test } from 'vitest';
import {
  allocationToReserve,
  decideAttemptClearance,
  decideAuthorization,
  decideRelease,
  replayedReservation,
  verifiedReservation,
} from './attempt.rules.js';

const AT = '2026-12-22T10:00:00.000Z';
const ROUTE = { source: 'llm', provider: 'openrouter', item: 'model-a' };
const CALL = {
  operationId: 'operation',
  execution: 'exec-1',
  attemptKey: 'call-1',
  ...ROUTE,
  amountMicrousd: 100n,
};
/** The attempt that `CALL` reserved. */
const HELD = {
  attemptId: 'attempt',
  state: 'reserved',
  ...ROUTE,
  amountMicrousd: 100n,
} as const;
const OPEN = { closedAt: null, expired: false };
/** 1,000 allocated, of which 300 is settled and 200 reserved: 500 is left. */
const ALLOCATION = {
  capMicrousd: 1000n,
  settledMicrousd: 300n,
  reservedMicrousd: 200n,
};
const EXISTING = { kind: 'existing', attemptId: 'attempt' };
const MISMATCH = { kind: 'refused', code: 'reservation_mismatch' };

/** A call of 500 while the operation has made one attempt of two. */
function makeFacts() {
  return {
    op: { ...OPEN, attemptCount: 1, maxAttempts: 2 },
    allocation: ALLOCATION,
    payer: undefined,
    amountMicrousd: 500n,
  };
}

test('USG-18 an attempt key never used has no earlier answer', () => {
  const answer = replayedReservation(undefined, CALL);

  expect(answer).toBeUndefined();
});

test.each([
  { state: 'reserved' },
  { state: 'authorized' },
  { state: 'settled' },
  { state: 'released' },
] as const)(
  'USG-18 the key of an attempt that is $state answers the same call with that attempt',
  ({ state }) => {
    const answer = replayedReservation({ ...HELD, state }, CALL);

    expect(answer).toStrictEqual(EXISTING);
  },
);

test.each([
  { differs: 'source', change: { source: 'image' } },
  { differs: 'provider', change: { provider: 'fal' } },
  { differs: 'item', change: { item: 'model-b' } },
  { differs: 'amount', change: { amountMicrousd: 101n } },
])(
  'USG-137 USG-138 a call with another $differs conflicts with its key, and is not the expected attempt',
  ({ change }) => {
    const call = { ...CALL, ...change };

    const replayed = replayedReservation(HELD, call);
    const verified = verifiedReservation(HELD, 'exec-1', call);

    expect(replayed).toStrictEqual({ kind: 'conflict' });
    expect(verified).toStrictEqual(MISMATCH);
  },
);

test('USG-57 an expected attempt is confirmed while it is reserved with the same facts', () => {
  const answer = verifiedReservation(HELD, 'exec-1', CALL);

  expect(answer).toStrictEqual(EXISTING);
});

test.each([
  { which: 'is missing', held: undefined, execution: 'exec-1' },
  { which: 'has another execution', held: HELD, execution: 'exec-2' },
  { which: 'was never bound', held: HELD, execution: null },
  { which: 'has no operation', held: HELD, execution: undefined },
  {
    which: 'is authorized',
    held: { ...HELD, state: 'authorized' },
    execution: 'exec-1',
  },
  {
    which: 'is settled',
    held: { ...HELD, state: 'settled' },
    execution: 'exec-1',
  },
  {
    which: 'is released',
    held: { ...HELD, state: 'released' },
    execution: 'exec-1',
  },
] as const)(
  'USG-138 an expected attempt that $which is refused',
  ({ held, execution }) => {
    const answer = verifiedReservation(held, execution, CALL);

    expect(answer).toStrictEqual(MISMATCH);
  },
);

test('USG-16 USG-17 a call is reserved in its allocation when it needs all that is left', () => {
  const answer = allocationToReserve(makeFacts());

  expect(answer).toBe(ALLOCATION);
});

test.each([
  { of: '1 more than is left', settled: 300n, amount: 501n },
  { of: '1 where the allocation is overrun', settled: 1500n, amount: 1n },
])('USG-17 USG-160 a call of $of is refused', ({ settled, amount }) => {
  const answer = allocationToReserve({
    ...makeFacts(),
    allocation: { ...ALLOCATION, settledMicrousd: settled },
    amountMicrousd: amount,
  });

  expect(answer).toStrictEqual({ kind: 'refused', code: 'envelope_exceeded' });
});

test.each([
  {
    fault: 'the number of attempts',
    change: {},
    code: 'attempts_exhausted',
  },
  { fault: 'the freeze', change: { payer: 'frozen' }, code: 'frozen' },
  {
    fault: 'the deadline',
    change: { payer: 'frozen', expired: true },
    code: 'operation_expired',
  },
  {
    fault: 'the closure',
    change: { payer: 'frozen', expired: true, closedAt: AT },
    code: 'operation_closed',
  },
  {
    fault: 'the route',
    change: { payer: 'frozen', closedAt: AT, allocation: undefined },
    code: 'route_mismatch',
  },
] as const)(
  'USG-70 USG-131 USG-133 USG-134 USG-135 a call that $fault also forbids is refused with $code',
  ({ change, code }) => {
    const { payer, allocation, ...state } = {
      payer: undefined,
      allocation: ALLOCATION,
      ...change,
    };

    const answer = allocationToReserve({
      op: { ...OPEN, attemptCount: 2, maxAttempts: 2, ...state },
      allocation,
      payer,
      amountMicrousd: 501n,
    });

    expect(answer).toStrictEqual({ kind: 'refused', code });
  },
);

test('USG-19 a reserved attempt of an open operation is authorized', () => {
  const decided = decideAuthorization({ state: 'reserved' }, OPEN, undefined);

  expect(decided).toStrictEqual({
    answer: { kind: 'authorized' },
    write: true,
  });
});

test.each([
  { state: 'authorized' },
  { state: 'settled' },
  { state: 'released' },
] as const)(
  'USG-139 an attempt that is $state is never authorized, whatever else forbids it',
  ({ state }) => {
    const operation = { ...OPEN, expired: true };

    const decided = decideAuthorization({ state }, operation, 'frozen');

    expect(decided).toStrictEqual({
      answer: { kind: 'not_reserved' },
      write: false,
    });
  },
);

test.each([
  {
    after: 'the deadline',
    operation: { ...OPEN, expired: true },
    payer: undefined,
    code: 'operation_expired',
  },
  {
    after: 'the closure',
    operation: { ...OPEN, closedAt: AT },
    payer: undefined,
    code: 'operation_closed',
  },
  { after: 'a freeze', operation: OPEN, payer: 'frozen', code: 'frozen' },
] as const)(
  'USG-20 USG-70 USG-141 USG-142 after $after an authorization is refused and the attempt stays reserved',
  ({ operation, payer, code }) => {
    const decided = decideAuthorization(
      { state: 'reserved' },
      operation,
      payer,
    );

    expect(decided).toStrictEqual({
      answer: { kind: 'refused', code },
      write: false,
    });
  },
);

test.each([
  { state: 'reserved', notSent: false, proof: 'without proof' },
  { state: 'authorized', notSent: true, proof: 'on proof of no send' },
] as const)(
  'USG-21 USG-143 an attempt that is $state is released $proof',
  ({ state, notSent }) => {
    const decided = decideRelease({ state, effectId: null }, notSent);

    expect(decided).toStrictEqual({
      answer: { kind: 'released' },
      write: true,
    });
  },
);

test.each([
  {
    which: 'authorized, without proof of no send',
    attempt: { state: 'authorized', effectId: null },
    notSent: false,
  },
  {
    which: 'authorized, with an identity recorded',
    attempt: { state: 'authorized', effectId: 'gen-1' },
    notSent: true,
  },
  {
    which: 'settled',
    attempt: { state: 'settled', effectId: null },
    notSent: true,
  },
  {
    which: 'released before',
    attempt: { state: 'released', effectId: null },
    notSent: true,
  },
] as const)(
  'USG-145 USG-146 an attempt $which is not released',
  ({ attempt, notSent }) => {
    const decided = decideRelease(attempt, notSent);

    expect(decided).toStrictEqual({
      answer: { kind: 'not_reserved' },
      write: false,
    });
  },
);

test.each([
  { state: 'reserved' },
  { state: 'authorized' },
  { state: 'released' },
] as const)(
  'USG-56 USG-203 an attempt that is $state is pending, with nothing settled',
  ({ state }) => {
    const answer = decideAttemptClearance({
      attemptId: 'attempt',
      state,
      amountMicrousd: 100n,
      costMicrousd: null,
      effectId: 'gen-1',
    });

    expect(answer).toStrictEqual({
      kind: 'pending',
      attemptId: 'attempt',
      state,
      amountMicrousd: 100n,
      settlement: null,
    });
  },
);

test('USG-56 USG-203 a settled attempt is clear, also at a cost of zero', () => {
  const answer = decideAttemptClearance({
    attemptId: 'attempt',
    state: 'settled',
    amountMicrousd: 100n,
    costMicrousd: 0n,
    effectId: 'gen-1',
  });

  expect(answer).toStrictEqual({
    kind: 'clear',
    attemptId: 'attempt',
    state: 'settled',
    amountMicrousd: 100n,
    settlement: { costMicrousd: 0n, effectId: 'gen-1' },
  });
});

test('USG-204 an attempt that does not exist is absent', () => {
  const answer = decideAttemptClearance(undefined);

  expect(answer).toStrictEqual({ kind: 'absent' });
});
