// Migration 0044 on calls that a story attempt left open (USG-38, USG-40).
// Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'vitest';
import type { Client } from 'pg';
import { listScopes } from '../../src/allowance/meters/meter.rules.js';
import { closeOperation } from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import { assertReconciled } from '../fixtures/reconcile.js';
import { ROUTE_A, rows } from '../fixtures/provisional.js';
import {
  authorized,
  fundedAccount,
  openBound,
  run,
} from '../fixtures/usage.js';

/** The meters of the account and the platform as the program of that history left them: caps held. */
async function holdCaps(
  admin: Client,
  accountId: string,
  held: bigint,
): Promise<void> {
  for (const payer of [null, accountId]) {
    for (const { source, provider, item } of listScopes(ROUTE_A)) {
      await admin.query(
        `
          INSERT INTO
            usage_meter (
              id,
              mode,
              account_id,
              source,
              provider,
              item,
              settled_microusd,
              held_microusd
            )
          VALUES
            ($1, 'scripted', $2, $3, $4, $5, 0, $6)
        `,
        [randomUUID(), payer, source, provider, item, held],
      );
    }
  }
}

test('USG-38 USG-40 MEX-27 migration 0044 settles at its reservation the call a final story attempt left open, and leaves a live one to recovery', async () => {
  const old = await createTestDatabase({ upTo: '0043_cost_correction' });
  try {
    // The program that opens these operations names the subject's column, which this history does
    // not have yet: it is there while they are written, and gone before the history goes on.
    await old.admin.query(
      'ALTER TABLE usage_operation ADD COLUMN subject_id text',
    );
    const { accountId } = await fundedAccount(old);
    const calls = [];
    for (const [state, close] of [
      ['failed', true],
      ['failed', false],
      ['held', false],
    ] as const) {
      const operationId = await openBound(old.db, accountId, { cap: 1000n });
      const attemptId = await authorized(old.db, operationId, 300n);
      if (close) {
        await run(old.db, (tx, fin) =>
          closeOperation(tx, fin, {
            operationId,
            execution: 'exec-1',
            outcome: 'failed',
          }),
        );
      }
      calls.push({ operationId, attemptId, state });
    }
    // The program of that history held each cap in the meters, which the migration then moves.
    await holdCaps(old.admin, accountId, 1000n * BigInt(calls.length));
    // The story and texts these rows name are no part of the case.
    await old.admin.query('set session_replication_role = replica');
    for (const { operationId, attemptId, state } of calls) {
      await old.admin.query(
        `
          INSERT INTO
            story_attempt (
              id,
              story_id,
              step_id,
              number,
              state,
              failure_reason,
              actor_id,
              operation_id,
              cap_microusd,
              start_deadline
            )
          VALUES
            (
              gen_random_uuid(),
              gen_random_uuid(),
              gen_random_uuid(),
              1,
              $1,
              CASE
                WHEN $1 = 'failed' THEN 'cancelled'
              END,
              'actor',
              $2,
              1000,
              now()
            )
        `,
        [state, operationId],
      );
      await old.admin.query(
        `
          INSERT INTO
            model_call (
              id,
              operation_id,
              ordinal,
              scope_id,
              deadline,
              input_text_id,
              reservation_key,
              state
            )
          SELECT
            $1,
            operation_id,
            1,
            $2,
            now(),
            $2,
            attempt_key,
            'held'
          FROM
            usage_attempt
          WHERE
            id = $3
        `,
        [randomUUID(), randomUUID(), attemptId],
      );
    }
    await old.admin.query('set session_replication_role = origin');

    await old.admin.query('ALTER TABLE usage_operation DROP COLUMN subject_id');

    await old.migrate();

    const settled = { call: 'settled', attempt: 'settled', cost: 300 };
    for (const [index, expected] of [
      { ...settled, basis: 'estimated' },
      { ...settled, basis: 'estimated' },
      { call: 'authorized', attempt: 'authorized', cost: null, basis: null },
    ].entries()) {
      assert.deepEqual(
        await rows(
          old.admin,
          `
            SELECT
              model_call.state AS "call",
              attempt.state AS attempt,
              attempt.cost_microusd::int AS cost,
              attempt.cost_basis AS basis
            FROM
              usage_attempt AS attempt
              INNER JOIN model_call ON model_call.reservation_key = attempt.attempt_key
              AND model_call.operation_id = attempt.operation_id
            WHERE
              attempt.id = $1
          `,
          [calls[index]?.attemptId],
        ),
        [expected],
      );
    }
    await assertReconciled(old.admin);
  } finally {
    await old.close();
  }
});
