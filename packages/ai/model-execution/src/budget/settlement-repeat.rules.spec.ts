// Specification: which failed settlement is tried again, when the tries end and how long each wait is
// (MEX-109, MEX-210 to MEX-212).
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { Refusal } from '@offscreen/usage/composition';
import {
  isRepeatableError,
  isRepeatableResult,
  toEarlierClose,
  toFailureKind,
  toRepeatEnd,
  toRepeatWait,
} from './settlement-repeat.rules.js';

const fromClient = (code: string) =>
  Object.assign(new Error('the connection'), { code });

const busy = { kind: 'refused', code: 'busy' } as const;
/** The refusal of Usage that carries what kind of failure its transaction met (USG-257). */
const failed = (kind: NonNullable<Refusal['failure']>['kind']): Refusal => ({
  kind: 'refused',
  code: 'transaction_failed',
  failure: { kind },
});

describe('what is tried again', () => {
  it('MEX-109 a thrown failure of the connection is tried again', () => {
    for (const code of ['NO_CONNECTION', 'NO_ANSWER', 'CONNECTION_LOST']) {
      assert.equal(isRepeatableError(fromClient(code)), true, code);
    }
  });

  it('MEX-109 a thrown deadlock is tried again', () => {
    const deadlock = { code: '40P01', severity: 'ERROR' };
    const error = Object.assign(new Error('deadlock detected'), deadlock);
    assert.equal(isRepeatableError(error), true);
  });

  it('MEX-210 a thrown error that is no passing database failure is not tried again', () => {
    assert.equal(isRepeatableError(new Error('a defect')), false);
  });

  it('MEX-109 MEX-110 a busy Usage, an unacknowledged commit and a passing refusal of a statement are tried again', () => {
    assert.equal(isRepeatableResult(busy), true);
    assert.equal(isRepeatableResult({ kind: 'commit_unknown' }), true);
    for (const kind of [
      'lock_timeout',
      'serialization',
      'deadlock',
      'canceled',
      'unanswered',
      'no_connection',
    ] as const) {
      assert.equal(isRepeatableResult(failed(kind)), true, kind);
    }
  });

  it('MEX-210 any other refusal is not tried again', () => {
    assert.equal(isRepeatableResult(failed('refused')), false);
    assert.equal(
      isRepeatableResult({ kind: 'refused', code: 'invalid_input' }),
      false,
    );
    assert.equal(isRepeatableResult({ kind: 'committed', value: 1 }), false);
  });

  it('MEX-215 a failed try is named by the kind of the database failure, and without one by how it ended', () => {
    assert.equal(toFailureKind(failed('refused')), 'refused');
    assert.equal(toFailureKind(busy), 'busy');
    assert.equal(toFailureKind({ kind: 'commit_unknown' }), 'commit_unknown');
  });
});

describe('what an earlier try or another run left', () => {
  it.each([
    ['accepted', false, { kind: 'accepted' }],
    ['accepted', true, { kind: 'accepted' }],
    ['settled', false, { kind: 'changed' }],
    [undefined, false, { kind: 'changed' }],
    ['settled', true, undefined],
    ['authorized', false, undefined],
    ['authorized', true, undefined],
  ])(
    'MEX-110 a call found %s, stopped %s, was closed as %o',
    (state, stopped, closed) => {
      assert.deepEqual(toEarlierClose(state, stopped), closed);
    },
  );
});

describe('the limits', () => {
  it('MEX-211 the tries end 60 s after the first failure, at the deadline where that is sooner, and never within 5 s', () => {
    assert.equal(toRepeatEnd(1_000, 600_000), 61_000);
    assert.equal(toRepeatEnd(1_000, 20_000), 20_000);
    assert.equal(toRepeatEnd(1_000, 0), 6_000);
  });

  it('MEX-212 the wait begins at 0.5 s, doubles up to 5 s and is shortened by up to half', () => {
    const waits = [0, 1, 2, 3, 4, 40].map((tried) => toRepeatWait(tried, 0));
    assert.deepEqual(waits, [500, 1_000, 2_000, 4_000, 5_000, 5_000]);
    assert.equal(toRepeatWait(0, 0.5), 375);
    assert.equal(toRepeatWait(9, 1), 2_500);
  });
});
