import { randomUUID } from 'node:crypto';

import type { TestDatabase } from '@offscreen/db/test-database';
import { createTestDatabase } from '@offscreen/db/test-database';
import { expect, onTestFinished, test } from 'vitest';

/** The last migration before `0024_entitlements_retire_daily_steps`. */
const BEFORE = '0023_story_play_legacy_drop';

const DAILY_STEPS_REMAIN: unknown = expect.objectContaining({
  message: expect.stringContaining(
    'entitlement daily-step records remain (feature states: 1, change records: 0)',
  ) as unknown,
});

/** A database as it was before the migration, with two accounts that hold the feature. */
async function setup(): Promise<TestDatabase> {
  const database = await createTestDatabase({ upTo: BEFORE });
  onTestFinished(async () => {
    await database.close();
  });
  await grantFeature(database, 'reader-1');
  await grantFeature(database, 'reader-2');
  return database;
}

async function grantFeature(
  { admin }: TestDatabase,
  userId: string,
): Promise<void> {
  await admin.query(
    `
      INSERT INTO
        entitlement_feature (user_id, feature, held, version)
      VALUES
        ($1, 'live_writing', TRUE, 1)
    `,
    [userId],
  );
  await admin.query(
    `
      INSERT INTO
        entitlement_change (
          id,
          user_id,
          feature,
          version,
          previous_held,
          held,
          operator_id,
          reason
        )
      VALUES
        (
          $1,
          $2,
          'live_writing',
          1,
          NULL,
          TRUE,
          'operator',
          'closed access'
        )
    `,
    [randomUUID(), userId],
  );
}

/** Every value the upgrade must keep: both tables without the columns it retires. */
async function readRecords({ admin }: TestDatabase) {
  const states = await admin.query(`
    SELECT
      state.user_id,
      state.feature,
      state.held,
      state.version,
      state.updated_at
    FROM
      entitlement_feature AS state
    ORDER BY
      state.user_id,
      state.feature
  `);
  const changes = await admin.query(`
    SELECT
      change.id,
      change.user_id,
      change.feature,
      change.version,
      change.previous_held,
      change.held,
      change.operator_id,
      change.reason,
      change.changed_at
    FROM
      entitlement_change AS change
    ORDER BY
      change.id
  `);
  return { states: states.rows, changes: changes.rows };
}

async function listColumns({
  admin,
}: TestDatabase): Promise<readonly unknown[]> {
  const { rows } = await admin.query<Record<string, unknown>>(`
    SELECT
      columns.table_name,
      columns.column_name
    FROM
      information_schema.columns AS columns
    WHERE
      columns.table_name IN ('entitlement_feature', 'entitlement_change')
    ORDER BY
      columns.table_name,
      columns.column_name
  `);
  return rows;
}

async function countMigrations({
  admin,
}: TestDatabase): Promise<readonly unknown[]> {
  const { rows } = await admin.query<Record<string, unknown>>(`
    SELECT
      count(*)::integer AS applied
    FROM
      drizzle.__drizzle_migrations
  `);
  return rows;
}

test('ENT-11 ENT-12 the upgrade keeps every state and change record', async () => {
  const database = await setup();
  const before = await readRecords(database);

  await database.migrate();

  expect(before.states).toHaveLength(2);
  expect(await readRecords(database)).toStrictEqual(before);
});

test('ENT-12 a database that still holds a daily-step record is refused and left unchanged', async () => {
  const database = await setup();
  await database.admin.query(`
    INSERT INTO
      entitlement_feature (user_id, feature, held, daily_limit, version)
    VALUES
      ('reader-1', 'daily_steps', TRUE, 200, 1)
  `);
  const records = await readRecords(database);
  const columns = await listColumns(database);

  const upgrade = database.migrate();

  await expect(upgrade).rejects.toMatchObject({
    cause: { cause: DAILY_STEPS_REMAIN },
  });
  expect(await readRecords(database)).toStrictEqual(records);
  expect(await listColumns(database)).toStrictEqual(columns);
  expect(await countMigrations(database)).toStrictEqual([{ applied: 24 }]);
});
