import { expect, test } from 'vitest';
import { makeDriverError } from '../../test/fixtures/driver-error.js';
import { decideFailure } from './database-failure.rules.js';
import { LockWaitOver } from './lock-wait.errors.js';

/** Whether the commit was begun when it failed. */
const BEFORE_COMMIT = false;
const AT_COMMIT = true;

/** The refusal that carries what db reads of the server's error, and nothing of its text. */
function makeFailed(kind: string, sqlstate: string) {
  return {
    kind: 'refused',
    code: 'transaction_failed',
    failure: { kind, sqlstate },
  };
}

/** An error with the driver's error `depth` causes below it. */
function makeWrapped(depth: number): Error {
  return depth === 0
    ? makeDriverError('57014')
    : new Error(`layer ${String(depth)}`, { cause: makeWrapped(depth - 1) });
}

test('USG-257 a database failure before the commit is transaction_failed', () => {
  expect(decideFailure(makeDriverError('40001'), BEFORE_COMMIT)).toStrictEqual(
    makeFailed('serialization', '40001'),
  );
});

test.each(['23514', '42501'])(
  'USG-257 a failure that comes back every time, %s, is carried as refused by the server',
  (sqlstate) => {
    expect(
      decideFailure(makeDriverError(sqlstate), BEFORE_COMMIT),
    ).toStrictEqual(makeFailed('refused', sqlstate));
  },
);

test('USG-257 USG-258 a database failure is known by the plain object in its cause', () => {
  const error = Object.assign(new Error('driver wrapper'), {
    cause: { code: '40001', severity: 'ERROR' },
  });

  expect(decideFailure(error, BEFORE_COMMIT)).toStrictEqual(
    makeFailed('serialization', '40001'),
  );
});

test.each([
  { lacks: 'severity', marks: { code: '40001' } },
  { lacks: 'code', marks: { severity: 'ERROR' } },
  {
    lacks: 'five-character code',
    marks: { code: 'invalid_input', severity: 'ERROR' },
  },
])(
  'USG-258 USG-260 an error without the driver’s $lacks is no database failure',
  ({ marks }) => {
    const error = Object.assign(new Error('not the driver'), marks);

    expect(decideFailure(error, BEFORE_COMMIT)).toBeUndefined();
  },
);

test('USG-260 something thrown that is no error is no database failure', () => {
  expect(decideFailure('gone', BEFORE_COMMIT)).toBeUndefined();
});

test('USG-258 the server’s error is found wherever db finds it, also below four causes', () => {
  const canceled = makeFailed('canceled', '57014');

  expect(decideFailure(makeWrapped(0), BEFORE_COMMIT)).toStrictEqual(canceled);
  expect(decideFailure(makeWrapped(4), BEFORE_COMMIT)).toStrictEqual(canceled);
});

test('USG-313 USG-257 a wait for a lock of Usage over its limit is busy and names the lock, and any other lock timeout is transaction_failed', () => {
  const timeout = makeDriverError('55P03');

  expect(
    decideFailure(new LockWaitOver('totals', timeout), BEFORE_COMMIT),
  ).toStrictEqual({ kind: 'refused', code: 'busy', lock: 'totals' });
  expect(decideFailure(timeout, BEFORE_COMMIT)).toStrictEqual(
    makeFailed('lock_timeout', '55P03'),
  );
});

test.each([
  { failure: 'a database failure', error: makeDriverError('40001') },
  { failure: 'a lock timeout', error: makeDriverError('55P03') },
  { failure: 'a lost connection', error: new Error('connection lost') },
  { failure: 'something that is no error', error: 'gone' },
])(
  'USG-256 after the body finished, $failure is commit_unknown',
  ({ error }) => {
    expect(decideFailure(error, AT_COMMIT)).toStrictEqual({
      kind: 'commit_unknown',
    });
  },
);
