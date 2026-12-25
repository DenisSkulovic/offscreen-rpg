/** Specification: how a test database is opened, waited on and closed when something fails. */
import type { Client } from 'pg';
import { expect, test, vi } from 'vitest';

import { spyOnConnect, spyOnEnd } from '../../test/fixtures/pg-calls.js';
import { TestDatabaseClient } from './test-database.client.js';
import { toLoginUrls } from './test-server.rules.js';

const SERVER = 'postgres://postgres:x@127.0.0.1:1/postgres';
const ENDED = 'Cannot use a pool after calling end on the pool';

/** A test database over a server that does nothing; `log` is what was asked of it, in order. */
function setup() {
  const log: string[] = [];
  function logged(text: string): () => Promise<void> {
    return () => {
      log.push(text);
      return Promise.resolve();
    };
  }
  const server = {
    connect: vi.fn(logged('connect')),
    createCopy: vi.fn<(name: string, upTo?: string) => Promise<void>>(
      logged('copy'),
    ),
    applyHistory: vi.fn(logged('apply')),
    dropCopy: vi.fn<(name: string) => Promise<void>>(logged('drop')),
    close: vi.fn(logged('close')),
    countBlocked: vi.fn<(name: string) => Promise<number>>(() =>
      Promise.resolve(0),
    ),
  };
  let connect = logged('session');
  spyOnConnect(function (this: Client) {
    return connect();
  });
  spyOnEnd(logged('session ended'));
  const database = new TestDatabaseClient(
    'test_1',
    toLoginUrls(SERVER, 'test_1'),
    server,
  );
  return {
    TestDatabaseClient: database,
    server,
    log,
    failSessions: (failure: Error) => {
      connect = () => Promise.reject(failure);
    },
  };
}

test('DB-60 a copy that fails leaves nothing behind and is the error reported', async () => {
  const { TestDatabaseClient: database, server, log } = setup();
  const failure = new Error('no copy');
  server.createCopy.mockRejectedValue(failure);

  const opening = database.open('0001_b');

  await expect(opening).rejects.toBe(failure);
  expect(server.createCopy.mock.calls).toStrictEqual([['test_1', '0001_b']]);
  expect(server.dropCopy.mock.calls).toStrictEqual([['test_1']]);
  expect(log).toStrictEqual(['connect', 'session ended', 'drop', 'close']);
  await expect(database.db.$client.connect()).rejects.toThrow(ENDED);
});

test('DB-60 the first error is reported when leaving nothing behind fails as well', async () => {
  const { TestDatabaseClient: database, server, failSessions } = setup();
  const failure = new Error('no session');
  failSessions(failure);
  server.dropCopy.mockRejectedValue(new Error('no drop'));

  const opening = database.open();

  await expect(opening).rejects.toBe(failure);
  expect(server.close.mock.calls).toHaveLength(1);
});

test('DB-60 close is one promise, which ends what was opened, then drops the database, then leaves the server', async () => {
  const { TestDatabaseClient: database, log } = setup();
  await database.open();
  await database.openClient('runtime');
  const pool = database.openDatabase('owner');
  log.length = 0;

  const closing = database.close();

  expect(database.close()).toBe(closing);
  await closing;
  expect(database.close()).toBe(closing);
  expect(log).toStrictEqual([
    'session ended',
    'session ended',
    'drop',
    'close',
  ]);
  await expect(pool.db.$client.connect()).rejects.toThrow(ENDED);
});

test('DB-60 a pool that fails to close is reported after the rest is ended and the database dropped', async () => {
  const { TestDatabaseClient: database, log } = setup();
  await database.open();
  const failure = new Error('no end');
  Reflect.set(database.openDatabase('owner'), 'close', () =>
    Promise.reject(failure),
  );
  log.length = 0;

  const closing = database.close();

  await expect(closing).rejects.toBe(failure);
  expect(log).toStrictEqual(['session ended', 'drop', 'close']);
});

test('DB-59 the wait looks until enough sessions are blocked', async () => {
  const { TestDatabaseClient: database, server } = setup();
  server.countBlocked
    .mockResolvedValueOnce(0)
    .mockResolvedValueOnce(1)
    .mockResolvedValueOnce(2);

  await database.waitUntilBlocked(2);

  expect(server.countBlocked.mock.calls).toStrictEqual([
    ['test_1'],
    ['test_1'],
    ['test_1'],
  ]);
});

test.each([
  { sessions: 1, told: 'no session' },
  { sessions: 2, told: 'too few sessions' },
])(
  'DB-59 a wait for $sessions blocked sessions fails at its deadline: $told',
  async ({ sessions, told }) => {
    const { TestDatabaseClient: database, server } = setup();
    let now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    server.countBlocked.mockImplementation(() => {
      now += 2500;
      return Promise.resolve(sessions - 1);
    });

    const waiting = database.waitUntilBlocked(sessions);

    await expect(waiting).rejects.toThrow(
      new Error(`${told} waited for a lock within 5000 ms`),
    );
    // At 5000 ms it still looks; the look after that is the last.
    expect(server.countBlocked.mock.calls).toHaveLength(3);
  },
);
