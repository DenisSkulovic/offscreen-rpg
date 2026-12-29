// How PostgreSQL reads a page of the profiles a person may choose, among very many of others. It
// protects the system invariant that no request is served by an unbounded read
// (docs/system/performance-and-capacity.md). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, onTestFinished, test } from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { createStorytellerServices } from '../../src/index.js';
import { seedCatalogueVolume } from '../fixtures/catalogue-volume.js';

const PAGE = 20;
/** One more than the page shows, which says that another page follows. */
const READ = PAGE + 1;
const BUILTINS = 4;

let fx: TestDatabase;

beforeAll(async () => {
  fx = await createTestDatabase();
  await seedCatalogueVolume(fx.admin);
});
afterAll(async () => {
  // `before` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

/** One page as the service reads it, and the plan of its one statement. */
async function page(actorId: string, cursor?: string, database = fx) {
  const { result, plans } = await database.planQueries((db) =>
    createStorytellerServices().reading.listSelectable(db, actorId, {
      limit: PAGE,
      ...(cursor === undefined ? {} : { cursor }),
    }),
  );
  assert.ok('items' in result);
  const [plan, ...others] = plans;
  assert.ok(plan && others.length === 0, `${String(plans.length)} statements`);
  return { result, plan };
}

/**
 * The built-ins, the person's own memberships with their profiles one by one, and one revision for
 * each entry that the page takes. No profile or revision of anybody else is read.
 */
function assertReadsOnly(
  { plan }: Awaited<ReturnType<typeof page>>,
  expected: {
    memberships: number;
    owned: readonly [atLeast: number, atMost: number];
    entries: number;
  },
) {
  const own = plan.reads.find(
    (read) => read.index === 'storyteller_profile_pkey',
  );
  const [atLeast, atMost] = expected.owned;
  assert.equal(own?.table, 'storyteller_profile', plan.text);
  assert.ok(own.rows >= atLeast && own.rows <= atMost, plan.text);
  assert.deepEqual(
    plan.reads
      .filter((read) => read !== own)
      .sort((a, b) => a.table.localeCompare(b.table)),
    [
      {
        table: 'storyteller_profile',
        index: 'storyteller_profile_builtin_key_key',
        rows: BUILTINS,
      },
      {
        table: 'storyteller_profile_member',
        index: 'storyteller_profile_member_user_id_idx',
        rows: expected.memberships,
      },
      {
        table: 'storyteller_profile_revision',
        index: 'storyteller_profile_revision_profile_id_revision_key',
        rows: expected.entries,
      },
    ],
    plan.text,
  );
}

test('STL-97 a person with few profiles is offered them without a read of anybody else’s', async () => {
  const first = await page('few');

  assert.equal(first.result.items.length, BUILTINS + 3);
  assertReadsOnly(first, {
    memberships: 103,
    owned: [3, 3],
    entries: BUILTINS + 3,
  });
  assert.ok(first.plan.pages < 600, first.plan.text);
});

test('STL-97 a person with very many profiles is offered a page without a read of anybody else’s', async () => {
  const first = await page('many');

  assert.equal(first.result.items.length, PAGE);
  assertReadsOnly(first, {
    memberships: 1000,
    owned: [1000, 1000],
    entries: READ,
  });
  assert.ok(first.plan.pages < 5000, first.plan.text);
});

test('STL-97 STL-64 a later page reads one revision for each of its entries', async () => {
  const first = await page('many');
  const cursor = first.result.nextCursor;
  assert.ok(cursor);

  const later = await page('many', cursor);

  assert.equal(later.result.items.length, PAGE);
  // The built-ins stand before the cursor: their index is read and their rows are dropped.
  // Each of the 1,000 own profiles is looked up and those of the first page are dropped there.
  // PostgreSQL gives the rows of the lookups as a rounded average, so their number is not exact.
  assertReadsOnly(later, {
    memberships: 1000,
    owned: [950, 1000],
    entries: READ,
  });
  assert.ok(later.plan.pages < 5000, later.plan.text);
});

test('STL-97 with statistics from before anybody made a profile, one’s own profiles are still looked up by their ids', async () => {
  const stale = await createTestDatabase();
  onTestFinished(() => stale.close());
  await seedCatalogueVolume(stale.admin, {
    statisticsBeforeCustomProfiles: true,
  });
  await stale.admin.query(`
    UPDATE storyteller_profile
    SET
      is_archived = TRUE
    WHERE
      id = (
        SELECT
          profile_id
        FROM
          storyteller_profile_member
        WHERE
          user_id = 'few'
          AND role = 'OWNER'
        LIMIT
          1
      )
  `);

  const first = await page('few', undefined, stale);

  assert.equal(first.result.items.length, BUILTINS + 2);
  // The read of the built-ins is not asserted: with such statistics it scans the whole table.
  const through = (index: string) =>
    first.plan.reads.filter((read) => read.index === index);
  assert.ok(
    through('storyteller_profile_builtin_key_key').every(
      (read) => read.rows <= BUILTINS,
    ),
    first.plan.text,
  );
  const [own] = through('storyteller_profile_pkey');
  assert.ok(own && own.rows <= 3, first.plan.text);
});
