import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';

import {
  items,
  scriptedCase as setup,
} from '../../test/fixtures/scripted-case.js';
import { storedRow, storedRows } from './stored-rows.mapper.js';

test('DB-65 a stored row is a whole row, null where no value is given', () => {
  const row = storedRow(items, { id: 3 });

  expect(row).toStrictEqual({ id: 3, name: null });
});

test('DB-50 stored rows answer the columns a statement selects, by name', async () => {
  const row = { id: 3, name: null, '"id" > 2': true };
  const { db } = setup([
    { statement: 'from "items"', answer: storedRows([row]) },
  ]);

  const rows = await db
    .select({ big: sql`"id" > 2`, name: items.name, id: items.id })
    .from(items);

  expect(rows).toStrictEqual([{ big: true, name: null, id: 3 }]);
});

test('DB-50 stored rows answer the columns a write returns', async () => {
  const { db } = setup([
    {
      statement: 'insert into "items"',
      answer: storedRows([{ id: 3, name: null }]),
    },
  ]);

  const rows = await db
    .insert(items)
    .values({ id: 3, name: 'x' })
    .returning({ id: items.id });

  expect(rows).toStrictEqual([{ id: 3 }]);
});

test('DB-65 a value for a column the table does not have is an error', () => {
  const making = () => storedRow(items, { title: 'x' });

  expect(making).toThrow(/"items".*title/);
});

test('DB-63 a column a stored row does not hold is an error, not an empty value', async () => {
  const { db, end } = setup([
    { statement: 'from "items"', answer: storedRows([{ id: 1 }]) },
  ]);

  const query = db.select().from(items);

  await expect(query).rejects.toHaveProperty(
    'cause.message',
    expect.stringContaining('name'),
  );
  expect(end()).toMatch(/name/);
});

test('DB-50 stored rows give no rows to a write that returns none', async () => {
  const row = storedRow(items, { id: 3, name: 'c' });
  const { db, end } = setup([
    { statement: 'update "items"', answer: storedRows([row]) },
  ]);

  await db.update(items).set({ name: 'd' }).where(eq(items.id, 3));

  expect(end()).toBeUndefined();
});
