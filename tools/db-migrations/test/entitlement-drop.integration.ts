// Specification test of the removal of the feature tables (migration 0051) on a real PostgreSQL. The
// database before it is the history through 0050. The migration refuses while one of the two tables holds
// a row, also one that is being written when it starts.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createTestDatabase } from '@offscreen/db/test-database';
import pg from 'pg';
import { afterAll, beforeAll, test } from 'vitest';
import {
  HISTORY,
  clone,
  createBase,
  databaseMessage,
  insert,
  legacy,
  migrate,
  scalar,
  teardown,
  withClient,
  type Clone,
  type Row,
} from './text-store-fixture.ts';

const TABLES = `SELECT string_agg(table_name, ', ' ORDER BY table_name) AS v
  FROM information_schema.tables WHERE table_name LIKE 'entitlement%'`;
const BOTH = 'entitlement_change, entitlement_feature';
const APPLIED = `SELECT count(*) AS v FROM drizzle.__drizzle_migrations`;

const rows: Record<string, Row> = {
  entitlement_feature: {
    user_id: 'reader-1',
    feature: 'live_writing',
    held: false,
    version: 1,
  },
  entitlement_change: {
    id: randomUUID(),
    user_id: 'reader-1',
    feature: 'live_writing',
    version: 1,
    held: false,
    operator_id: 'operator',
    reason: 'closed access',
  },
};

const readRows = (target: Clone, table: string) =>
  withClient(
    target.superUrl,
    async (client) => (await client.query<Row>(`SELECT * FROM ${table}`)).rows,
  );

async function refusesAndKeeps(
  target: Clone,
  table: string,
  upgrade: () => Promise<unknown>,
) {
  const applied = await scalar(target.superUrl, APPLIED);
  await assert.rejects(upgrade(), (error: unknown) => {
    assert.match(databaseMessage(error), new RegExp(`${table} holds rows`));
    return true;
  });
  assert.equal(await scalar(target.superUrl, TABLES), BOTH);
  assert.equal((await readRows(target, table)).length, 1);
  assert.equal(await scalar(target.superUrl, APPLIED), applied);
}

/** Waits until a session of the clone waits for a lock. */
async function waitUntilBlocked(target: Clone) {
  for (let tries = 0; tries < 200; tries += 1) {
    const waiting = await scalar(
      target.superUrl,
      `SELECT count(*) AS v FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (waiting !== '0') {
      return;
    }
    await sleep(25);
  }
  assert.fail('the migration did not wait for the writer');
}

beforeAll(async () => {
  await createBase('0050_illustration_story_key', () => Promise.resolve());
});

afterAll(teardown);

test('MIG-9 an empty database gets no feature table', async () => {
  const database = await createTestDatabase();
  try {
    const { rows: found } = await database.admin.query<{ v: string | null }>(
      TABLES,
    );

    assert.equal(found[0]?.v, null);
  } finally {
    await database.close();
  }
});

test('MIG-9 an upgrade from the version before removes both tables', async () => {
  const target = await clone('entitlement_empty');

  await migrate(target, HISTORY);

  assert.equal(await scalar(target.superUrl, TABLES), '');
});

for (const [table, row] of Object.entries(rows)) {
  test(`MIG-18 the migration refuses while ${table} holds a row, and changes nothing`, async () => {
    const target = await clone(table);
    await legacy(target, (client) => insert(client, table, row));

    await refusesAndKeeps(target, table, () => migrate(target, HISTORY));
  });
}

test('MIG-18 a row that is being written when the migration starts is waited for and kept', async () => {
  const target = await clone('entitlement_writer');
  const writer = new pg.Client({ connectionString: target.superUrl });
  await writer.connect();
  try {
    await writer.query('BEGIN');
    await insert(writer, 'entitlement_feature', rows.entitlement_feature ?? {});

    await refusesAndKeeps(target, 'entitlement_feature', async () => {
      const upgrade = migrate(target, HISTORY);
      upgrade.catch(() => undefined);
      await waitUntilBlocked(target);
      await writer.query('COMMIT');
      await upgrade;
    });
  } finally {
    await writer.end();
  }
});
