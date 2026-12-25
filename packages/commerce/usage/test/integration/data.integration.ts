import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount, openBound, reserved } from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

test('USG-37 the schema keeps one account per user and one attempt per key in an operation', async () => {
  const { userId, accountId } = await fundedAccount(t);
  await assert.rejects(
    t.admin.query(
      `
      INSERT INTO
        usage_account (id, user_id)
      VALUES
        ($1, $2)
    `,
      [randomUUID(), userId],
    ),
    /usage_account_user_unique/,
  );
  const operationId = await openBound(t.db, accountId);
  await reserved(t.db, operationId, 10n, 'call-1');
  await assert.rejects(
    t.admin.query(
      `
        INSERT INTO
          usage_attempt (
            id,
            operation_id,
            attempt_key,
            source,
            provider,
            item,
            amount_microusd,
            state
          )
        VALUES
          ($1, $2, 'call-1', 'llm', 'p', 'i', 1, 'reserved')
      `,
      [randomUUID(), operationId],
    ),
    /usage_attempt_key_unique/,
  );
});

test('USG-244 USG-247 USG-248 the runtime login can delete nothing of Usage and rewrite none of its records of change', async () => {
  const tables = (
    await t.admin.query<{ name: string }>(
      `
        SELECT
          tablename AS name
        FROM
          pg_tables
        WHERE
          schemaname = 'public'
          AND tablename like 'usage\\_%'
      `,
    )
  ).rows.map((row) => row.name);
  assert.ok(tables.includes('usage_settlement'));
  const attempts = [
    ...tables.flatMap((name) => [`delete from ${name}`, `truncate ${name}`]),
    ...[
      ['usage_limit_change', 'amount_microusd = 0'],
      ['usage_freeze_change', 'frozen = false'],
      ['usage_operation_window', 'starts_at = now()'],
      ['usage_settlement', 'cost_usd = 0'],
      // Only an operator's login changes what may be spent.
      ['usage_limit', 'amount_microusd = 0'],
    ].map(([name = '', change = '']) => `update ${name} set ${change}`),
    `insert into usage_limit (id, mode, "window", amount_microusd, version) values (gen_random_uuid(), 'live', 'lifetime', 1, 1)`,
    `insert into usage_limit_change (change_id) values (gen_random_uuid())`,
    `insert into usage_freeze_change (change_id) values (gen_random_uuid())`,
  ];
  const runtime = await t.openClient('runtime');
  const allowed: string[] = [];
  for (const attempt of attempts) {
    await runtime.query('begin');
    await runtime.query(attempt).then(
      () => allowed.push(attempt),
      (error: unknown) => {
        if (!String(error).includes('permission denied for table')) {
          allowed.push(`${attempt}: ${String(error)}`);
        }
      },
    );
    await runtime.query('rollback');
  }
  assert.deepEqual(allowed, []);
});
