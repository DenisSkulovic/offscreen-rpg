// How PostgreSQL reads a content search of a large Library among very many others: the words of
// one edition, and the text of the hits shown alone. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { createDocumentCollectionServices } from '../../src/index.js';
import {
  LARGE,
  LARGE_ID,
  seedSearchVolume,
} from '../fixtures/search-volume.js';

const PAGE = 20;

let fx: TestDatabase;

beforeAll(async () => {
  fx = await createTestDatabase();
  await seedSearchVolume(fx.admin);
});
afterAll(async () => {
  // `before` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

/** One search of the large Library, and the plan of its statement. */
async function search(query: string) {
  const { result, plans } = await fx.planQueries((db) =>
    createDocumentCollectionServices().search.searchDocuments(
      db,
      { collectionId: LARGE_ID, edition: 1 },
      {
        query,
        mode: 'content',
        limit: PAGE,
        authorize: () => Promise.resolve(),
      },
    ),
  );
  assert.ok(result.kind === 'ok' && result.incomplete === undefined);
  const plan = plans.find(({ statement }) => statement.includes('to_tsquery'));
  assert.ok(plan, `${String(plans.length)} statements`);
  return { result, plan };
}

function readsOf(
  { plan }: Awaited<ReturnType<typeof search>>,
  table: string,
): [string | null, number][] {
  return plan.reads
    .filter((read) => read.table === table)
    .map((read) => [read.index, read.rows]);
}

test('DC-50 DC-89 a search for a word of every piece reads the pieces of its Library once, and the text of its page', async () => {
  const found = await search('the ember');

  assert.equal(found.result.items.length, PAGE);
  // The other 20,000 pieces hold `the` as well. They are not read: the pieces come by the key
  // of their Library, alone or beside the index of the words.
  const [pieces, page] = readsOf(found, 'collection_search_chunk');
  assert.match(String(pieces?.[0]), /^collection_search_chunk_pkey/);
  assert.equal(pieces?.[1], 2 * LARGE);
  assert.deepEqual(page, ['collection_search_chunk_pkey', PAGE + 1]);
  assert.deepEqual(readsOf(found, 'collection_search_text'), [
    ['collection_search_text_pkey', PAGE + 1],
  ]);
  assert.deepEqual(readsOf(found, 'stored_text'), [
    ['stored_text_pkey', PAGE + 1],
  ]);
});
