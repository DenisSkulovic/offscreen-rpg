import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { sql } from 'drizzle-orm';
import { toDrizzle, toSqlArray } from './drizzle.mapper.js';

test('AD-3 a database and a transaction are accepted as they are', async () => {
  const { db } = scriptedDatabase();
  assert.equal(toDrizzle(db), db);
  await db.transaction((tx) => {
    assert.equal(toDrizzle(tx), tx);
    return Promise.resolve();
  });
});

test('AD-3 anything that is not a Drizzle client is refused', () => {
  assert.throws(
    () => Reflect.apply(toDrizzle, undefined, [{ execute: () => [] }]),
    TypeError,
  );
});

test('AD-32 a list of strings is bound as one array, each value a parameter', async () => {
  const { db, statements } = scriptedDatabase([{ statement: 'select' }]);
  await toDrizzle(db).execute(sql`select ${toSqlArray(["a'b", 'c'])}`);
  assert.equal(statements[0]?.text, 'select ARRAY[$1, $2]');
  assert.deepEqual(statements[0].values, ["a'b", 'c']);
});
