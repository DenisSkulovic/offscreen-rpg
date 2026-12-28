import { TransactionRollbackError } from 'drizzle-orm';
import { expect, test } from 'vitest';

import { serverRefusal } from '../../test/fixtures/server-refusal.js';
import { readDatabaseFailure } from './database-failure.rules.js';

/** A refusal of the server with `code`, as the client hands it on. */
function refusal(code: string, severity = 'ERROR'): Error {
  return Object.assign(serverRefusal('x', code), { severity });
}

/** An error with `cause` `depth` causes below it. */
function wrap(cause: unknown, depth: number): unknown {
  return depth === 0
    ? cause
    : new Error('layer', { cause: wrap(cause, depth - 1) });
}

function coded(code: string, cause?: unknown): Error {
  return Object.assign(new Error('failed', { cause }), { code });
}

test.each([
  ['55P03', 'lock_timeout'],
  ['40001', 'serialization'],
  ['57014', 'canceled'],
  ['23505', 'refused'],
  ['40P01', 'refused'],
])('DB-80 DB-81 the server’s %s is %s, with its sqlstate', (code, kind) => {
  expect(readDatabaseFailure(refusal(code))).toStrictEqual({
    kind,
    sqlstate: code,
  });
});

test.each([
  { code: '57P03', severity: 'FATAL' },
  { code: '53300', severity: 'FATAL' },
])('DB-81 $code says that no connection could be had', ({ code, severity }) => {
  expect(readDatabaseFailure(refusal(code, severity))).toStrictEqual({
    kind: 'no_connection',
    sqlstate: code,
  });
});

test.each([
  { code: '57P01', severity: 'FATAL' },
  { code: '25P04', severity: 'FATAL' },
  { code: 'XX000', severity: 'PANIC' },
  { code: '08006', severity: 'ERROR' },
  { code: '40003', severity: 'ERROR' },
])(
  'DB-81 the server’s $severity $code leaves the outcome open: unanswered',
  ({ code, severity }) => {
    expect(readDatabaseFailure(refusal(code, severity))).toStrictEqual({
      kind: 'unanswered',
      sqlstate: code,
    });
  },
);

test.each(['NO_ANSWER', 'CONNECTION_LOST'])(
  'DB-81 %s is unanswered, without a sqlstate',
  (code) => {
    expect(readDatabaseFailure(coded(code))).toStrictEqual({
      kind: 'unanswered',
    });
  },
);

test('DB-80 DB-81 a connection that could not be had is no_connection, with the code of a server that answered', () => {
  expect(
    readDatabaseFailure(coded('NO_CONNECTION', new Error('x'))),
  ).toStrictEqual({ kind: 'no_connection' });
  expect(
    readDatabaseFailure(coded('NO_CONNECTION', refusal('28P01', 'FATAL'))),
  ).toStrictEqual({ kind: 'no_connection', sqlstate: '28P01' });
});

test('DB-81 a commit answered with a rollback is refused', () => {
  expect(readDatabaseFailure(new TransactionRollbackError())).toStrictEqual({
    kind: 'refused',
  });
});

test('DB-80 the failure is found on what the error wraps, and a circle of causes ends', () => {
  const circle = new Error('circle');
  circle.cause = circle;

  expect(readDatabaseFailure(wrap(refusal('40001'), 4))).toStrictEqual({
    kind: 'serialization',
    sqlstate: '40001',
  });
  expect(readDatabaseFailure(circle)).toBeUndefined();
});

test.each([
  { name: 'a code without a severity', error: coded('40001') },
  {
    name: 'a code that is no SQLSTATE',
    error: Object.assign(coded('invalid_input'), { severity: 'ERROR' }),
  },
  { name: 'a socket error nobody coded', error: coded('ECONNREFUSED') },
  { name: 'an error without a code', error: new Error('x') },
  { name: 'a text', error: '40001' },
  { name: 'null', error: null },
])('DB-80 $name is no database failure', ({ error }) => {
  expect(readDatabaseFailure(error)).toBeUndefined();
});
