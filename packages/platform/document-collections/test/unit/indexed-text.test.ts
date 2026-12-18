import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { ensureIndexed, pruneIndexed } from '../../src/search/indexed-text.js';

/** A real transaction over a scripted driver; the one lookup answers the digests already stored. */
async function withFakeTx<T>(
  presentDigests: string[],
  run: (tx: Tx) => Promise<T>,
) {
  const { db, statements } = scriptedDatabase((statement) =>
    statement.text.includes('select digest from collection_search_text')
      ? presentDigests.map((digest) => ({ digest }))
      : [],
  );
  await db.transaction(run);
  return statements
    .map((statement) => statement.text)
    .filter((text) => !/^\s*(begin|commit)\b/i.test(text));
}

const COLLECTION = '00000000-0000-4000-8000-000000000001';

test('ensureIndexed writes the text row and chunks for a missing digest only', async () => {
  const statements = await withFakeTx(['a'], (tx) =>
    ensureIndexed(
      tx,
      COLLECTION,
      new Map<string, string | undefined>([
        ['a', 'already indexed'],
        ['b', 'fresh text'],
      ]),
    ),
  );
  assert.equal(
    statements.filter((s) => s.includes('insert into collection_search_text'))
      .length,
    1,
  );
  assert.equal(
    statements.filter((s) => s.includes('insert into collection_search_chunk'))
      .length,
    1,
  );
});

test('ensureIndexed with every digest present writes nothing', async () => {
  const statements = await withFakeTx(['a'], (tx) =>
    ensureIndexed(tx, COLLECTION, new Map([['a', 'x']])),
  );
  assert.equal(
    statements.filter((s) => s.startsWith('\n    insert')).length,
    0,
  );
  assert.ok(!statements.some((s) => s.includes('insert into')));
});

test('pruneIndexed keeps open versions and eager-covered editions, and ignores no digests', async () => {
  const none = await withFakeTx([], (tx) => pruneIndexed(tx, COLLECTION, []));
  assert.equal(none.length, 0);

  const statements = await withFakeTx([], (tx) =>
    pruneIndexed(tx, COLLECTION, ['a']),
  );
  const [statement] = statements;
  assert.ok(statement?.includes('delete from collection_search_text'));
  assert.ok(statement?.includes('v.to_edition is null)'));
  assert.ok(statement?.includes("e.mode = 'eager'"));
});
