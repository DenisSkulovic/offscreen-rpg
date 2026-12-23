import { test } from 'node:test';
import type { Tx } from '@offscreen/db';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { createIndexingServices } from '../../src/document-collections.module.js';

const indexing = createIndexingServices();

const COLLECTION = '00000000-0000-4000-8000-000000000001';

/** The lookup of `asked` texts, which finds `present` ones already indexed. */
const alreadyIndexed = (
  asked: string[],
  present: string[],
): ExpectedStatement => ({
  statement: 'select text_id from collection_search_text',
  values: [COLLECTION, asked],
  answer: present.map((id) => ({ text_id: id })),
});

const inTransaction = (
  expected: ExpectedStatement[],
  run: (tx: Tx) => Promise<unknown>,
) => scriptedDatabase(expected).db.transaction(run);

test('ensureIndexed writes the text row and chunks for a missing text id only', async () => {
  await inTransaction(
    [
      alreadyIndexed(['a', 'b'], ['a']),
      ...['collection_search_text', 'collection_search_chunk'].map((table) => ({
        statement: `insert into ${table} `,
        values: [COLLECTION, 'b', 'fresh text'],
        times: 1,
      })),
    ],
    (tx) =>
      indexing.searchIndex.ensureIndexed(
        tx,
        COLLECTION,
        new Map<string, string | undefined>([
          ['a', 'already indexed'],
          ['b', 'fresh text'],
        ]),
      ),
  );
});

test('ensureIndexed with every text id present writes nothing', async () => {
  await inTransaction([alreadyIndexed(['a'], ['a'])], (tx) =>
    indexing.searchIndex.ensureIndexed(tx, COLLECTION, new Map([['a', 'x']])),
  );
});

test('pruneIndexed keeps open versions and eager-covered editions, and ignores no text ids', async () => {
  await inTransaction([], (tx) =>
    indexing.searchIndex.pruneIndexed(tx, COLLECTION, []),
  );
  await inTransaction(
    [
      {
        statement:
          /^delete from collection_search_text .*v\.to_edition is null\).*e\.mode = 'eager'/,
        values: [COLLECTION, ['a']],
      },
    ],
    (tx) => indexing.searchIndex.pruneIndexed(tx, COLLECTION, ['a']),
  );
});
