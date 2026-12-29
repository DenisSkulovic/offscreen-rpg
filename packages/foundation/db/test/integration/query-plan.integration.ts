// The plan of a statement that the code really sends: DB-85 and DB-86, on the real server. Needs
// DB_TEST_ADMIN_URL; DB_TEST_MIGRATIONS is set by vitest.config.ts to test/fixtures/test-database.
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { onTestFinished, test } from 'vitest';
import { createTestDatabase } from '../../src/test-database/test-database.module.js';

const ITEMS = 20_000;

/** A database of its own, whose items carry an index on their label. */
async function itemDatabase() {
  const database = await createTestDatabase();
  onTestFinished(() => database.close());
  await database.admin.query(`
    INSERT INTO
      item (id, label)
    SELECT
      number,
      'label ' || number
    FROM
      generate_series(1, ${String(ITEMS)}) AS number;

    CREATE INDEX item_label_idx ON item (label);

    ANALYZE item;
  `);
  return database;
}

test('DB-86 a lookup reads only its rows through the index, and every row once the index is gone', async () => {
  const database = await itemDatabase();
  const lookUp = () =>
    database.planQueries((db) =>
      db.execute(sql`
        SELECT
          id
        FROM
          item
        WHERE
          label = ${'label 7'}
      `),
    );

  const indexed = await lookUp();
  await database.admin.query('DROP INDEX item_label_idx');
  const unindexed = await lookUp();

  assert.deepEqual(indexed.plans[0]?.reads, [
    { table: 'item', index: 'item_label_idx', rows: 1 },
  ]);
  assert.ok(indexed.plans[0].pages < 10, indexed.plans[0].text);
  assert.deepEqual(unindexed.plans[0]?.reads, [
    { table: 'item', index: null, rows: ITEMS },
  ]);
});

test('DB-85 each statement of a transaction has its plan, and planning a change does not make it again', async () => {
  const database = await itemDatabase();

  const { result, plans } = await database.planQueries((db) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE item
        SET
          weight = coalesce(weight, 0) + 1
        WHERE
          id = ${7}
      `);
      await tx.execute(sql`
        SELECT
          label
        FROM
          item
        ORDER BY
          weight
      `);
      return 'done';
    }),
  );
  const { rows } = await database.admin.query(`
    SELECT
      weight
    FROM
      item
    WHERE
      id = 7
  `);

  assert.equal(result, 'done');
  assert.deepEqual(
    plans.map((plan) => [plan.reads, plan.sorts]),
    [
      [[{ table: 'item', index: 'item_pkey', rows: 1 }], false],
      [[{ table: 'item', index: null, rows: ITEMS }], true],
    ],
  );
  assert.match(plans[0]?.statement ?? '', /^\s*UPDATE item/);
  assert.deepEqual(rows, [{ weight: 1 }]);
});
