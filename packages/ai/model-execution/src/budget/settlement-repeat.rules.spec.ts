// Specification: which failed settlement is tried again, when the tries end and how long each wait is
// (MEX-109, MEX-210 to MEX-212).
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  isRepeatableError,
  isRepeatableResult,
  toEarlierClose,
  toRepeatEnd,
  toRepeatWait,
} from './settlement-repeat.rules.js';

const fromServer = (code: string, severity = 'ERROR') =>
  new Error('statement', {
    cause: Object.assign(new Error('refused'), { code, severity }),
  });
const fromClient = (code: string) =>
  Object.assign(new Error('the connection'), { code });

const busy = { kind: 'refused', code: 'busy' } as const;
const failed = { kind: 'refused', code: 'transaction_failed' } as const;

describe('what is tried again', () => {
  it('MEX-109 a thrown failure of the connection is tried again', () => {
    for (const code of ['NO_CONNECTION', 'NO_ANSWER', 'CONNECTION_LOST']) {
      assert.equal(isRepeatableError(fromClient(code)), true, code);
    }
  });

  it('MEX-210 a thrown error that is no passing database failure is not tried again', () => {
    assert.equal(isRepeatableError(new Error('a defect')), false);
  });

  it('MEX-109 MEX-110 a busy Usage, an unacknowledged commit and a passing refusal of a statement are tried again', () => {
    assert.equal(isRepeatableResult(busy, undefined), true);
    assert.equal(
      isRepeatableResult({ kind: 'commit_unknown' }, undefined),
      true,
    );
    // A lock timeout, a serialization failure, a cancelled statement, a server that ends.
    for (const code of ['55P03', '40001', '57014', '08006']) {
      assert.equal(isRepeatableResult(failed, fromServer(code)), true, code);
    }
    const ended = fromServer('57P01', 'FATAL');
    assert.equal(isRepeatableResult(failed, ended), true);
    // The transaction failed before its body ran.
    assert.equal(isRepeatableResult(failed, undefined), true);
  });

  it('MEX-210 any other refusal is not tried again', () => {
    assert.equal(isRepeatableResult(failed, fromServer('23505')), false);
    assert.equal(
      isRepeatableResult({ kind: 'refused', code: 'invalid_input' }, undefined),
      false,
    );
    assert.equal(
      isRepeatableResult({ kind: 'committed', value: 1 }, undefined),
      false,
    );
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
