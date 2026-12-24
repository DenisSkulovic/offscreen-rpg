import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { sql } from 'drizzle-orm';
import { financeTransaction } from '../fixtures/funded.js';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

const OTHER_LOCK = 4_242_424;

test('USG-44 a lock timeout inside the body is transaction_failed, not busy', async () => {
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
});
