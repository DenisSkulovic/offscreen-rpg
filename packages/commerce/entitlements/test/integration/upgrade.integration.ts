// Specification of the upgrade that retires the daily step limit (migration
// 0024_entitlements_retire_daily_steps): a database migrated before it keeps every live_writing
// state and change record unchanged (ENT-11, ENT-12), and a database still holding a daily-step
// record is refused and left exactly as it was, so the owner decides those records' retention.
// Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';

const BEFORE = '0023_story_play_legacy_drop';

async function snapshot(t: TestDatabase) {
  const features = await t.admin.query(
    `select user_id, feature, held, version, updated_at
       from entitlement_feature order by user_id, feature`,
  );
  const changes = await t.admin.query(
    `select id, user_id, feature, version, previous_held, held, operator_id, reason, changed_at
       from entitlement_change order by id`,
  );
  return { features: features.rows, changes: changes.rows };
}

async function columns(t: TestDatabase): Promise<string[]> {
  const found = await t.admin.query<{ column: string }>(
    `select table_name || '.' || column_name as column
       from information_schema.columns
      where table_name in ('entitlement_feature', 'entitlement_change')
      order by 1`,
  );
  return found.rows.map((row) => row.column);
}

/** Every message along an error's cause chain: the migrator wraps the database's refusal. */
function messages(error: unknown): string {
  const found: string[] = [];
  let current: unknown = error;
  while (current instanceof Error) {
    found.push(current.message);
    current = current.cause;
  }
  return found.join(' | ');
}

async function grant(t: TestDatabase, userId: string): Promise<void> {
  await t.admin.query(
    `insert into entitlement_feature (user_id, feature, held, version)
       values ($1, 'live_writing', true, 1)`,
    [userId],
  );
  await t.admin.query(
    `insert into entitlement_change
       (id, user_id, feature, version, previous_held, held, operator_id, reason)
       values ($1, $2, 'live_writing', 1, null, true, 'operator', 'closed access')`,
    [randomUUID(), userId],
  );
}

test('ENT-11 ENT-12 upgrading keeps every live_writing state and change record unchanged', async () => {
  const t = await createTestDatabase({ upTo: BEFORE });
  try {
    await grant(t, 'reader-1');
    await grant(t, 'reader-2');
    const before = await snapshot(t);
    await t.migrate();
    assert.deepEqual(await snapshot(t), before);
  } finally {
    await t.close();
  }
});

test('ENT-12 a database still holding a daily-step record is refused and left unchanged', async () => {
  const t = await createTestDatabase({ upTo: BEFORE });
  try {
    await grant(t, 'reader-1');
    await t.admin.query(
      `insert into entitlement_feature (user_id, feature, held, daily_limit, version)
         values ('reader-1', 'daily_steps', true, 200, 1)`,
    );
    const before = { rows: await snapshot(t), columns: await columns(t) };
    await assert.rejects(t.migrate(), (error: unknown) => {
      assert.match(
        messages(error),
        /entitlement daily-step records remain \(feature states: 1, change records: 0\)/,
        'the retention guard refused the upgrade',
      );
      return true;
    });
    assert.deepEqual(
      { rows: await snapshot(t), columns: await columns(t) },
      before,
    );
    const ledger = await t.admin.query<{ applied: string }>(
      'select count(*)::text as applied from drizzle.__drizzle_migrations',
    );
    assert.equal(
      ledger.rows[0]?.applied,
      '24',
      'no migration after 0023 is recorded',
    );
  } finally {
    await t.close();
  }
});
