import { expect, test } from 'vitest';
import { makeDriverError } from '../../test/fixtures/driver-error.js';
import { decideFailure } from './database-failure.rules.js';

const WAITING = { locked: false, finished: false };
const IN_BODY = { locked: true, finished: false };
const FINISHED = { locked: true, finished: true };
const FAILED = { kind: 'refused', code: 'transaction_failed' };

/** An error with the driver's error `depth` causes below it. */
function makeWrapped(depth: number): Error {
  return depth === 0
    ? makeDriverError('57014')
    : new Error(`layer ${String(depth)}`, { cause: makeWrapped(depth - 1) });
}

test.each([
  { when: 'while it waits for the lock', progress: WAITING },
  { when: 'inside the body', progress: IN_BODY },
])('USG-257 a database failure $when is transaction_failed', ({ progress }) => {
  expect(decideFailure(makeDriverError('40001'), progress)).toStrictEqual(
    FAILED,
  );
});

test('USG-257 USG-258 a database failure is known by the plain object in its cause', () => {
  const error = Object.assign(new Error('driver wrapper'), {
    cause: { code: '40001', severity: 'ERROR' },
  });

  expect(decideFailure(error, WAITING)).toStrictEqual(FAILED);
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

    expect(decideFailure(error, WAITING)).toBeUndefined();
  },
);

test('USG-260 something thrown that is no error is no database failure', () => {
  expect(decideFailure('gone', IN_BODY)).toBeUndefined();
});

test('USG-258 the driver’s error is looked for on the error and three causes below it, and no deeper', () => {
  expect(decideFailure(makeWrapped(0), IN_BODY)).toStrictEqual(FAILED);
  expect(decideFailure(makeWrapped(3), IN_BODY)).toStrictEqual(FAILED);
  expect(decideFailure(makeWrapped(4), IN_BODY)).toBeUndefined();
});

test('USG-48 USG-257 a lock timeout is busy while it waits for Usage’s lock and transaction_failed inside the body', () => {
  const timeout = makeDriverError('55P03');

  expect(decideFailure(timeout, WAITING)).toStrictEqual({
    kind: 'refused',
    code: 'busy',
  });
  expect(decideFailure(timeout, IN_BODY)).toStrictEqual(FAILED);
});

test.each([
  { failure: 'a database failure', error: makeDriverError('40001') },
  { failure: 'a lock timeout', error: makeDriverError('55P03') },
  { failure: 'a lost connection', error: new Error('connection lost') },
  { failure: 'something that is no error', error: 'gone' },
])(
  'USG-256 after the body finished, $failure is commit_unknown',
  ({ error }) => {
    expect(decideFailure(error, FINISHED)).toStrictEqual({
      kind: 'commit_unknown',
    });
  },
);
