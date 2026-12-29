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

test('DB-85 a plan is of the one real run of its statement, also in a transaction that rolls back', async () => {
  const database = await itemDatabase();

  const { plans } = await database.planQueries(async (db) => {
    await db.execute(sql`
      INSERT INTO
        item (id, label)
      VALUES
        (${ITEMS + 1}, 'new')
    `);
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.execute(sql`
          DELETE FROM item
          WHERE
            id = ${7}
        `);
        tx.rollback();
      }),
    );
  });

  assert.deepEqual(
    plans.map((plan) => plan.reads),
    [[], [{ table: 'item', index: 'item_pkey', rows: 1 }]],
  );
  assert.match(plans[1]?.statement ?? '', /^\s*DELETE FROM item/);
});

test('DB-86 what a foreign key deletes along with a row has a plan of its own', async () => {
  const database = await itemDatabase();
  await database.admin.query(`
    CREATE TABLE part (
      id integer PRIMARY KEY,
      item_id integer NOT NULL REFERENCES item ON DELETE CASCADE
    );

    CREATE INDEX part_item_id_idx ON part (item_id);

    GRANT
    SELECT
,
    DELETE ON part TO game_runtime;

    INSERT INTO
      part (id, item_id)
    SELECT
      id,
      id
    FROM
      item;

    ANALYZE part;
  `);

  const { plans } = await database.planQueries((db) =>
    db.execute(sql`
      DELETE FROM item
      WHERE
        id = ${7}
    `),
  );

  assert.deepEqual(
    plans.map((plan) => plan.reads),
    [
      [{ table: 'part', index: 'part_item_id_idx', rows: 1 }],
      [{ table: 'item', index: 'item_pkey', rows: 1 }],
    ],
  );
});

test('DB-86 a scan is not given the index of a subquery on another table', async () => {
  const database = await itemDatabase();

  const { plans } = await database.planQueries((db) =>
    db.execute(sql`
      SELECT
        (
          SELECT
            label
          FROM
            item AS other
          WHERE
            other.id = item.id
        )
      FROM
        item
      WHERE
        weight IS NULL
      LIMIT
        1
    `),
  );

  assert.deepEqual(plans[0]?.reads, [
    { table: 'item', index: null, rows: 1 },
    { table: 'item', index: 'item_pkey', rows: 1 },
  ]);
});
