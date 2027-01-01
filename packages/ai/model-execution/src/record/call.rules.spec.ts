// Specification: the decisions about a call's keys, state, cutoff and refusals (MEX-5, MEX-8 to
// MEX-10).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  RECORDED_INPUTS,
  WIRE,
  callRow,
} from '../../test/fixtures/call-world.js';
import {
  readAttemptNumber,
  digestBytes,
  isPastCutoff,
  isSendable,
  toReservationKey,
  toAuthorizationRefusal,
  toFinalRefusal,
  toRecordedInputs,
} from './call.rules.js';

it('MEX-5 MEX-62 a reservation key names its call and try, and the try is read back past nine', () => {
  assert.equal(toReservationKey('c', 2), 'model-call/c/2');
  assert.equal(readAttemptNumber('model-call/c/12'), 12);
});

it('MEX-8 the permit’s digest is the sha256 of the bytes', () => {
  assert.equal(
    digestBytes(new TextEncoder().encode('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

it('MEX-63 only a recorded or reserved call may still be sent', () => {
  const sendable = (
    [
      'recorded',
      'reserved',
      'authorized',
      'accepted',
      'settled',
      'released',
    ] as const
  ).filter((state) => isSendable(callRow({ state })));
  assert.deepEqual(sendable, ['recorded', 'reserved']);
});

it('MEX-9 reaching the deadline is past it, and a millisecond before is not', () => {
  const row = callRow({ deadline: '2026-12-20T10:00:00.000Z' });
  assert.equal(isPastCutoff(row, new Date('2026-12-20T09:59:59.999Z')), false);
  assert.equal(isPastCutoff(row, new Date('2026-12-20T10:00:00.000Z')), true);
});

it('MEX-101 MEX-102 a final refusal ends the call by its reason', () => {
  for (const [reason, expected] of [
    ['frozen', 'paused'],
    ['operation_expired', 'deadline'],
    ['attempts_exhausted', 'work_limit'],
    ['envelope_exceeded', 'work_limit'],
    ['operation_closed', 'model_failure'],
  ] as const) {
    assert.deepEqual(toFinalRefusal(reason), {
      kind: 'failed',
      reason: expected,
    });
  }
});

it('MEX-104 MEX-106 a refused authorization ends the call only for an exhausted or frozen allocation', () => {
  for (const [reason, expected] of [
    ['attempts_exhausted', { kind: 'failed', reason: 'work_limit' }],
    ['envelope_exceeded', { kind: 'failed', reason: 'work_limit' }],
    ['frozen', { kind: 'failed', reason: 'paused' }],
    ['operation_expired', { kind: 'released' }],
    ['operation_closed', { kind: 'released' }],
  ] as const) {
    assert.deepEqual(toAuthorizationRefusal(reason), expected);
  }
});

it('MEX-221 MEX-222 what is recorded of a single call is what its consumer names and what Models says of the request', () => {
  const recorded = toRecordedInputs(
    { instructionIds: { fixed: 'fixed-1' } },
    WIRE,
  );

  assert.deepEqual(recorded, RECORDED_INPUTS);
});

it('MEX-225 the sentences of a turn are named beside what the consumer names, which cannot replace them', () => {
  const recorded = toRecordedInputs(
    {
      instructionIds: { fixed: 'fixed-1', turn: 'of the consumer' },
      turnWording: 'wording-1',
    },
    WIRE,
  );

  assert.deepEqual(recorded.instructions, {
    fixed: 'fixed-1',
    turn: 'wording-1',
  });
});

it.each([{ named: {} }, { named: { fixed: 'fixed-1', profile: '' } }])(
  'MEX-223 instructions named $named are refused, also in a turn',
  ({ named }) => {
    assert.throws(
      () =>
        toRecordedInputs(
          { instructionIds: named, turnWording: 'wording-1' },
          WIRE,
        ),
      {
        name: 'Error',
        message: 'a model call names no identity of its instructions',
      },
    );
  },
);
