/**
 * Specification: the shared database stub (DB-46 to DB-50). It behaves like the real client for
 * what a case scripted, and refuses everything else.
 */
import assert from 'node:assert/strict';
import nodeTest, { test } from 'node:test';
import { and, eq, sql } from 'drizzle-orm';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  storedTable,
  type ExpectedStatement,
  type ScriptedDatabase,
} from '../../src/testing';
import type { Db } from '../../src/database';

const items = pgTable('items', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
});

const texts = (statements: readonly { text: string }[]) =>
  statements.map((s) => s.text.trim().split(/\s+/)[0]?.toLowerCase());

test('DB-46 the scripted db is a Db without a cast', () => {
  const scripted = scriptedDatabase();
  const db: Db = scripted.db;
  assert.ok(db);
});

test('DB-46 DB-47 execute returns the scripted rows and logs the statement', async () => {
  const scripted = scriptedDatabase([
    { statement: 'select', values: [7], answer: [{ n: 7 }] },
  ]);
  const result = await scripted.db.execute(sql`select ${7} as n`);
  assert.deepEqual(result.rows, [{ n: 7 }]);
  assert.equal(scripted.statements.length, 1);
  assert.deepEqual(scripted.statements[0]?.values, [7]);
});

test('DB-46 a query-builder select maps scripted rows by column order', async () => {
  const scripted = scriptedDatabase([
    { statement: 'from "items"', values: [1], answer: [{ id: 1, name: 'a' }] },
  ]);
  const rows = await scripted.db.select().from(items).where(eq(items.id, 1));
  assert.deepEqual(rows, [{ id: 1, name: 'a' }]);
  assert.match(scripted.statements[0]?.text ?? '', /select .* from "items"/);
  assert.deepEqual(scripted.statements[0]?.values, [1]);
});

test('DB-46 an insert returning yields the scripted row', async () => {
  const scripted = scriptedDatabase([
    { statement: 'insert into "items"', answer: [{ id: 2, name: 'b' }] },
  ]);
  const rows = await scripted.db
    .insert(items)
    .values({ id: 2, name: 'b' })
    .returning();
  assert.deepEqual(rows, [{ id: 2, name: 'b' }]);
  assert.match(scripted.statements[0]?.text ?? '', /^insert into "items"/);
});

test('DB-46 a transaction commits', async () => {
  const scripted = scriptedDatabase([{ statement: 'select 1' }]);
  const value = await scripted.db.transaction(async (tx) => {
    await tx.execute(sql`select 1`);
    return 'ok';
  });
  assert.equal(value, 'ok');
  assert.deepEqual(texts(scripted.statements), ['begin', 'select', 'commit']);
});

test('DB-46 a transaction rolls back when the callback throws', async () => {
  const scripted = scriptedDatabase();
  await assert.rejects(
    scripted.db.transaction(() => Promise.reject(new Error('boom'))),
    /boom/,
  );
  assert.deepEqual(texts(scripted.statements), ['begin', 'rollback']);
});

test('DB-47 a failing COMMIT reaches the caller as the cause of the query error', async () => {
  const lost = new Error('connection lost');
  const scripted = scriptedDatabase([
    { statement: 'select 1' },
    { statement: /^commit$/i, answer: lost },
  ]);
  await assert.rejects(
    scripted.db.transaction((tx) => tx.execute(sql`select 1`)),
    (error) => error instanceof Error && error.cause === lost,
  );
});

test('DB-46 a nested transaction uses a savepoint', async () => {
  const scripted = scriptedDatabase([{ statement: 'select 1' }]);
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
});

test('DB-47 a function that answers later holds the statement open until it resolves', async () => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const scripted = scriptedDatabase([
    {
      statement: 'select 1',
      answer: async () => {
        await held;
        return [{ n: 1 }];
      },
    },
  ]);
  let finished = false;
  const pending = scripted.db.execute(sql`select 1 as n`).then((result) => {
    finished = true;
    return result.rows;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(finished, false);
  release();
  assert.deepEqual(await pending, [{ n: 1 }]);
});

test('DB-47 an asynchronous Error answer rejects the call with that Error as the cause', async () => {
  const failure = new Error('connection lost');
  const scripted = scriptedDatabase([
    { statement: 'select 1', answer: () => Promise.resolve(failure) },
  ]);
  await assert.rejects(
    scripted.db.execute(sql`select 1`),
    (error: Error) => error.cause === failure,
  );
});

/** Runs a case over `expected` and returns what the stub reports when that case ends. */
async function endOfCase(
  expected: readonly ExpectedStatement[],
  run: (scripted: ScriptedDatabase) => unknown,
): Promise<string | undefined> {
  const ends: (() => void)[] = [];
  const hook = test.mock.method(nodeTest, 'after', (end: () => void) => {
    ends.push(end);
  });
  const scripted = scriptedDatabase(expected);
  hook.mock.restore();
  await run(scripted);
  try {
    ends.forEach((end) => {
      end();
    });
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

test('DB-48 a statement nobody scripted is refused by name, with its parameters', async () => {
  const end = await endOfCase([], async ({ db }) => {
    await assert.rejects(
      db.select().from(items).where(eq(items.id, 7)),
      (error: Error) => {
        assert.ok(error.cause instanceof Error);
        assert.match(error.cause.message, /from "items" where .* \[ 7 \]/);
        return true;
      },
    );
  });
  assert.match(end ?? '', /from "items"/, 'the case fails although it caught');
});

test('DB-48 a statement that lost its filter, or filters by something else, is refused', async () => {
  const expected = [{ statement: 'from "items"', values: [1, 'a'] }];
  const asked = ({ db }: ScriptedDatabase, id: number, name: string) =>
    db
      .select()
      .from(items)
      .where(and(eq(items.id, id), eq(items.name, name)));
  assert.equal(
    await endOfCase(expected, (scripted) => asked(scripted, 1, 'a')),
    undefined,
  );
  await endOfCase(expected, async (scripted) => {
    await assert.rejects(asked(scripted, 2, 'a'));
    await assert.rejects(scripted.db.select().from(items));
  });
});

test('DB-49 an answer nobody asked for fails the case and is named', async () => {
  const end = await endOfCase(
    [
      { statement: 'select 1' },
      { statement: 'from "items"', values: ['unread'], answer: [] },
    ],
    ({ db }) => db.execute(sql`select 1`),
  );
  assert.match(end ?? '', /never asked: from "items" \[ 'unread' \]/);
  assert.doesNotMatch(end ?? '', /select 1/);
});

test('DB-47 DB-49 an answer counted by times answers that often, then the next one does', async () => {
  const twice: ExpectedStatement[] = [
    { statement: 'select', times: 1, answer: [{ n: 1 }] },
    { statement: 'select', times: 1, answer: [{ n: 2 }] },
  ];
  const seen: unknown[] = [];
  const ask = async ({ db }: ScriptedDatabase) => {
    seen.push(...(await db.execute(sql`select n`)).rows);
  };
  assert.equal(
    await endOfCase(twice, async (scripted) => {
      await ask(scripted);
      await ask(scripted);
      assert.deepEqual(seen, [{ n: 1 }, { n: 2 }]);
    }),
    undefined,
  );
  assert.match(
    (await endOfCase([{ statement: 'select', times: 2 }], ask)) ?? '',
    /asked 1 of 2 times: select/,
  );
  await endOfCase([{ statement: 'select', times: 1 }], async (scripted) => {
    await ask(scripted);
    await assert.rejects(ask(scripted));
  });
});

test('DB-47 text is matched whatever its white space, and answers do not depend on the order asked', async () => {
  const { db, statements } = scriptedDatabase([
    { statement: 'select a from b', answer: [{ a: 1 }] },
    { statement: /^select c$/, answer: { rows: [], rowCount: 3 } },
  ]);
  assert.equal((await db.execute(sql`select c`)).rowCount, 3);
  const spaced = sql`
    select a
      from b`;
  assert.deepEqual((await db.execute(spaced)).rows, [{ a: 1 }]);
  assert.equal(statements.length, 2);
});

test('DB-46 the queries are the statements without transaction control', async () => {
  const scripted = scriptedDatabase([{ statement: 'select 1' }]);
  await scripted.db.transaction((tx) => tx.execute(sql`select 1`));
  assert.deepEqual(
    scripted.queries().map((s) => s.text),
    ['select 1'],
  );
});

test('DB-50 stored rows answer the columns a statement asks for, by name', async () => {
  const row = storedRow(items, { id: 3 });
  assert.deepEqual(row, { id: 3, name: null });
  const { db } = scriptedDatabase([
    {
      statement: 'from "items"',
      answer: storedRows([{ ...row, '"id" > 2': true }]),
    },
    { statement: 'insert into "items"', answer: storedRows([row]) },
  ]);
  assert.deepEqual(
    await db
      .select({ big: sql`"id" > 2`, name: items.name, id: items.id })
      .from(items),
    [{ big: true, name: null, id: 3 }],
  );
  assert.deepEqual(
    await db.insert(items).values({ id: 3, name: 'x' }).returning({
      id: items.id,
    }),
    [{ id: 3 }],
  );
});

test('DB-50 a column a stored row does not hold is an error, not an empty value', async () => {
  assert.throws(() => storedRow(items, { title: 'x' }), /"items".*title/);
  const end = await endOfCase(
    [{ statement: 'from "items"', answer: storedRows([{ id: 1 }]) }],
    ({ db }) => assert.rejects(db.select().from(items)),
  );
  assert.match(end ?? '', /name/);
});

test('DB-48 DB-49 an optional answer need not be asked, and what is not scripted is still refused', async () => {
  const expected = [
    { statement: 'select 1', optional: true },
    { statement: 'select 2', optional: true, answer: [{ n: 2 }] },
  ];
  assert.equal(
    await endOfCase(expected, async ({ db }) => {
      assert.deepEqual((await db.execute(sql`select 2`)).rows, [{ n: 2 }]);
    }),
    undefined,
  );
  const end = await endOfCase(expected, async ({ db }) => {
    await assert.rejects(db.execute(sql`select 3`));
  });
  assert.match(end ?? '', /no expected statement fits: select 3/);
  assert.doesNotMatch(end ?? '', /never asked/);
});

test('DB-51 a stored table answers every statement on it, and refuses one that names none of its rows', async () => {
  const row = storedRow(items, { id: 3, name: 'c' });
  const changed = { name: 'd' };
  assert.equal(
    await endOfCase([storedTable('items', [row], [3])], async ({ db }) => {
      const mine = eq(items.id, 3);
      assert.deepEqual(await db.select().from(items).where(mine), [row]);
      assert.deepEqual(
        await db.update(items).set(changed).where(mine).returning({
          name: items.name,
        }),
        [{ name: 'c' }],
      );
      await db.delete(items).where(mine);
      await db.insert(items).values({ id: 4, name: 'e' });
    }),
    undefined,
  );
  for (const lost of [
    ({ db }: ScriptedDatabase) => db.select().from(items),
    ({ db }: ScriptedDatabase) => db.update(items).set(changed),
    ({ db }: ScriptedDatabase) => db.delete(items).where(eq(items.id, 9)),
  ]) {
    const end = await endOfCase(
      [storedTable('items', [row], [3])],
      (scripted) => assert.rejects(async () => lost(scripted)),
    );
    assert.match(end ?? '', /names none of the rows of "items"/);
  }
  const other = await endOfCase([storedTable('item', [], [3])], ({ db }) =>
    assert.rejects(db.select().from(items).where(eq(items.id, 3))),
  );
  assert.match(other ?? '', /no expected statement fits/);
});

test('DB-50 stored rows give no rows to a write that returns none', async () => {
  const row = storedRow(items, { id: 3, name: 'c' });
  assert.equal(
    await endOfCase(
      [{ statement: 'update "items"', answer: storedRows([row]) }],
      async ({ db }) => {
        await db.update(items).set({ name: 'd' }).where(eq(items.id, 3));
      },
    ),
    undefined,
  );
});
