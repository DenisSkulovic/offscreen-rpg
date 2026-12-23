import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideFailure } from './database-failure.rules.js';

const inBody = { locked: true, finished: false };
const failed = { status: 'denied', reason: 'transaction_failed' };
const driver = (code: string) =>
  Object.assign(new Error('driver'), { code, severity: 'ERROR' });

test('USG-44 another database error before the body finished is transaction_failed, also when its code is on the cause', () => {
  const wrapped = Object.assign(new Error('driver wrapper'), {
    cause: { code: '40001', severity: 'ERROR' },
  });
  assert.deepEqual(
    decideFailure(wrapped, { locked: false, finished: false }),
    failed,
  );
});

test('USG-44 an error with a code but no driver severity is not a database failure', () => {
  const error = Object.assign(new Error('not the driver'), {
    code: 'invalid_input',
  });
  assert.equal(
    decideFailure(error, { locked: false, finished: false }),
    undefined,
  );
});

test('USG-44 a driver error is looked for four causes deep; anything further is a defect', () => {
  const under = (depth: number): Error =>
    depth === 0
      ? driver('57014')
      : new Error(`layer ${String(depth)}`, { cause: under(depth - 1) });
  assert.deepEqual(decideFailure(under(3), inBody), failed);
  assert.equal(decideFailure(under(4), inBody), undefined);
});

test('USG-44 a lock timeout is busy only before the lock is held; inside the body it is transaction_failed', () => {
  assert.deepEqual(
    decideFailure(driver('55P03'), { locked: false, finished: false }),
    { status: 'denied', reason: 'busy' },
  );
  assert.deepEqual(decideFailure(driver('55P03'), inBody), failed);
});

test('USG-44 any failure after the body finished is commitUnknown, a database error or not', () => {
  for (const error of [driver('40001'), new Error('connection lost'), 'gone']) {
    assert.deepEqual(decideFailure(error, { locked: true, finished: true }), {
      status: 'commitUnknown',
    });
  }
});
