import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { financeTransaction } from '../../src/transaction.js';

/** A real database over a scripted driver whose transaction runs the body, then ends as `finish` says. */
function fakeDb(finish: 'commit' | 'lost' | 'lock-timeout'): Db {
  return scriptedDatabase(({ text }) => {
    if (/^commit$/i.test(text) && finish === 'lost') {
      return new Error('Connection terminated unexpectedly');
    }
    if (text.includes("current_setting('lock_timeout')")) {
      if (finish === 'lock-timeout') {
        return Object.assign(
          new Error('canceling statement due to lock timeout'),
          { code: '55P03' },
        );
      }
      return [{ previous: '0' }];
    }
    return [];
  }).db;
}

test('USG-44 a commit that is not acknowledged is reported as commitUnknown, never as a refusal', async () => {
  assert.deepEqual(
    await financeTransaction(fakeDb('lost'), () => Promise.resolve('done')),
    {
      status: 'commitUnknown',
    },
  );
  assert.deepEqual(
    await financeTransaction(fakeDb('commit'), () => Promise.resolve('done')),
    {
      status: 'committed',
      value: 'done',
    },
  );
});

test('USG-44 a lock timeout is busy, and an error thrown by the caller rolls back and propagates', async () => {
  assert.deepEqual(
    await financeTransaction(fakeDb('lock-timeout'), () =>
      Promise.resolve('never'),
    ),
    {
      status: 'denied',
      reason: 'busy',
    },
  );
  await assert.rejects(
    financeTransaction(fakeDb('commit'), () =>
      Promise.reject(new TypeError('a defect')),
    ),
    TypeError,
  );
});
