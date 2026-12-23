import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { iso } from './instant-text.mapper.js';
import { usageLimit } from '../db/tables/index.js';
import type { Mode } from '../values/usage-value.schema.js';
import { scopeKeyOf } from '../meters/meter.rules.js';
import {
  meterOf,
  type CountedLimit,
  type LimitRow,
  type MeterMoney,
} from './limit-count.rules.js';

export class LimitCountRepository {
  /** The meters of the limits' scopes, by payer and scope key. */
  async readMeters(
    db: Executor,
    mode: Mode,
    accountId: string | null,
    limits: readonly LimitRow[],
  ): Promise<Map<string, MeterMoney>> {
    const keys = [...new Set(limits.map(scopeKeyOf))];
    const { rows } = await db.execute<{
      id: string;
      account_id: string | null;
      scope_key: string;
      settled: string;
      held: string;
    }>(sql`
    select id::text, account_id::text, scope_key, settled_microusd::text as settled, held_microusd::text as held
    from usage_meter
    where mode = ${mode} and (account_id is null or account_id = ${accountId})
      and scope_key in (${sql.join(
        keys.map((key) => sql`${key}`),
        sql`, `,
      )})`);
    return new Map(
      rows.map((row) => [
        meterOf(row.account_id, row.scope_key),
        { id: row.id, settled: BigInt(row.settled), held: BigInt(row.held) },
      ]),
    );
  }

  /** The newest window of each elapsed limit, and whether it is current at `at`. */
  async readNewestWindows(
    db: Executor,
    at: string,
    limitIds: readonly string[],
  ): Promise<Map<string, NonNullable<CountedLimit['newestWindow']>>> {
    if (limitIds.length === 0) {
      return new Map();
    }
    const { rows } = await db.execute<{
      limit_id: string;
      starts_at: string;
      ends_at: string;
      settled: string;
      current: boolean;
    }>(sql`
    select l.id::text as limit_id, ${iso(sql`w.starts_at`)} as starts_at,
      ${iso(sql`w.ends_at`)} as ends_at, w.settled_microusd::text as settled,
      w.ends_at > ${at}::timestamptz as current
    from (values ${sql.join(
      limitIds.map((id) => sql`(${id}::uuid)`),
      sql`, `,
    )}) as l(id)
    -- One primary-key lookup per limit (USG-49): its newest window, however many it has had.
    cross join lateral (
      select starts_at, ends_at, settled_microusd from usage_limit_window
      where limit_id = l.id order by starts_at desc limit 1
    ) w`);
    return new Map(
      rows.map((row) => [
        row.limit_id,
        {
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          settledMicrousd: BigInt(row.settled),
          current: row.current,
        },
      ]),
    );
  }

  /** The active limits of the platform and one account in `mode`: at most 64 rows. */
  async readActiveLimits(
    db: Executor,
    mode: Mode,
    /** The account whose limits apply beside the platform's; none for the platform's alone. */
    accountId: string | null,
  ): Promise<LimitRow[]> {
    return db
      .select()
      .from(usageLimit)
      .where(
        and(
          eq(usageLimit.mode, mode),
          isNull(usageLimit.retiredAt),
          accountId === null
            ? isNull(usageLimit.accountId)
            : or(
                isNull(usageLimit.accountId),
                eq(usageLimit.accountId, accountId),
              ),
        ),
      );
  }
}
