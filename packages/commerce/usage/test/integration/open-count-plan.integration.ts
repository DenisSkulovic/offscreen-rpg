// How PostgreSQL counts the open operations of an account with a long history. Requires
// DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { checkHeadroom, closeOperation } from '../fixtures/funded.js';
import { ROUTE_A, alloc, openBoundTo } from '../fixtures/provisional.js';
import { authorized, fundedAccount, run } from '../fixtures/usage.js';

/** Past operations of the one who asks, and as many of another account. */
const PAST = 20_000;
const STEP = { purpose: 'story-step' } as const;

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

async function close(operationId: string): Promise<void> {
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
}

/** Old closed steps; every tenth has a call that nobody ever settled. */
async function seedHistory(accountId: string): Promise<void> {
  await t.admin.query(
    `
      WITH
        past AS (
          INSERT INTO
            usage_operation (
              id,
              task_key,
              mode,
              account_id,
              cap_microusd,
              max_attempts,
              deadline,
              actor_id,
              purpose,
              opened_at,
              opened_day,
              closed_at,
              outcome,
              attempt_count
            )
          SELECT
            gen_random_uuid(),
            $1::text || n,
            'scripted',
            $1::uuid,
            100,
            3,
            now() - interval '2 hours' - n * interval '1 minute',
            'actor',
            'story-step',
            now() - interval '3 hours' - n * interval '1 minute',
            current_date,
            now(),
            'failed',
            0
          FROM
            generate_series(1, $2::int) AS series (n)
          RETURNING
            id
        ),
        route AS (
          INSERT INTO
            usage_allocation (
              operation_id,
              source,
              provider,
              item,
              cap_microusd,
              settled_microusd,
              reserved_microusd
            )
          SELECT
            id,
            'llm',
            'openrouter',
            'model-a',
            100,
            0,
            0
          FROM
            past
          RETURNING
            operation_id
        )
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
      SELECT
        gen_random_uuid(),
        operation_id,
        'call',
        'llm',
        'openrouter',
        'model-a',
        100,
        CASE
          WHEN row_number() OVER () % 10 = 0 THEN 'authorized'
          ELSE 'released'
        END
      FROM
        route
    `,
    [accountId, PAST],
  );
}

test('USG-270 USG-49 USG-289 the count reads the operations whose deadline is within the last hour or ahead, whatever the history', async () => {
  const { accountId, userId } = await fundedAccount(t);
  const other = await fundedAccount(t);
  await seedHistory(accountId);
  await seedHistory(other.accountId);
  await openBoundTo(t.db, accountId, [alloc(ROUTE_A, 100n)], STEP);
  // Closed with a call in flight: it counts, and only its calls say so.
  const sent = await openBoundTo(t.db, accountId, [alloc(ROUTE_A, 100n)], STEP);
  await authorized(t.db, sent, 100n);
  await close(sent);
  await t.admin.query('ANALYZE');

  const { result, plans } = await t.planQueries((db) =>
    checkHeadroom(db, {
      userId,
      mode: 'scripted',
      purpose: STEP.purpose,
      allocations: [alloc(ROUTE_A, 100n)],
    }),
  );

  assert.deepEqual(result, { kind: 'ok' });
  const counting = plans.filter(({ statement }) =>
    statement.includes('usage_attempt'),
  );
  assert.equal(counting.length, 1);
  const [plan] = counting;
  assert.ok(plan !== undefined);
  const shown = `${plan.statement}\n${plan.text}`;
  const operations = plan.reads.filter((r) => r.table === 'usage_operation');
  assert.deepEqual(
    operations.map(({ index }) => index),
    ['usage_operation_account_id_mode_purpose_deadline_idx'],
    shown,
  );
  for (const read of plan.reads) {
    assert.notEqual(read.index, null, shown);
    assert.ok(read.rows <= 2, shown);
  }
  assert.ok(
    plan.reads.some(({ index }) => index === 'usage_attempt_authorized_idx'),
    shown,
  );
});
