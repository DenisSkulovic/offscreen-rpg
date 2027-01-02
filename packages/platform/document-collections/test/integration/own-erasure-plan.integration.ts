// How PostgreSQL finds the collections of one account alone, for one who has thousands among very
// many others. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { createDocumentCollectionServices } from '../../src/index.js';
import { seedCatalogue } from '../fixtures/catalogue-volume.js';

type QueryPlan = Awaited<
  ReturnType<TestDatabase['planQueries']>
>['plans'][number];

const CALL = 100;
/** Memberships of each account that are not its own, and sort before every one that is. */
const SHARED = 200;
const PUBLIC = 100;
const OTHERS_USE = SHARED + PUBLIC;

let fx: TestDatabase;

/**
 * Gives the account shared and public collections whose ids come first in its index, so that a
 * call has to pass all of them to reach its own.
 */
async function seedUsedByOthers(account: string, prefix: string) {
  await fx.admin.query(`
    SET session_replication_role = replica;

    CREATE TEMPORARY TABLE used AS
    SELECT
      ('${prefix}-0000-4000-8000-' || lpad(number::text, 12, '0'))::uuid AS collection_id,
      number > ${String(SHARED)} AS is_public
    FROM
      generate_series(1, ${String(OTHERS_USE)}) AS number;

    INSERT INTO
      document_collection (id, creator_user_id, creation_operation_id, creation_digest, mode, is_public)
    SELECT
      collection_id,
      '${account}',
      gen_random_uuid(),
      repeat('0', 64),
      'ordinary',
      is_public
    FROM
      used;

    INSERT INTO
      collection_grant (collection_id, user_id, role)
    SELECT
      collection_id,
      '${account}',
      'owner'
    FROM
      used;

    INSERT INTO
      collection_grant (collection_id, user_id, role)
    SELECT
      collection_id,
      'companion',
      'reader'
    FROM
      used
    WHERE
      NOT is_public;

    DROP TABLE used;

    SET session_replication_role = origin;

    ANALYZE document_collection, collection_grant;
  `);
}

beforeAll(async () => {
  fx = await createTestDatabase();
  await seedCatalogue(fx.admin);
  await seedUsedByOthers('alice', '00000000');
  await seedUsedByOthers('carol', '00000001');
});
afterAll(async () => {
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

/** One call, and the plans of the statements that looked for its collections. */
async function call(userId: string) {
  const { result, plans } = await fx.planQueries((db) =>
    createDocumentCollectionServices().ownCollections.eraseOwnCollections(db, {
      userId,
    }),
  );
  const finding = plans.filter(({ statement }) =>
    statement.includes('ORDER BY'),
  );
  return { result, finding };
}

/**
 * The account's memberships are passed in the order of its index, `memberships` of them, and
 * every other read is a probe by a key: the cost stays with what the account has.
 */
function assertBoundToMemberships(plan: QueryPlan, memberships: number) {
  const own = plan.reads.filter(
    ({ index }) => index === 'collection_grant_user_id_collection_id_idx',
  );
  assert.deepEqual(
    own.map(({ table, rows }) => ({ table, rows })),
    [{ table: 'collection_grant', rows: memberships }],
    plan.text,
  );
  const probes = plan.reads.filter((read) => !own.includes(read));
  assert.deepEqual(
    [...new Set(probes.map(({ index }) => index))].sort(),
    ['collection_grant_pkey', 'document_collection_pkey'],
    plan.text,
  );
  // A few pages of two indexes and a table for each membership that was passed.
  assert.ok(plan.pages < 10 * memberships, plan.text);
}

test('DC-194 one call passes the memberships that others use, in the account’s index, and reads no other', async () => {
  const { result, finding } = await call('alice');

  assert.deepEqual(result, { kind: 'erased', erased: CALL, more: true });
  const [first] = finding;
  assert.ok(first, 'no statement that finds them');
  assertBoundToMemberships(first, OTHERS_USE + CALL);
  // The index gives the order, so the page ends when it is full.
  assert.equal(first.sorts, false, first.text);
});

test('DC-194 a call for an account with none of its own left reads its memberships and no other', async () => {
  const { result, finding } = await call('carol');

  assert.deepEqual(result, { kind: 'erased', erased: 0, more: false });
  assert.equal(finding.length, 2);
  // With so few, PostgreSQL may sort the none that it keeps: the bound is what counts.
  for (const plan of finding) {
    assertBoundToMemberships(plan, OTHERS_USE);
  }
});
