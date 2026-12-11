import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db } from '@offscreen/db';
import { financeTransaction } from '../../src/transaction.js';

/** A database whose transaction runs the body, then ends as `finish` says. */
function fakeDb(finish: 'commit' | 'lost' | 'lock-timeout'): Db {
  const tx = {
    async execute() {
      if (finish === 'lock-timeout') {
        throw Object.assign(
          new Error('canceling statement due to lock timeout'),
          { code: '55P03' },
        );
      }
      return { rows: [{ previous: '0' }] };
    },
  };
  return {
    async transaction(body: (tx: unknown) => Promise<unknown>) {
      const value = await body(tx);
      if (finish === 'lost') {
        throw new Error('Connection terminated unexpectedly');
      }
      return value;
    },
  } as unknown as Db;
}

test('USG-44 a commit that is not acknowledged is reported as commitUnknown, never as a refusal', async () => {
  assert.deepEqual(
    await financeTransaction(fakeDb('lost'), async () => 'done'),
    {
      status: 'commitUnknown',
    },
  );
  assert.deepEqual(
    await financeTransaction(fakeDb('commit'), async () => 'done'),
    {
      status: 'committed',
      value: 'done',
    },
  );
});

test('USG-44 a lock timeout is busy, and an error thrown by the caller rolls back and propagates', async () => {
  assert.deepEqual(
    await financeTransaction(fakeDb('lock-timeout'), async () => 'never'),
    {
      status: 'denied',
      reason: 'busy',
    },
  );
  await assert.rejects(
    financeTransaction(fakeDb('commit'), async () => {
      throw new TypeError('a defect');
    }),
    TypeError,
  );
});
