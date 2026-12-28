// Specification: the report of one connection's outage (CA-9, CA-28, CA-59, CA-60).
import { ErrorReply, SocketTimeoutError } from 'redis';
import { expect, test, vi } from 'vitest';

import { ConnectionReport } from './connection-report.state.js';
import type { RedisReport } from './connection-report.state.js';

type Listener = (error: unknown) => void;

/** A report over a connection whose events and state the case sets. */
function setup({ fails = false } = {}) {
  const report = vi.fn((_word: RedisReport): undefined => {
    if (fails) {
      throw new Error('reporter failure');
    }
  });
  const listeners = new Map<string, Listener>();
  const connection = {
    isOpen: true,
    isReady: false,
    on: (event: string, listener: Listener) => listeners.set(event, listener),
  };
  new ConnectionReport(report).follow(connection);
  const becomeReady = () => {
    connection.isReady = true;
    listeners.get('ready')?.(undefined);
  };
  const fail = (error: Error) => {
    connection.isReady = false;
    listeners.get('error')?.(error);
  };
  const words = () => report.mock.calls.flat();
  return { connection, listeners, becomeReady, fail, words };
}

test.each([
  { cause: 'unreachable', error: new Error('ECONNREFUSED') },
  { cause: 'rejected', error: new ErrorReply('WRONGPASS') },
  { cause: 'silent', error: new SocketTimeoutError(30_000) },
])(
  'CA-59 a connection that was never ready fails as $cause',
  ({ cause, error }) => {
    const { fail, words } = setup();

    fail(error);

    expect(words()).toStrictEqual([cause]);
  },
);

test.each([
  { cause: 'lost', error: new Error('closed') },
  { cause: 'lost', error: new ErrorReply('LOADING') },
  { cause: 'silent', error: new SocketTimeoutError(30_000) },
])(
  'CA-59 a ready connection that fails with $error.message is $cause',
  ({ cause, error }) => {
    const { becomeReady, fail, words } = setup();
    becomeReady();

    fail(error);

    expect(words()).toStrictEqual([cause]);
  },
);

test('CA-9 CA-60 an outage is one, under the cause it began with, until the connection is ready again', () => {
  const { becomeReady, fail, words } = setup();
  becomeReady();

  fail(new Error('closed'));
  fail(new ErrorReply('WRONGPASS'));
  fail(new SocketTimeoutError(30_000));
  becomeReady();
  becomeReady();
  fail(new SocketTimeoutError(30_000));

  expect(words()).toStrictEqual(['lost', 'restored', 'silent']);
});

test('CA-9 an error of a ready connection, or of one its caller ended, is no outage', () => {
  const { connection, listeners, becomeReady, words } = setup();
  becomeReady();
  listeners.get('error')?.(new Error('one ping failed'));
  connection.isOpen = false;
  connection.isReady = false;

  listeners.get('error')?.(new Error('rejected by destroy'));

  expect(words()).toStrictEqual([]);
});

test('CA-28 a reporter that throws is not heard of, and is told the end too', () => {
  const { becomeReady, fail, words } = setup({ fails: true });

  fail(new Error('closed'));
  becomeReady();

  expect(words()).toStrictEqual(['unreachable', 'restored']);
});
