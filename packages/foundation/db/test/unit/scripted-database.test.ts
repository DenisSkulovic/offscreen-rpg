/**
 * The shared scripted-driver fixture: a real Drizzle `Db` over a scripted pg driver. These
 * tests prove the fixture behaves like the real client for the calls unit tests rely on.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import { scriptedDatabase } from '../../src/testing/scripted-database';
import type { Db } from '../../src/database';

const items = pgTable('items', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
});

const texts = (statements: readonly { text: string }[]) =>
  statements.map((s) => s.text.trim().split(/\s+/)[0]?.toLowerCase());

test('the scripted db is a Db without a cast', async () => {
  const scripted = scriptedDatabase(() => []);
  const db: Db = scripted.db;
  assert.ok(db);
  await scripted.close();
});

test('execute returns the scripted rows and logs the statement', async () => {
  const scripted = scriptedDatabase(() => [{ n: 7 }]);
  const result = await scripted.db.execute(sql`select ${7} as n`);
  assert.deepEqual(result.rows, [{ n: 7 }]);
  assert.equal(scripted.statements.length, 1);
  assert.deepEqual(scripted.statements[0]?.values, [7]);
  await scripted.close();
});

test('a query-builder select maps scripted rows by column order', async () => {
  const scripted = scriptedDatabase(() => [{ id: 1, name: 'a' }]);
  const rows = await scripted.db.select().from(items).where(eq(items.id, 1));
  assert.deepEqual(rows, [{ id: 1, name: 'a' }]);
  assert.match(scripted.statements[0]?.text ?? '', /select .* from "items"/);
  assert.deepEqual(scripted.statements[0]?.values, [1]);
  await scripted.close();
});

test('an insert returning yields the scripted row', async () => {
  const scripted = scriptedDatabase(() => [{ id: 2, name: 'b' }]);
  const rows = await scripted.db
    .insert(items)
    .values({ id: 2, name: 'b' })
    .returning();
  assert.deepEqual(rows, [{ id: 2, name: 'b' }]);
  assert.match(scripted.statements[0]?.text ?? '', /^insert into "items"/);
  await scripted.close();
});

test('a transaction commits', async () => {
  const scripted = scriptedDatabase(() => []);
  const value = await scripted.db.transaction(async (tx) => {
    await tx.execute(sql`select 1`);
    return 'ok';
  });
  assert.equal(value, 'ok');
  assert.deepEqual(texts(scripted.statements), ['begin', 'select', 'commit']);
  await scripted.close();
});

test('a transaction rolls back when the callback throws', async () => {
  const scripted = scriptedDatabase(() => []);
  await assert.rejects(
    scripted.db.transaction(() => Promise.reject(new Error('boom'))),
    /boom/,
  );
  assert.deepEqual(texts(scripted.statements), ['begin', 'rollback']);
  await scripted.close();
});

test('a failing COMMIT reaches the caller as the cause of the query error', async () => {
  const lost = new Error('connection lost');
  const scripted = scriptedDatabase(({ text: statement }) =>
    statement.trim().toLowerCase() === 'commit' ? lost : [],
  );
  await assert.rejects(
    scripted.db.transaction((tx) => tx.execute(sql`select 1`)),
    (error) => error instanceof Error && error.cause === lost,
  );
  await scripted.close();
});

test('a nested transaction uses a savepoint', async () => {
  const scripted = scriptedDatabase(() => []);
  await scripted.db.transaction(async (tx) => {
    await tx.transaction((inner) => inner.execute(sql`select 1`));
  });
  assert.deepEqual(texts(scripted.statements), [
    'begin',
    'savepoint',
    'select',
    'release',
    'commit',
  ]);
  await scripted.close();
});

test('a handler that answers later holds the statement open until it resolves', async () => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const scripted = scriptedDatabase(async () => {
    await held;
    return [{ n: 1 }];
  });
  let finished = false;
  const pending = scripted.db.execute(sql`select 1 as n`).then((result) => {
    finished = true;
    return result.rows;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(finished, false);
  release();
  assert.deepEqual(await pending, [{ n: 1 }]);
  await scripted.close();
});

test('an asynchronous Error answer rejects the call with that Error as the cause', async () => {
  const failure = new Error('connection lost');
  const scripted = scriptedDatabase(() => Promise.resolve(failure));
  await assert.rejects(
    scripted.db.execute(sql`select 1`),
    (error: Error) => error.cause === failure,
  );
  await scripted.close();
});
