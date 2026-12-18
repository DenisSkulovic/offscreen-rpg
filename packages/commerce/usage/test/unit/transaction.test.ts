import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { assertActive, financeTransaction } from '../../src/transaction.js';

/** A real database over a scripted driver whose transaction runs the body, then ends as `finish` says. */
function fakeDb(
  finish:
    | 'commit'
    | 'lost'
    | 'lock-timeout'
    | 'serialization'
    | 'no-setting'
    | 'code-only',
): Db {
  return scriptedDatabase(({ text }) => {
    if (/^commit$/i.test(text) && finish === 'lost') {
      return new Error('Connection terminated unexpectedly');
    }
    if (text.includes("current_setting('lock_timeout')")) {
      if (finish === 'lock-timeout') {
        return Object.assign(
          new Error('canceling statement due to lock timeout'),
          { code: '55P03', severity: 'ERROR' },
        );
      }
      if (finish === 'serialization') {
        return Object.assign(new Error('driver wrapper'), {
          cause: { code: '40001', severity: 'ERROR' },
        });
      }
      if (finish === 'code-only') {
        return Object.assign(new Error('not the driver'), {
          code: 'invalid_input',
        });
      }
      return finish === 'no-setting' ? [] : [{ previous: '0' }];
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

test('USG-44 another database error before the body finished is transaction_failed, also when its code is on the cause', async () => {
  assert.deepEqual(
    await financeTransaction(fakeDb('serialization'), () =>
      Promise.resolve('never'),
    ),
    { status: 'denied', reason: 'transaction_failed' },
  );
});

test('USG-44 an error with a code but no driver severity is not a database failure and propagates', async () => {
  await assert.rejects(
    financeTransaction(fakeDb('code-only'), () => Promise.resolve('never')),
    (error: { cause?: { code?: string } }) =>
      error.cause?.code === 'invalid_input',
  );
});

test('USG-44 a transaction that cannot read its lock setting is a defect, not a refusal', async () => {
  await assert.rejects(
    financeTransaction(fakeDb('no-setting'), () => Promise.resolve('never')),
    /lock timeout setting was not read/,
  );
});

test('USG-44 a Usage call holds the lock only inside its own financeTransaction body', async () => {
  const check = await financeTransaction(fakeDb('commit'), (tx, fin) => {
    assert.doesNotThrow(() => {
      assertActive(fin, tx);
    });
    return Promise.resolve({
      afterwards: () => {
        assertActive(fin, tx);
      },
    });
  });
  assert.equal(check.status, 'committed');
  assert.throws(check.value.afterwards, /outside its financeTransaction/);
});
