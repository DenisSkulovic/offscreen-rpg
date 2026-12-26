import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { sql } from 'drizzle-orm';
import { toSqlArray } from './drizzle.mapper.js';

test('AD-59 a list of strings is bound as one array, each value a parameter', async () => {
  const { db, statements } = scriptedDatabase([{ statement: 'select' }]);
  await db.execute(sql`select ${toSqlArray(["a'b", 'c'])}`);
  assert.equal(statements[0]?.text, 'select ARRAY[$1, $2]');
  assert.deepEqual(statements[0].values, ["a'b", 'c']);
});
