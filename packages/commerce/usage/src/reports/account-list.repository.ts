import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { iso } from '../db/instant-text.mapper.js';
import type { AccountPosition } from './usage-report.types.js';

/** A page of the accounts as of the moment `at`, strictly after the position `after`. */
interface SpendingOrderPage {
  readonly at: string;
  readonly after: AccountPosition | null;
  readonly size: number;
}

interface SpenderRow extends Record<string, unknown> {
  readonly id: string;
  readonly user_id: string;
  readonly created_at: string;
  readonly spent_today: string;
}

/** An account with what it spent on the day of the page's moment. */
interface Spender {
  readonly id: string;
  readonly userId: string;
  readonly createdAt: string;
  readonly spentTodayMicrousd: bigint;
}

/** The list of accounts, in the order of what each spent today. It writes and locks nothing. */
export class AccountListRepository {
  /**
   * The accounts in the order of what each spent on the UTC day of `at` in `live` mode, the most
   * first (USG-71, USG-282). No history older than that day is read, beside the operations that
   * still hold money (USG-284).
   */
  async listAccountsBySpending(
    db: Executor,
    { at, after, size }: SpendingOrderPage,
  ): Promise<readonly Spender[]> {
    const { rows } = await db.execute<SpenderRow>(sql`
      WITH
        ${this.withHolding()},
        ${this.withSpent(at)},
        listed AS (
          SELECT
            account.id,
            account.user_id,
            account.created_at,
            coalesce(spent.microusd, 0) AS spent_today
          FROM
            usage_account AS account
            LEFT JOIN spent ON spent.account_id = account.id
        )
      SELECT
        id::text AS id,
        user_id,
        ${iso(sql`created_at`)} AS created_at,
        spent_today::text AS spent_today
      FROM
        listed ${this.startAfter(after)}
      ORDER BY
        listed.spent_today DESC,
        user_id
      LIMIT
        ${size}
    `);
    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      createdAt: row.created_at,
      spentTodayMicrousd: BigInt(row.spent_today),
    }));
  }

  /** `holding`: the accounts with an open operation or a call still waiting for its cost. */
  private withHolding(): SQL {
    return sql`
      holding AS (
        SELECT
          account_id
        FROM
          usage_operation
        WHERE
          mode = 'live'
          AND closed_at IS NULL
        UNION
        SELECT
          waiting.account_id
        FROM
          usage_attempt AS attempt
          INNER JOIN usage_operation AS waiting ON waiting.id = attempt.operation_id
        WHERE
          attempt.state = 'authorized'
          AND waiting.mode = 'live'
      )
    `;
  }

  /**
   * `spent`: for each account that spent on the day of `at`, the settled money of that day's
   * operations and everything it still holds, as the meters of the holding accounts say.
   */
  private withSpent(at: string): SQL {
    return sql`
      counted AS (
        SELECT
          operation.account_id,
          settled.microusd
        FROM
          usage_operation AS operation
          -- A lookup for each, here and below: a join could read the whole table.
          CROSS JOIN LATERAL (
            SELECT
              sum(settled_microusd) AS microusd
            FROM
              usage_allocation
            WHERE
              operation_id = operation.id
          ) AS settled
        WHERE
          operation.mode = 'live'
          AND operation.opened_at >= date_trunc(
            'day',
            ${at}::timestamptz,
            'UTC'
          )
        UNION ALL
        SELECT
          holding.account_id,
          held.microusd
        FROM
          holding
          CROSS JOIN LATERAL (
            SELECT
              sum(held_microusd) AS microusd
            FROM
              usage_meter
            WHERE
              mode = 'live'
              AND account_id = holding.account_id
              AND scope_key = chr(31) || chr(31)
          ) AS held
      ),
      spent AS (
        SELECT
          account_id,
          sum(microusd) AS microusd
        FROM
          counted
        GROUP BY
          account_id
      )
    `;
  }

  private startAfter(after: AccountPosition | null): SQL {
    return after === null
      ? sql.empty()
      : sql`
          WHERE
            listed.spent_today < ${after.spentTodayMicrousd}
            OR (
              listed.spent_today = ${after.spentTodayMicrousd}
              AND user_id > ${after.userId}
            )
        `;
  }
}
