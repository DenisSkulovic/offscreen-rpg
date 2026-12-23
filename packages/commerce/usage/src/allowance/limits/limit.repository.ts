import { randomUUID } from 'node:crypto';
import { and, count, eq, isNull, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Executor, Tx } from '@offscreen/db';
import { iso } from '../../db/instant-text.mapper.js';
import { usageLimit, usageLimitChange } from '../../db/tables/index.js';
import type { Mode } from '../../input/input-value.schema.js';
import type { CountedLimit, Limit, LimitChange } from './limit.rules.js';

/** The limits, the record of their changes and their elapsed windows. */
export class LimitRepository {
  /** The limit the change names, or undefined while it does not exist. */
  async findNamed(
    tx: Tx,
    { mode, accountId, scope, window, durationMinutes }: LimitChange,
  ): Promise<Limit | undefined> {
    const [current] = await tx
      .select()
      .from(usageLimit)
      .where(
        and(
          eq(usageLimit.mode, mode),
          this.matchValue(usageLimit.accountId, accountId),
          this.matchValue(usageLimit.source, scope.source),
          this.matchValue(usageLimit.provider, scope.provider),
          this.matchValue(usageLimit.item, scope.item),
          eq(usageLimit.window, window),
          this.matchValue(usageLimit.durationMinutes, durationMinutes),
        ),
      );
    return current;
  }

  async readActiveCount(
    tx: Tx,
    { mode, accountId }: LimitChange,
  ): Promise<number> {
    const [row] = await tx
      .select({ n: count() })
      .from(usageLimit)
      .where(
        and(
          eq(usageLimit.mode, mode),
          this.matchValue(usageLimit.accountId, accountId),
          isNull(usageLimit.retiredAt),
        ),
      );
    return row?.n ?? 0;
  }

  /** The recorded change of this identity with the limit it changed, if it was used. */
  async findChange(tx: Tx, changeId: string) {
    const [earlier] = await tx
      .select({ change: usageLimitChange, limit: usageLimit })
      .from(usageLimitChange)
      .innerJoin(usageLimit, eq(usageLimit.id, usageLimitChange.limitId))
      .where(eq(usageLimitChange.changeId, changeId));
    return earlier;
  }

  /** A first version: only a set creates a limit (a retirement names the version of an existing one). */
  async insert(
    tx: Tx,
    change: LimitChange,
    changedAt: string,
  ): Promise<string> {
    const { mode, accountId, scope, window, durationMinutes } = change;
    if (change.amountMicrousd === null) {
      throw new Error('a retirement names an existing limit');
    }
    const id = randomUUID();
    await tx.insert(usageLimit).values({
      id,
      mode,
      accountId,
      ...scope,
      window,
      durationMinutes,
      amountMicrousd: change.amountMicrousd,
      version: 1,
      updatedAt: this.toTimestamp(changedAt),
    });
    return id;
  }

  /** The limit's next version; a retirement keeps the amount, and setting reactivates. */
  async update(
    tx: Tx,
    change: LimitChange,
    current: Limit,
    changedAt: string,
  ): Promise<void> {
    await tx
      .update(usageLimit)
      .set({
        amountMicrousd: change.amountMicrousd ?? current.amountMicrousd,
        version: current.version + 1,
        retiredAt:
          change.kind === 'retire' ? this.toTimestamp(changedAt) : null,
        updatedAt: this.toTimestamp(changedAt),
      })
      .where(eq(usageLimit.id, current.id));
  }

  async insertChange(
    tx: Tx,
    change: LimitChange,
    written: {
      readonly limitId: string;
      readonly version: number;
      readonly previousMicrousd: bigint | null;
      readonly changedAt: string;
    },
  ): Promise<void> {
    await tx.insert(usageLimitChange).values({
      changeId: change.changeId,
      limitId: written.limitId,
      version: written.version,
      kind: change.kind,
      previousMicrousd: written.previousMicrousd,
      amountMicrousd: change.amountMicrousd,
      operatorId: change.operatorId,
      reason: change.reason,
      changedAt: this.toTimestamp(written.changedAt),
    });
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
  ): Promise<Limit[]> {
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

  private matchValue(column: AnyPgColumn, value: string | number | null) {
    return value === null ? isNull(column) : eq(column, value);
  }

  private toTimestamp(instant: string) {
    return sql`${instant}::timestamptz`;
  }
}
