// Specification: what may be done with one provider call (USG-16 to USG-21, USG-56, USG-57),
// decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ATTEMPT_STATES } from '../../db/tables/index.js';
import type { DenyReason } from '../../transaction/refusal.rules.js';
import {
  allocationToReserve,
  decideAttemptClearance,
  decideAuthorization,
  decideRelease,
  replayedReservation,
  verifiedReservation,
} from './attempt.rules.js';

const denied = (reason: DenyReason) => ({ status: 'denied', reason });

const only = (answer: object) => ({ answer, write: false });

const write = (answer: object) => ({ answer, write: true });

const CLOSED = '2026-12-22T10:00:00.000Z';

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
  const of = (state: (typeof ATTEMPT_STATES)[number], effectId?: string) => ({
    state,
    effectId: effectId ?? null,
  });
  assert.deepEqual(decideRelease(of('reserved'), false), released);
  assert.deepEqual(decideRelease(of('authorized'), true), released);
  assert.deepEqual(decideRelease(of('authorized'), false), kept);
  assert.deepEqual(decideRelease(of('authorized', 'gen-1'), true), kept);
  assert.deepEqual(decideRelease(of('settled'), true), kept);
  assert.deepEqual(decideRelease(of('released'), true), kept);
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
