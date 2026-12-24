/** Specification: how a test database is opened, waited on and closed when something fails. */
import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import { spyOnConnect, spyOnEnd } from '../../test/fixtures/pg-calls.js';
import { createMigrationService } from '../migrations/migration.module.js';
import { MigrationHistoryClient } from './migration-history.client.js';
import { TestDatabaseClient } from './test-database.client.js';
import { TestServerClient } from './test-server.client.js';
import { TestServerRepository } from './test-server.repository.js';
import { toLoginUrls } from './test-server.rules.js';

const SERVER = 'postgres://postgres:x@127.0.0.1:1/postgres';

/** A test database over a server that does nothing; `log` is what was asked of it, in order. */
function testDatabase() {
  const log: string[] = [];
  const logged = (text: string) => () => {
    log.push(text);
    return Promise.resolve();
  };
  const server = new TestServerClient(
    SERVER,
    new TestServerRepository(),
    new MigrationHistoryClient('/no-such-history'),
    createMigrationService(),
  );
  const spies = {
    connect: vi.spyOn(server, 'connect').mockImplementation(logged('connect')),
    copy: vi.spyOn(server, 'createCopy').mockImplementation(logged('copy')),
    drop: vi.spyOn(server, 'dropCopy').mockImplementation(logged('drop')),
    close: vi.spyOn(server, 'close').mockImplementation(logged('close')),
    blocked: vi.spyOn(server, 'countBlocked').mockResolvedValue(0),
  };
  const clientConnect = spyOnConnect(logged('session'));
  spyOnEnd(logged('session ended'));
  const database = new TestDatabaseClient(
    'test_1',
    toLoginUrls(SERVER, 'test_1'),
    server,
  );
  return { database, log, clientConnect, ...spies };
}

test('DB-60 a copy that fails leaves nothing behind and is the error reported', async () => {
  const { database, log, copy, drop } = testDatabase();
  const failure = new Error('no copy');
  copy.mockRejectedValue(failure);
  await assert.rejects(database.open('0001_b'), failure);
  assert.deepEqual(copy.mock.calls, [['test_1', '0001_b']]);
  assert.deepEqual(drop.mock.calls, [['test_1']]);
  assert.deepEqual(log, ['connect', 'session ended', 'drop', 'close']);
  await assert.rejects(database.db.$client.connect(), /after calling end/);
});

test('DB-60 the first error is reported when leaving nothing behind fails as well', async () => {
  const { database, drop, close, clientConnect } = testDatabase();
  const failure = new Error('no session');
  clientConnect.mockImplementation((): unknown => Promise.reject(failure));
  drop.mockRejectedValue(new Error('no drop'));
  await assert.rejects(database.open(), failure);
  assert.equal(close.mock.calls.length, 1);
});

test('DB-60 close is one promise, which ends what was opened, then drops the database, then leaves the server', async () => {
  const { database, log } = testDatabase();
  await database.open();
  await database.openClient('runtime');
  const pool = database.openDatabase('owner');
  log.length = 0;
  const closing = database.close();
  assert.equal(database.close(), closing);
  await closing;
  assert.equal(database.close(), closing);
  assert.deepEqual(log, ['session ended', 'session ended', 'drop', 'close']);
  await assert.rejects(pool.db.$client.connect(), /after calling end/);
});

test('DB-60 a pool that fails to close is reported after the rest is ended and the database dropped', async () => {
  const { database, log } = testDatabase();
  await database.open();
  const failure = new Error('no end');
  vi.spyOn(database.openDatabase('owner'), 'close').mockRejectedValue(failure);
  log.length = 0;
  await assert.rejects(database.close(), failure);
  assert.deepEqual(log, ['session ended', 'drop', 'close']);
});

test('DB-59 the wait looks until enough sessions are blocked', async () => {
  const { database, blocked } = testDatabase();
  blocked.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
  blocked.mockResolvedValueOnce(2);
  await database.waitUntilBlocked(2);
  assert.deepEqual(blocked.mock.calls, [['test_1'], ['test_1'], ['test_1']]);
});

test.each([
  [1, 'no session'],
  [2, 'too few sessions'],
])(
  'DB-59 a wait for %i blocked sessions fails at its deadline: %s',
  async (sessions, told) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { database, blocked } = testDatabase();
    blocked.mockImplementation(() => {
      vi.advanceTimersByTime(2500);
      return Promise.resolve(sessions - 1);
    });
    await assert.rejects(
      database.waitUntilBlocked(sessions),
      new Error(`${told} waited for a lock within 5000 ms`),
    );
    // At 5000 ms it still looks; the look after that is the last.
    assert.equal(blocked.mock.calls.length, 3);
  },
);
