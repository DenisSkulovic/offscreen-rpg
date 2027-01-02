import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';

import type { AccountClosureRepository } from './account-closure.repository.js';
import { AccountClosureService } from './account-closure.service.js';

const CLOSED_AT = new Date('2026-12-01T10:00:00.000Z');
/** 30 times 24 hours after the closure, to the millisecond. */
const LAST = new Date('2026-12-31T10:00:00.000Z');

/** The service over a closure read at this time of the database, and what it then wrote. */
function setup(
  found: { at: Date; erasureStarted?: boolean } | undefined,
  { user = true } = {},
) {
  const writes: unknown[] = [];
  const repository: Pick<
    AccountClosureRepository,
    'readClosedAt' | 'lock' | 'remove' | 'endOtherSessions' | 'hasUser'
  > = {
    hasUser: async () => await Promise.resolve(user),
    readClosedAt: async () => await Promise.resolve(found && CLOSED_AT),
    lock: async () =>
      await Promise.resolve(
        found && {
          closedAt: CLOSED_AT,
          at: found.at,
          erasureStarted: found.erasureStarted ?? false,
        },
      ),
    remove: async (_, userId) => {
      await Promise.resolve(writes.push(['remove', userId]));
    },
    endOtherSessions: async (_, userId, sessionId) => {
      await Promise.resolve(writes.push(['end', userId, sessionId]));
    },
  };
  const { db } = scriptedDatabase();
  return { closures: new AccountClosureService(repository, db), writes, db };
}

function unused(): never {
  throw new Error('not expected');
}

test('AN-119 the closure of the user is asked in the transaction of the caller', async () => {
  const { db } = scriptedDatabase();
  const asked: unknown[] = [];
  const closures = new AccountClosureService(
    {
      ...{ lock: unused, remove: unused, endOtherSessions: unused },
      hasUser: unused,
      readClosedAt: async (userId, on) => {
        asked.push([userId, on]);
        return await Promise.resolve(CLOSED_AT);
      },
    },
    db,
  );

  const given = await db.transaction(async (tx: Tx) => {
    expect(await closures.isClosed(tx, 'user-1')).toBe(true);
    return tx;
  });

  expect(asked).toStrictEqual([['user-1', given]]);
});

test('AN-121 up to 30 times 24 hours after the closure, restoring removes it and ends the other sessions', async () => {
  const { closures, writes } = setup({ at: LAST });
  expect(await closures.restore('user-1', 'session-1')).toBe('restored');
  expect(writes).toStrictEqual([
    ['remove', 'user-1'],
    ['end', 'user-1', 'session-1'],
  ]);
});

test('AN-121 restoring an account that is not closed succeeds and writes nothing', async () => {
  const { closures, writes } = setup(undefined);
  expect(await closures.restore('user-1', 'session-1')).toBe('restored');
  expect(writes).toStrictEqual([]);
});

test('AN-122 a millisecond later restoring is refused and writes nothing', async () => {
  const { closures, writes } = setup({ at: new Date(LAST.getTime() + 1) });
  expect(await closures.restore('user-1', 'session-1')).toBe('expired');
  expect(writes).toStrictEqual([]);
});

test('AN-122 once the erasure has begun, restoring is refused and writes nothing', async () => {
  const { closures, writes } = setup({ at: LAST, erasureStarted: true });
  expect(await closures.restore('user-1', 'session-1')).toBe('expired');
  expect(writes).toStrictEqual([]);
});

test('AN-122 restoring an account whose details are gone is refused', async () => {
  const { closures, writes } = setup(undefined, { user: false });
  expect(await closures.restore('user-1', 'session-1')).toBe('expired');
  expect(writes).toStrictEqual([]);
});
