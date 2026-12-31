// The design load's accounts (docs/system/performance-and-capacity.md) with a long history of
// spending, set down directly: a few operations of today, a few still open, of today and of earlier
// days, and very many old ones.
import type { Client } from 'pg';

export const ACCOUNTS = 50_000;
export const PAST_OPERATIONS = 500_000;
export const OPERATIONS_TODAY = 5000;
export const OPERATIONS_OPEN = 500;
/** Still open, and holding money, though admitted on an earlier day. */
const OPERATIONS_LEFT_OPEN = 20_000;
export const ESTIMATES_DUE = 500;

export async function seedSpendingVolume(admin: Client): Promise<void> {
  await admin.query(
    `
      INSERT INTO
        usage_account (id, user_id)
      SELECT
        md5('account-' || n)::uuid,
        'user-' || n
      FROM
        generate_series(1, $1::int) AS series (n)
    `,
    [ACCOUNTS],
  );
  // The newest are today's, and the first of those are still open.
  await admin.query(
    `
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
        md5('operation-' || n)::uuid,
        'task-' || n,
        'live',
        md5('account-' || (1 + n % $1::int))::uuid,
        1000,
        3,
        now(),
        'actor',
        'volume',
        opened.at,
        opened.at::date,
        CASE
          WHEN NOT opened.running THEN opened.at
        END,
        CASE
          WHEN NOT opened.running THEN 'delivered'
        END,
        0
      FROM
        generate_series(1, $2::int + $4::int) AS series (n)
        CROSS JOIN LATERAL (
          SELECT
            CASE
              WHEN n <= $4::int THEN now()
              ELSE now() - interval '2 days' - (n % 300) * interval '1 day'
            END AS at,
            n <= $3::int
            OR (
              n > $4::int
              AND n <= $4::int + $5::int
            ) AS running
        ) AS opened
    `,
    [
      ACCOUNTS,
      PAST_OPERATIONS,
      OPERATIONS_OPEN,
      OPERATIONS_TODAY,
      OPERATIONS_LEFT_OPEN,
    ],
  );
  await admin.query(`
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
      cap_microusd,
      CASE
        WHEN closed_at IS NULL THEN 0
        ELSE 400
      END,
      0
    FROM
      usage_operation
  `);
  // A call of each operation; the calls of the open ones still wait for their cost.
  await admin.query(`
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
      id,
      'call',
      'llm',
      'openrouter',
      'model-a',
      400,
      CASE
        WHEN closed_at IS NULL THEN 'authorized'
        ELSE 'released'
      END
    FROM
      usage_operation
  `);
  // Every account's meters of the scopes of one route, the open ones holding their caps.
  await admin.query(`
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
    SELECT
      gen_random_uuid(),
      'live',
      account.id,
      scope.source,
      scope.provider,
      scope.item,
      0,
      coalesce(held.microusd, 0)
    FROM
      usage_account AS account
      CROSS JOIN (
        VALUES
          (NULL, NULL, NULL),
          ('llm', NULL, NULL),
          (NULL, 'openrouter', NULL),
          ('llm', 'openrouter', NULL),
          ('llm', 'openrouter', 'model-a')
      ) AS scope (source, provider, item)
      LEFT JOIN (
        SELECT
          account_id,
          sum(cap_microusd) AS microusd
        FROM
          usage_operation
        WHERE
          closed_at IS NULL
        GROUP BY
          account_id
      ) AS held ON held.account_id = account.id
  `);
  // Past calls of accounts that the first page shows, settled at an estimate still to be checked.
  await admin.query(
    `
      UPDATE usage_attempt AS attempt
      SET
        state = 'settled',
        effect_id = operation.task_key,
        cost_usd = 0.0004,
        cost_microusd = 400,
        cost_basis = 'estimated',
        reconcile_after = now(),
        ended_at = now()
      FROM
        usage_operation AS operation
      WHERE
        operation.id = attempt.operation_id
        AND operation.task_key IN (
          SELECT
            'task-' || n
          FROM
            generate_series($1::int + 999, $1::int + 998 + $2::int) AS series (n)
        )
    `,
    // Of the accounts from the thousandth on, which lead the first page among equal spenders.
    [ACCOUNTS, ESTIMATES_DUE],
  );
  await admin.query('ANALYZE');
}
