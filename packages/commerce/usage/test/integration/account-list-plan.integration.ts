// How PostgreSQL reads a page of the accounts at the design load, with a long history of spending
// (docs/system/performance-and-capacity.md). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { listUsageAccounts } from '../fixtures/administration.js';
import {
  OPERATIONS_OPEN,
  OPERATIONS_TODAY,
  seedSpendingVolume,
} from '../fixtures/volume.js';

let fx: TestDatabase;

beforeAll(async () => {
  fx = await createTestDatabase();
  await seedSpendingVolume(fx.admin);
}, 300_000);
afterAll(async () => {
  // `before` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

test('USG-284 a page at the design load reads, of 500,000 past operations, only today’s and those still open', async () => {
  const { result, plans } = await fx.planQueries((db) =>
    listUsageAccounts(db, { after: null, limit: 51 }),
  );

  assert.equal(result.length, 51);
  const [plan, ...others] = plans.filter(({ statement }) =>
    statement.includes('usage_operation AS operation'),
  );
  assert.ok(plan && others.length === 0, `${String(plans.length)} statements`);
  // Of the history: the operations, their calls and what their routes settled.
  const history = plan.reads.filter(({ table }) =>
    ['usage_operation', 'usage_allocation', 'usage_attempt'].includes(table),
  );
  assert.ok(history.length > 0, plan.text);
  for (const read of history) {
    assert.notEqual(read.index, null, plan.text);
    assert.ok(read.rows <= OPERATIONS_TODAY + OPERATIONS_OPEN, plan.text);
  }
  const meters = plan.reads.filter(({ table }) => table === 'usage_meter');
  for (const read of meters) {
    assert.notEqual(read.index, null, plan.text);
    assert.ok(read.rows <= OPERATIONS_OPEN, plan.text);
  }
});
