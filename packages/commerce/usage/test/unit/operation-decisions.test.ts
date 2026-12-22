// Specification: what may be done with an operation and its provider calls (USG-13 to USG-21,
// USG-33, USG-57, USG-70), decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  allocationToReserve,
  decideAuthorization,
  decideRelease,
  replayedReservation,
  verifiedReservation,
} from '../../src/decisions/attempts.js';
import {
  boundTo,
  decideBinding,
  decideClosing,
  payerRefusal,
  spendingRefusal,
  type OperationFacts,
} from '../../src/decisions/operations.js';
import { ATTEMPT_STATES } from '../../src/db/tables/index.js';
import type { DenyReason } from '../../src/transaction.js';

const denied = (reason: DenyReason) => ({ status: 'denied', reason });
const only = (answer: object) => ({ answer, write: false });
const write = (answer: object) => ({ answer, write: true });

const CLOSED = '2026-12-22T10:00:00.000Z';
const operation = (values: Partial<OperationFacts> = {}): OperationFacts => ({
  execution: null,
  closedAt: null,
  outcome: null,
  ...values,
});

test('USG-14 an open operation is bound to one execution, once', () => {
  const bound = { status: 'bound' };
  assert.deepEqual(decideBinding(operation(), 'exec-1'), write(bound));
  const held = operation({ execution: 'exec-1' });
  assert.deepEqual(decideBinding(held, 'exec-1'), only(bound));
  assert.deepEqual(decideBinding(held, 'exec-2'), only({ status: 'conflict' }));
  assert.deepEqual(
    decideBinding(undefined, 'exec-1'),
    only(denied('operation_missing')),
  );
  assert.deepEqual(
    decideBinding(operation({ closedAt: CLOSED }), 'exec-1'),
    only(denied('operation_closed')),
  );
  // A repeated binding is answered after the closure as before it.
  assert.deepEqual(
    decideBinding({ ...held, closedAt: CLOSED }, 'exec-1'),
    only(bound),
  );
});

test('USG-15 only the bound execution acts on an operation; one never bound answers to none', () => {
  const bound = operation({ execution: 'exec-1' });
  const mismatch = denied('execution_mismatch');
  assert.equal(boundTo(bound, 'exec-1'), bound);
  assert.deepEqual(boundTo(bound, 'exec-2'), mismatch);
  assert.deepEqual(boundTo(bound, null), mismatch);
  assert.deepEqual(boundTo(operation(), 'exec-1'), mismatch);
  assert.deepEqual(boundTo(operation(), null), operation());
  assert.deepEqual(boundTo(undefined, 'exec-1'), denied('operation_missing'));
});

test('USG-33 an operation closes once, under its own execution, with one outcome', () => {
  const closed = { status: 'closed' };
  const ask = { execution: 'exec-1', outcome: 'failed' } as const;
  const held = operation({ execution: 'exec-1' });
  assert.deepEqual(decideClosing(held, ask), write(closed));
  assert.deepEqual(
    decideClosing(operation(), { ...ask, execution: null }),
    write(closed),
  );
  assert.deepEqual(
    decideClosing(held, { ...ask, execution: 'exec-2' }),
    only(denied('execution_mismatch')),
  );
  assert.deepEqual(
    decideClosing(undefined, ask),
    only(denied('operation_missing')),
  );
  const done = { ...held, closedAt: CLOSED, outcome: 'failed' } as const;
  assert.deepEqual(decideClosing(done, ask), only(closed));
  assert.deepEqual(
    decideClosing(done, { ...ask, outcome: 'delivered' }),
    only({ status: 'conflict' }),
  );
});

test('USG-13 USG-70 a missing account and then a freeze refuse spending', () => {
  assert.equal(payerRefusal({ exists: true, frozen: false }), undefined);
  assert.equal(payerRefusal({ exists: true, frozen: true }), 'frozen');
  assert.equal(payerRefusal({ exists: false, frozen: true }), 'payer_missing');
});

test('USG-17 USG-20 a closed operation, a passed deadline and the payer refuse spending, in that order', () => {
  const op = { closedAt: null, expired: false };
  assert.equal(spendingRefusal(op, undefined), undefined);
  assert.equal(spendingRefusal(op, 'frozen'), 'frozen');
  assert.equal(
    spendingRefusal({ ...op, expired: true }, 'frozen'),
    'operation_expired',
  );
  assert.equal(
    spendingRefusal({ closedAt: CLOSED, expired: true }, 'frozen'),
    'operation_closed',
  );
});

const route = { source: 'llm', provider: 'openrouter', item: 'model-a' };
const call = {
  operationId: 'operation',
  execution: 'exec-1',
  attemptKey: 'k1',
  ...route,
  amountMicrousd: 100n,
};
const held = {
  attemptId: 'attempt',
  state: 'reserved',
  ...route,
  amountMicrousd: 100n,
} as const;
/** The call with each of its facts changed in turn. */
const otherCalls = [
  { ...call, source: 'image' },
  { ...call, provider: 'fal' },
  { ...call, item: 'model-b' },
  { ...call, amountMicrousd: 101n },
];
const existing = { status: 'existing', attemptId: 'attempt' };

test('USG-18 a used attempt key answers with its attempt, or conflicts when any fact differs', () => {
  assert.equal(replayedReservation(undefined, call), undefined);
  for (const state of ATTEMPT_STATES) {
    assert.deepEqual(replayedReservation({ ...held, state }, call), existing);
  }
  for (const other of otherCalls) {
    assert.deepEqual(replayedReservation(held, other), { status: 'conflict' });
  }
});

test('USG-57 an expected attempt is confirmed only while it is reserved with the same facts and execution', () => {
  const mismatch = denied('reservation_mismatch');
  assert.deepEqual(verifiedReservation(held, 'exec-1', call), existing);
  assert.deepEqual(verifiedReservation(undefined, 'exec-1', call), mismatch);
  for (const execution of ['exec-2', null, undefined]) {
    assert.deepEqual(verifiedReservation(held, execution, call), mismatch);
  }
  for (const other of otherCalls) {
    assert.deepEqual(verifiedReservation(held, 'exec-1', other), mismatch);
  }
  for (const state of ['authorized', 'settled', 'released'] as const) {
    assert.deepEqual(
      verifiedReservation({ ...held, state }, 'exec-1', call),
      mismatch,
    );
  }
});

/** 1,000 allocated, of which 300 settled and 200 reserved; one attempt of two used. */
const reservation = {
  op: { closedAt: null, expired: false, attemptCount: 1, maxAttempts: 2 },
  allocation: {
    capMicrousd: 1_000n,
    settledMicrousd: 300n,
    reservedMicrousd: 200n,
  },
  payer: undefined,
  amountMicrousd: 500n,
};

test('USG-17 a reservation fits exactly the unreserved remainder of its own allocation', () => {
  assert.equal(allocationToReserve(reservation), reservation.allocation);
  assert.deepEqual(
    allocationToReserve({ ...reservation, amountMicrousd: 501n }),
    denied('envelope_exceeded'),
  );
  // An overrun allocation has nothing left, and never less than nothing to lend.
  const overrun = { ...reservation.allocation, settledMicrousd: 1_500n };
  assert.deepEqual(
    allocationToReserve({
      ...reservation,
      allocation: overrun,
      amountMicrousd: 1n,
    }),
    denied('envelope_exceeded'),
  );
});

test('USG-16 USG-17 a reservation is refused by its route, the operation, the payer and the attempts, in that order', () => {
  const { op } = reservation;
  const used = { ...op, attemptCount: 2 };
  const facts = { ...reservation, amountMicrousd: 501n, op: used };
  for (const [refusing, reason] of [
    [facts, 'attempts_exhausted'],
    [{ ...facts, payer: 'frozen' }, 'frozen'],
    [
      { ...facts, payer: 'frozen', op: { ...used, expired: true } },
      'operation_expired',
    ],
    [{ ...facts, op: { ...used, closedAt: CLOSED } }, 'operation_closed'],
    [
      { ...facts, allocation: undefined, op: { ...used, closedAt: CLOSED } },
      'route_mismatch',
    ],
  ] as const) {
    assert.deepEqual(allocationToReserve(refusing), denied(reason));
  }
});

test('USG-19 USG-20 one reserved attempt is authorized, while its operation may spend', () => {
  const op = { closedAt: null, expired: false };
  const reserved = { state: 'reserved' } as const;
  assert.deepEqual(
    decideAuthorization(reserved, op, undefined),
    write({ status: 'authorized' }),
  );
  for (const state of ['authorized', 'settled', 'released'] as const) {
    assert.deepEqual(
      decideAuthorization({ state }, { ...op, expired: true }, 'frozen'),
      only({ status: 'not_reserved' }),
    );
  }
  for (const [changed, payer, reason] of [
    [{ expired: true }, undefined, 'operation_expired'],
    [{ closedAt: CLOSED }, undefined, 'operation_closed'],
    [{}, 'frozen', 'frozen'],
  ] as const) {
    assert.deepEqual(
      decideAuthorization(reserved, { ...op, ...changed }, payer),
      only(denied(reason)),
    );
  }
});

test('USG-21 an authorized attempt is released only on proof it was not sent and with no sign of a send', () => {
  const released = write({ status: 'released' });
  const kept = only({ status: 'not_reserved' });
  const sent = { notSent: false, reported: false };
  const unsent = { notSent: true, reported: false };
  const of = (state: (typeof ATTEMPT_STATES)[number], effectId?: string) => ({
    state,
    effectId: effectId ?? null,
  });
  assert.deepEqual(decideRelease(of('reserved'), sent), released);
  assert.deepEqual(decideRelease(of('authorized'), unsent), released);
  assert.deepEqual(decideRelease(of('authorized'), sent), kept);
  assert.deepEqual(decideRelease(of('authorized', 'gen-1'), unsent), kept);
  assert.deepEqual(
    decideRelease(of('authorized'), { ...unsent, reported: true }),
    kept,
  );
  assert.deepEqual(decideRelease(of('settled'), unsent), kept);
  assert.deepEqual(decideRelease(of('released'), unsent), kept);
});
