// How PostgreSQL reads a page of the catalogue among the collections of very many others. It
// protects the system invariant that no request is served by an unbounded read
// (docs/system/performance-and-capacity.md). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { z } from 'zod';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { createDocumentCollectionServices } from '../../src/index.js';
import { FEW, MANY, seedCatalogue } from '../fixtures/catalogue-volume.js';

const PAGE = 20;

let fx: TestDatabase;

beforeAll(async () => {
  fx = await createTestDatabase();
  await seedCatalogue(fx.admin);
});
afterAll(async () => {
  // `before` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

/** One page as the service reads it, and the plan of its one statement. */
async function page(userId: string, cursor?: string) {
  const { result, plans } = await fx.planQueries((db) =>
    createDocumentCollectionServices().catalogue.listCollections(
      db,
      { userId },
      { scope: 'mine', limit: PAGE, cursor },
    ),
  );
  assert.equal(result.kind, 'ok');
  const [plan, ...others] = plans;
  assert.ok(plan && others.length === 0, `${String(plans.length)} statements`);
  return { result, plan };
}

/** The member's collections in the order of the catalogue, selected directly. */
async function inOrder(userId: string, limit: number) {
  const { rows } = await fx.admin.query(
    `
      SELECT
        collection_id
      FROM
        collection_grant
        INNER JOIN collection_edition USING (collection_id)
      WHERE
        user_id = $1
        AND edition = 2
      ORDER BY
        title,
        collection_id
      LIMIT
        $2
    `,
    [userId, limit],
  );
  return z
    .array(z.object({ collection_id: z.string() }))
    .parse(rows)
    .map((row) => row.collection_id);
}

/**
 * Only the member's own grants are read, for each of them its collection, and the newest edition of
 * those that are not retired: no history is read, however long. The order is by a title of that
 * edition, so all of theirs are read and sorted.
 */
function assertReadsOwn(
  { plan }: Awaited<ReturnType<typeof page>>,
  own: number,
  retired: number,
) {
  assert.deepEqual(
    plan.reads.toSorted((a, b) => a.table.localeCompare(b.table)),
    [
      {
        table: 'collection_edition',
        index: 'collection_edition_pkey',
        rows: own,
      },
      {
        table: 'collection_grant',
        index: 'collection_grant_user_id_collection_id_idx',
        rows: own + retired,
      },
      {
        table: 'document_collection',
        index: 'document_collection_pkey',
        rows: own,
      },
    ],
    plan.text,
  );
  // A few pages of two indexes and two tables for each, never a table read whole.
  assert.ok(plan.pages < 10 * own, plan.text);
}

test('DC-48 a page of a member with a few collections reads those, nobody else’s and no history of a retired one', async () => {
  const first = await page('bob');

  assert.equal(first.result.items.length, PAGE);
  assertReadsOwn(first, FEW, 1);
});

test('DC-48 the pages of a member with thousands of collections read only theirs, in the same order', async () => {
  const first = await page('alice');
  const cursor = first.result.nextCursor;
  assert.ok(cursor !== undefined);

  const later = await page('alice', cursor);

  assert.deepEqual(
    [...first.result.items, ...later.result.items].map(
      (item) => item.collectionId,
    ),
    await inOrder('alice', 2 * PAGE),
  );
  assertReadsOwn(first, MANY, 0);
  assertReadsOwn(later, MANY, 0);
});
