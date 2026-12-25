/**
 * Specification: the shared database stub (DB-46 to DB-49). It behaves like the real client for
 * what a case scripted, and refuses everything else.
 */
import { and, eq, sql } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';

import {
  commandsOf,
  items,
  scriptedCase as setup,
} from '../../test/fixtures/scripted-case.js';
import type { Db } from '../connection/database.client.js';
import { scriptedDatabase } from './scripted-database.module.js';

const ONE = sql`
  SELECT
    1
`;
const ONE_AS_TOTAL = sql`
  SELECT
    1 AS total
`;
const TOTAL = sql`
  SELECT
    total
`;

test('DB-46 the scripted db is a Db without a cast', () => {
  const scripted = scriptedDatabase();

  const db: Db = scripted.db;

  expect(db).toBe(scripted.db);
});

test('DB-46 DB-47 DB-62 execute returns the scripted rows and logs the statement', async () => {
  const { db, statements } = setup([
    { statement: 'SELECT', values: [7], answer: [{ n: 7 }] },
  ]);

  const result = await db.execute(sql`
  SELECT
    ${7} AS total
`);

  expect(result.rows).toStrictEqual([{ n: 7 }]);
  expect(statements).toHaveLength(1);
  expect(statements[0]?.values).toStrictEqual([7]);
});

test('DB-46 a query-builder select maps scripted rows by column order', async () => {
  const { db, statements } = setup([
    { statement: 'from "items"', values: [1], answer: [{ id: 1, name: 'a' }] },
  ]);

  const rows = await db.select().from(items).where(eq(items.id, 1));

  expect(rows).toStrictEqual([{ id: 1, name: 'a' }]);
  expect(statements[0]?.text).toMatch(/select .* from "items"/);
  expect(statements[0]?.values).toStrictEqual([1]);
});

test('DB-46 an insert returning yields the scripted row', async () => {
  const { db, statements } = setup([
    { statement: 'insert into "items"', answer: [{ id: 2, name: 'b' }] },
  ]);

  const rows = await db.insert(items).values({ id: 2, name: 'b' }).returning();

  expect(rows).toStrictEqual([{ id: 2, name: 'b' }]);
  expect(statements[0]?.text).toMatch(/^insert into "items"/);
});

test('DB-46 a transaction commits', async () => {
  const { db, statements } = setup([{ statement: 'SELECT 1' }]);

  const value = await db.transaction(async (tx) => {
    await tx.execute(ONE);
    return 'ok';
  });

  expect(value).toBe('ok');
  expect(commandsOf(statements)).toStrictEqual(['begin', 'select', 'commit']);
});

test('DB-46 a transaction rolls back when the callback throws', async () => {
  const { db, statements } = setup([]);

  const transaction = db.transaction(() => Promise.reject(new Error('boom')));

  await expect(transaction).rejects.toThrow('boom');
  expect(commandsOf(statements)).toStrictEqual(['begin', 'rollback']);
});

test('DB-62 a failing COMMIT reaches the caller as the cause of the query error', async () => {
  const lost = new Error('connection lost');
  const { db } = setup([
    { statement: 'SELECT 1' },
    { statement: /^commit$/i, answer: lost },
  ]);

  const error: unknown = await db
    .transaction((tx) => tx.execute(ONE))
    .catch((caught: unknown) => caught);

  expect(error).toBeInstanceOf(Error);
  expect(Reflect.get(Object(error), 'cause')).toBe(lost);
});

test('DB-46 a nested transaction uses a savepoint', async () => {
  const { db, statements } = setup([{ statement: 'SELECT 1' }]);

  await db.transaction(async (tx) => {
    await tx.transaction((inner) => inner.execute(ONE));
  });

  expect(commandsOf(statements)).toStrictEqual([
    'begin',
    'savepoint',
    'select',
    'release',
    'commit',
  ]);
});

test('DB-62 a function that answers later holds the statement open until it resolves', async () => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { db } = setup([
    {
      statement: 'SELECT 1',
      answer: async () => {
        await held;
        return [{ n: 1 }];
      },
    },
  ]);
  const answered = vi.fn();

  const pending = db.execute(ONE_AS_TOTAL).then((result) => {
    answered();
    return result.rows;
  });

  await new Promise((resolve) => setImmediate(resolve));
  expect(answered.mock.calls).toStrictEqual([]);
  release();
  await expect(pending).resolves.toStrictEqual([{ n: 1 }]);
});

test('DB-62 an asynchronous Error answer rejects the call with that Error as the cause', async () => {
  const failure = new Error('connection lost');
  const { db } = setup([
    { statement: 'SELECT 1', answer: () => Promise.resolve(failure) },
  ]);

  const error: unknown = await db
    .execute(ONE)
    .catch((caught: unknown) => caught);

  expect(Reflect.get(Object(error), 'cause')).toBe(failure);
});

test('DB-48 a statement nobody scripted is refused by name, with its parameters, and fails the case that caught it', async () => {
  const { db, end } = setup([]);

  const query = db.select().from(items).where(eq(items.id, 7));

  await expect(query).rejects.toHaveProperty(
    'cause.message',
    expect.stringMatching(/from "items" where .* \[ 7 \]/),
  );
  expect(end()).toMatch(/from "items"/);
});

test('DB-48 a statement with the expected filter is answered', async () => {
  const { db, end } = setup([{ statement: 'from "items"', values: [1, 'a'] }]);

  await db
    .select()
    .from(items)
    .where(and(eq(items.id, 1), eq(items.name, 'a')));

  expect(end()).toBeUndefined();
});

test('DB-48 a statement that filters by something else is refused', async () => {
  const { db } = setup([{ statement: 'from "items"', values: [1, 'a'] }]);

  const query = db
    .select()
    .from(items)
    .where(and(eq(items.id, 2), eq(items.name, 'a')));

  await expect(query).rejects.toHaveProperty(
    'cause.message',
    expect.stringContaining('no expected statement fits'),
  );
});

test('DB-48 a statement that lost its filter is refused', async () => {
  const { db } = setup([{ statement: 'from "items"', values: [1, 'a'] }]);

  const query = db.select().from(items);

  await expect(query).rejects.toHaveProperty(
    'cause.message',
    expect.stringContaining('no expected statement fits'),
  );
});

test('DB-49 an answer nobody asked for fails the case and is named', async () => {
  const { db, end } = setup([
    { statement: 'SELECT 1' },
    { statement: 'from "items"', values: ['unread'], answer: [] },
  ]);

  await db.execute(ONE);

  const report = end();
  expect(report).toMatch(/never asked: from "items" \[ 'unread' \]/);
  expect(report).not.toMatch(/SELECT 1/);
});

test('DB-61 DB-49 an answer counted by times answers that often, then the next one does', async () => {
  const { db, end } = setup([
    { statement: 'SELECT', times: 1, answer: [{ n: 1 }] },
    { statement: 'SELECT', times: 1, answer: [{ n: 2 }] },
  ]);

  const first = await db.execute(TOTAL);
  const second = await db.execute(TOTAL);

  expect([first.rows, second.rows]).toStrictEqual([[{ n: 1 }], [{ n: 2 }]]);
  expect(end()).toBeUndefined();
});

test('DB-49 an answer asked fewer times than counted fails the case', async () => {
  const { db, end } = setup([{ statement: 'SELECT', times: 2 }]);

  await db.execute(TOTAL);

  expect(end()).toMatch(/asked 1 of 2 times: SELECT/);
});

test('DB-61 an answer counted by times answers no more often', async () => {
  const { db } = setup([{ statement: 'SELECT', times: 1 }]);
  await db.execute(TOTAL);

  const again = db.execute(TOTAL);

  await expect(again).rejects.toHaveProperty(
    'cause.message',
    expect.stringContaining('no expected statement fits'),
  );
});

test('DB-48 DB-49 the check is registered for the end of the case by the call itself', async () => {
  const checks: (() => unknown)[] = [];
  // Where `@offscreen/config/case-end` finds Vitest's own hooks (CFG-21).
  vi.stubGlobal(
    Symbol.for('@offscreen/config/case-end'),
    (check: () => unknown) => checks.push(check),
  );

  const { db } = scriptedDatabase([{ statement: 'SELECT 1' }]);

  await expect(
    db.execute(sql`
  SELECT
    2
`),
  ).rejects.toHaveProperty(
    'cause.message',
    'no expected statement fits: SELECT 2',
  );
  expect(checks).toHaveLength(1);
  expect(() => checks[0]?.()).toThrow(
    /no expected statement fits: SELECT 2[^]*never asked: SELECT 1/,
  );
});

test('DB-47 DB-61 DB-62 text is matched whatever its white space, and answers do not depend on the order asked', async () => {
  const { db, statements } = setup([
    { statement: 'SELECT a FROM b', answer: [{ a: 1 }] },
    { statement: /^SELECT c$/, answer: { rows: [], rowCount: 3 } },
  ]);
  const spaced = sql`
    SELECT
      a
    FROM
      b
  `;

  const counted = await db.execute(sql`
  SELECT
    c
`);
  const read = await db.execute(spaced);

  expect(counted.rowCount).toBe(3);
  expect(read.rows).toStrictEqual([{ a: 1 }]);
  expect(statements).toHaveLength(2);
});

test('DB-46 the queries are the statements without transaction control', async () => {
  const { db, queries } = setup([{ statement: 'SELECT 1' }]);

  await db.transaction((tx) => tx.execute(ONE));

  expect(
    queries().map((s) => s.text.trim().replaceAll(/\s+/g, ' ')),
  ).toStrictEqual(['SELECT 1']);
});

test('DB-48 DB-49 an optional answer need not be asked', async () => {
  const { db, end } = setup([
    { statement: 'SELECT 1', optional: true },
    { statement: 'SELECT 2', optional: true, answer: [{ n: 2 }] },
  ]);

  const result = await db.execute(sql`
  SELECT
    2
`);

  expect(result.rows).toStrictEqual([{ n: 2 }]);
  expect(end()).toBeUndefined();
});

test('DB-48 what is not scripted is still refused beside optional answers', async () => {
  const { db, end } = setup([
    { statement: 'SELECT 1', optional: true },
    { statement: 'SELECT 2', optional: true, answer: [{ n: 2 }] },
  ]);

  await expect(
    db.execute(sql`
  SELECT
    3
`),
  ).rejects.toHaveProperty(
    'cause.message',
    'no expected statement fits: SELECT 3',
  );

  const report = end();
  expect(report).toMatch(/no expected statement fits: SELECT 3/);
  expect(report).not.toMatch(/never asked/);
});
