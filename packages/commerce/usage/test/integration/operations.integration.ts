import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import { financeTransaction } from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { assertReconciled } from '../fixtures/reconcile.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

test('USG-44 USG-313 a caller waiting longer than the lock wait is refused with busy', async () => {
  const blocker = await t.openClient('admin');
  try {
    await blocker.query('begin');
    await blocker.query(`
      SELECT
        pg_advisory_xact_lock(714092631)
    `);
    const started = Date.now();
    const result = await financeTransaction(t.db, () => Promise.resolve('ran'));
    assert.deepEqual(result, {
      kind: 'refused',
      code: 'busy',
      lock: 'usage',
    });
    assert.ok(Date.now() - started >= 900);
  } finally {
    await blocker.query('rollback');
  }
  assert.deepEqual(
    await financeTransaction(t.db, () => Promise.resolve('ran')),
    {
      kind: 'committed',
      value: 'ran',
    },
  );
});
