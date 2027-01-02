// The reconciliation helper (USG-38): recomputes every meter, meter day, elapsed window and
// operation window attribution from the operations, allocations, attempts and recorded
// attributions, and fails on any difference. Every Usage integration file that moves money
// calls it after each scenario. It reads with a superuser session and writes nothing.
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { sameKey, scoped } from './reconcile-statements.js';
import { show } from './usage.js';

async function mismatches(admin: Client, text: string): Promise<unknown[]> {
  return (await admin.query<object>(text)).rows;
}

export async function assertReconciled(
  admin: Client,
  { migratedHistory = false } = {},
): Promise<void> {
  const scopedRows = scoped(
    migratedHistory
      ? "CASE WHEN spent.outcome = 'failed' THEN 0::bigint ELSE spent.settled END"
      : 'spent.settled',
  );
  const problems: Record<string, unknown[]> = {};
  const check = async (name: string, text: string) => {
    const rows = await mismatches(admin, text);
    if (rows.length > 0) {
      problems[name] = rows.slice(0, 5);
    }
  };

  await check(
    'meters',
    `
      WITH
        expected AS (
          SELECT
            mode,
            account_id,
            source,
            provider,
            item,
            sum(settled) AS settled
          FROM
            (${scopedRows}) AS scoped
          GROUP BY
            1,
            2,
            3,
            4,
            5
        ),
        meter AS (
          -- A total of the platform may be in parts (USG-327).
          SELECT
            mode,
            account_id,
            source,
            provider,
            item,
            sum(settled_microusd) AS settled_microusd
          FROM
            usage_meter
          GROUP BY
            1,
            2,
            3,
            4,
            5
        )
      SELECT
        expected.*,
        meter.settled_microusd AS actual_settled
      FROM
        expected
        FULL JOIN meter ON ${sameKey('expected', 'meter')}
      WHERE
        coalesce(expected.settled, 0) <> coalesce(meter.settled_microusd, 0)
    `,
  );
  await check(
    'meter days',
    `
      WITH
        expected AS (
          SELECT
            mode,
            account_id,
            source,
            provider,
            item,
            opened_day AS day,
            sum(settled) AS settled
          FROM
            (${scopedRows}) AS scoped
          GROUP BY
            1,
            2,
            3,
            4,
            5,
            6
        ),
        actual AS (
          SELECT
            meter.mode,
            meter.account_id,
            meter.source,
            meter.provider,
            meter.item,
            meter_day.day,
            sum(meter_day.settled_microusd) AS settled
          FROM
            usage_meter_day AS meter_day
            INNER JOIN usage_meter AS meter ON meter.id = meter_day.meter_id
          GROUP BY
            1,
            2,
            3,
            4,
            5,
            6
        )
      SELECT
        expected.*,
        actual.settled AS actual_settled
      FROM
        expected
        FULL JOIN actual ON ${sameKey('expected', 'actual')}
        AND expected.day = actual.day
      WHERE
        coalesce(expected.settled, 0) <> coalesce(actual.settled, 0)
    `,
  );
  await check(
    'windows',
    `
      WITH
        expected AS (
          SELECT
            recorded.limit_id,
            recorded.starts_at,
            coalesce(sum(allocation.settled_microusd), 0) AS settled
          FROM
            usage_operation_window AS recorded
            INNER JOIN usage_limit AS spending_limit ON spending_limit.id = recorded.limit_id
            INNER JOIN usage_operation AS operation ON operation.id = recorded.operation_id
            LEFT JOIN usage_allocation AS allocation ON allocation.operation_id = operation.id
            AND (
              spending_limit.source IS NULL
              OR spending_limit.source = allocation.source
            )
            AND (
              spending_limit.provider IS NULL
              OR spending_limit.provider = allocation.provider
            )
            AND (
              spending_limit.item IS NULL
              OR spending_limit.item = allocation.item
            )
          GROUP BY
            1,
            2
        )
      SELECT
        limit_window.limit_id,
        limit_window.starts_at,
        limit_window.settled_microusd AS actual,
        expected.settled AS expected
      FROM
        usage_limit_window AS limit_window
        LEFT JOIN expected ON expected.limit_id = limit_window.limit_id
        AND expected.starts_at = limit_window.starts_at
      WHERE
        limit_window.settled_microusd <> coalesce(expected.settled, 0)
    `,
  );
  // The stored row is the attribution (USG-64); whether the operation's wall-clock admission time
  // lies inside the window is not checked, because a backward clock step may legitimately place it
  // just before the window's start (PROPOSAL, "Why this is deterministic").
  await check(
    'window attributions',
    `
      SELECT
        recorded.operation_id,
        recorded.limit_id
      FROM
        usage_operation_window AS recorded
        INNER JOIN usage_operation AS operation ON operation.id = recorded.operation_id
        INNER JOIN usage_limit AS spending_limit ON spending_limit.id = recorded.limit_id
        INNER JOIN usage_limit_window AS limit_window ON limit_window.limit_id = recorded.limit_id
        AND limit_window.starts_at = recorded.starts_at
      WHERE
        operation.account_id IS DISTINCT FROM spending_limit.account_id
        OR operation.mode <> spending_limit.mode
        OR NOT EXISTS (
          SELECT
            1
          FROM
            usage_allocation AS allocation
          WHERE
            allocation.operation_id = operation.id
            AND (
              spending_limit.source IS NULL
              OR spending_limit.source = allocation.source
            )
            AND (
              spending_limit.provider IS NULL
              OR spending_limit.provider = allocation.provider
            )
            AND (
              spending_limit.item IS NULL
              OR spending_limit.item = allocation.item
            )
        )
    `,
  );
  await check(
    'windows overlap',
    `
      SELECT
        earlier.limit_id,
        earlier.starts_at
      FROM
        usage_limit_window AS earlier
        INNER JOIN usage_limit_window AS later ON earlier.limit_id = later.limit_id
        AND earlier.starts_at < later.starts_at
        AND earlier.ends_at > later.starts_at
    `,
  );
  await check(
    'recorded windows complete',
    // A limit that was active when an operation was admitted records the window it was counted in.
    `
      SELECT
        operation.id AS operation_id,
        spending_limit.id AS limit_id
      FROM
        usage_operation AS operation
        INNER JOIN usage_limit AS spending_limit ON spending_limit.mode = operation.mode
        AND spending_limit.account_id = operation.account_id
        AND spending_limit."window" = 'elapsed'
        AND spending_limit.retired_at IS NULL
        AND (
          SELECT
            change.kind
          FROM
            usage_limit_change AS change
          WHERE
            change.limit_id = spending_limit.id
            AND change.changed_at < operation.opened_at
          ORDER BY
            change.version DESC
          LIMIT
            1
        ) = 'set'
      WHERE
        EXISTS (
          SELECT
            1
          FROM
            usage_allocation AS allocation
          WHERE
            allocation.operation_id = operation.id
            AND (
              spending_limit.source IS NULL
              OR spending_limit.source = allocation.source
            )
            AND (
              spending_limit.provider IS NULL
              OR spending_limit.provider = allocation.provider
            )
            AND (
              spending_limit.item IS NULL
              OR spending_limit.item = allocation.item
            )
        )
        AND NOT EXISTS (
          SELECT
            1
          FROM
            usage_operation_window AS recorded
          WHERE
            recorded.operation_id = operation.id
            AND recorded.limit_id = spending_limit.id
        )
    `,
  );
  await check(
    'allocations',
    `
      SELECT
        allocation.operation_id,
        allocation.source,
        allocation.provider,
        allocation.item
      FROM
        usage_allocation AS allocation
      WHERE
        allocation.reserved_microusd <> coalesce(
          (
            SELECT
              sum(attempt.amount_microusd)
            FROM
              usage_attempt AS attempt
            WHERE
              attempt.operation_id = allocation.operation_id
              AND attempt.source = allocation.source
              AND attempt.provider = allocation.provider
              AND attempt.item = allocation.item
              AND attempt.state IN ('reserved', 'authorized')
          ),
          0
        )
        OR allocation.settled_microusd <> coalesce(
          (
            SELECT
              sum(attempt.cost_microusd)
            FROM
              usage_attempt AS attempt
            WHERE
              attempt.operation_id = allocation.operation_id
              AND attempt.source = allocation.source
              AND attempt.provider = allocation.provider
              AND attempt.item = allocation.item
              AND attempt.state = 'settled'
          ),
          0
        )
    `,
  );
  await check(
    'settlement ledger',
    `
      SELECT
        attempt.id,
        attempt.cost_microusd
      FROM
        usage_attempt AS attempt
      WHERE
        coalesce(attempt.cost_microusd, 0) <> coalesce(
          (
            SELECT
              sum(settlement.delta_microusd)
            FROM
              usage_settlement AS settlement
            WHERE
              settlement.attempt_id = attempt.id
          ),
          0
        )
    `,
  );
  await check(
    'operation caps',
    `
      SELECT
        operation.id
      FROM
        usage_operation AS operation
      WHERE
        EXISTS (
          SELECT
            1
          FROM
            usage_allocation AS allocation
          WHERE
            allocation.operation_id = operation.id
        )
        AND operation.cap_microusd <> (
          SELECT
            sum(allocation.cap_microusd)
          FROM
            usage_allocation AS allocation
          WHERE
            allocation.operation_id = operation.id
        )
    `,
  );
  assert.deepEqual(problems, {}, `not reconciled: ${show(problems)}`);
}
