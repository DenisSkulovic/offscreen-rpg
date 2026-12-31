import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';

import { AccountClosureService } from './account-closure.service.js';

test('AN-119 the closure of the user is asked in the transaction of the caller', async () => {
  const { db } = scriptedDatabase();
  const asked: unknown[] = [];
  const closures = new AccountClosureService({
    isClosed: async (userId, on) => {
      asked.push([userId, on]);
      return await Promise.resolve(true);
    },
  });

  const given = await db.transaction(async (tx: Tx) => {
    expect(await closures.isClosed(tx, 'user-1')).toBe(true);
    return tx;
  });

  expect(asked).toStrictEqual([['user-1', given]]);
});
