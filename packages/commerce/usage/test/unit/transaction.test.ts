import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db } from '@offscreen/db';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { assertActive, financeTransaction } from '../../src/transaction.js';

const LOCK_SETTING = "current_setting('lock_timeout')";

/** Every statement the lock wrapper issues before the body, as a server that grants it. */
const LOCKING = [
  { statement: LOCK_SETTING, answer: [{ previous: '0' }] },
  { statement: 'pg_advisory_xact_lock' },
  { statement: /^select set_config\('lock_timeout'/ },
];

const granted = (): Db => scriptedDatabase(LOCKING).db;

/** A database that answers the lock wrapper's first statement so. */
const answering = (answer: ExpectedStatement['answer']): Db =>
  scriptedDatabase([{ statement: LOCK_SETTING, answer: answer ?? [] }]).db;

test('USG-44 a commit that is not acknowledged is reported as commitUnknown, never as a refusal', async () => {
  assert.deepEqual(
    await financeTransaction(
      scriptedDatabase([
        ...LOCKING,
        {
          statement: /^commit$/i,
          answer: new Error('Connection terminated unexpectedly'),
        },
      ]).db,
      () => Promise.resolve('done'),
    ),
    {
      status: 'commitUnknown',
    },
  );
  assert.deepEqual(
    await financeTransaction(granted(), () => Promise.resolve('done')),
    {
      status: 'committed',
      value: 'done',
    },
  );
});

test('USG-44 a lock timeout is busy, and an error thrown by the caller rolls back and propagates', async () => {
  assert.deepEqual(
    await financeTransaction(
      answering(
        Object.assign(new Error('canceling statement due to lock timeout'), {
          code: '55P03',
          severity: 'ERROR',
        }),
      ),
      () => Promise.resolve('never'),
    ),
    {
      status: 'denied',
      reason: 'busy',
    },
  );
  await assert.rejects(
    financeTransaction(granted(), () =>
      Promise.reject(new TypeError('a defect')),
    ),
    TypeError,
  );
});

test('USG-44 another database error before the body finished is transaction_failed, also when its code is on the cause', async () => {
  assert.deepEqual(
    await financeTransaction(
      answering(
        Object.assign(new Error('driver wrapper'), {
          cause: { code: '40001', severity: 'ERROR' },
        }),
      ),
      () => Promise.resolve('never'),
    ),
    { status: 'denied', reason: 'transaction_failed' },
  );
});

test('USG-44 an error with a code but no driver severity is not a database failure and propagates', async () => {
  await assert.rejects(
    financeTransaction(
      answering(
        Object.assign(new Error('not the driver'), { code: 'invalid_input' }),
      ),
      () => Promise.resolve('never'),
    ),
    (error: { cause?: { code?: string } }) =>
      error.cause?.code === 'invalid_input',
  );
});

test('USG-44 a transaction that cannot read its lock setting is a defect, not a refusal', async () => {
  await assert.rejects(
    financeTransaction(answering([]), () => Promise.resolve('never')),
    /lock timeout setting was not read/,
  );
});

test('USG-44 a Usage call holds the lock only inside its own financeTransaction body', async () => {
  const check = await financeTransaction(granted(), (tx, fin) => {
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

test('USG-44 a server that does not tell its lock timeout runs no body', async (t) => {
  const body = t.mock.fn(() => Promise.resolve('done'));
  await assert.rejects(
    financeTransaction(answering([]), body),
    /lock timeout setting was not read/,
  );
  assert.equal(body.mock.callCount(), 0);
});

test('USG-44 a driver error is looked for four causes deep; anything further is a defect and propagates', async () => {
  const under = (depth: number): Error =>
    depth === 0
      ? Object.assign(new Error('driver'), { code: '57014', severity: 'ERROR' })
      : new Error(`layer ${String(depth)}`, { cause: under(depth - 1) });
  const failing = (depth: number) =>
    financeTransaction(granted(), () => Promise.reject(under(depth)));
  assert.deepEqual(await failing(3), {
    status: 'denied',
    reason: 'transaction_failed',
  });
  await assert.rejects(failing(4), /layer 4/);
});
