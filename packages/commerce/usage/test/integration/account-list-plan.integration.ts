// How PostgreSQL reads a page of the accounts at the design load, with a long history of spending
// (docs/system/performance-and-capacity.md). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { listUsageAccounts } from '../fixtures/administration.js';
import {
  ESTIMATES_DUE,
  OPERATIONS_TODAY,
  seedSpendingVolume,
} from '../fixtures/volume.js';

const PAGE = 51;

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

test('USG-298 a page at the design load reads, of 500,000 past operations, only today’s and those with an estimate to check, none that only holds money', async () => {
  const { result, plans } = await fx.planQueries((db) =>
    listUsageAccounts(db, { after: null, limit: PAGE }),
  );

  assert.equal(result.length, PAGE);
  for (const plan of plans) {
    const shown = `${plan.statement}\n${plan.text}`;
    for (const read of plan.reads) {
      // Of the history: the operations, their calls and what their routes settled.
      if (
        ['usage_operation', 'usage_allocation', 'usage_attempt'].includes(
          read.table,
        )
      ) {
        assert.notEqual(read.index, null, shown);
        assert.ok(read.rows <= OPERATIONS_TODAY + ESTIMATES_DUE, shown);
      }
      if (read.table === 'usage_meter') {
        assert.notEqual(read.index, null, shown);
        assert.ok(read.rows <= PAGE, shown);
      }
    }
  }
  assert.ok(
    result.some(({ modes }) => modes.live.provisionalMicrousd > 0n),
    'the page shows an estimate to check',
  );
});
