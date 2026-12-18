import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { financeTransaction } from '../../src/composition/index.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';

let t: TestDatabase;
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
  await t.close();
});

const OTHER_LOCK = 4_242_424;
const USAGE_LOCK = 714_092_631;

test('USG-44 a unique violation inside the body is transaction_failed', async () => {
  const result = await financeTransaction(t.db, async (tx) => {
    await tx.execute(sql`create temp table once (id int primary key)`);
    await tx.execute(sql`insert into once values (1)`);
    await tx.execute(sql`insert into once values (1)`);
  });
  assert.deepEqual(result, { status: 'denied', reason: 'transaction_failed' });
});

test('USG-44 a lock timeout inside the body is transaction_failed, but waiting for Usage lock is busy', async () => {
  await t.admin.query('begin');
  try {
    await t.admin.query('select pg_advisory_xact_lock($1)', [OTHER_LOCK]);
    const inBody = await financeTransaction(t.db, async (tx) => {
      await tx.execute(sql`set local lock_timeout = '100ms'`);
      await tx.execute(sql`select pg_advisory_xact_lock(${OTHER_LOCK})`);
    });
    assert.deepEqual(inBody, {
      status: 'denied',
      reason: 'transaction_failed',
    });
  } finally {
    await t.admin.query('rollback');
  }
  await t.admin.query('begin');
  try {
    await t.admin.query('select pg_advisory_xact_lock($1)', [USAGE_LOCK]);
    const waiting = await financeTransaction(t.db, () =>
      Promise.resolve('never'),
    );
    assert.deepEqual(waiting, { status: 'denied', reason: 'busy' });
  } finally {
    await t.admin.query('rollback');
  }
});

test('USG-44 an error that is not a database failure propagates unchanged', async () => {
  const coded = Object.assign(new Error('mine'), { code: 'invalid_input' });
  await assert.rejects(
    financeTransaction(t.db, () => Promise.reject(coded)),
    (error) => error === coded,
  );
  const node = Object.assign(new Error('node'), { code: 'ERR_INVALID_ARG' });
  await assert.rejects(
    financeTransaction(t.db, () => Promise.reject(node)),
    (error) => error === node,
  );
});
