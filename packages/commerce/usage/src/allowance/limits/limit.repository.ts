import { randomUUID } from 'node:crypto';
import { and, count, eq, isNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Executor, Tx } from '@offscreen/db';
import { iso } from '../../db/instant-text.mapper.js';
import { usageLimit, usageLimitChange } from '../../db/tables/index.js';
import type { Mode } from '../../input/input-value.schema.js';
import type {
  Limit,
  LimitChange,
  NewestWindow,
  RecordedLimitChange,
} from './limit.rules.js';

interface WrittenVersion {
  readonly limitId: string;
  readonly version: number;
  readonly previousMicrousd: bigint | null;
  readonly changedAt: string;
}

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
  async findChange(
    tx: Tx,
    changeId: string,
  ): Promise<RecordedLimitChange | undefined> {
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

  /** The limit's next version; a retirement keeps the amount, and setting reactivates (USG-97). */
  async update(
    tx: Tx,
    change: LimitChange,
    {
      current,
      changedAt,
    }: { readonly current: Limit; readonly changedAt: string },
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
    written: WrittenVersion,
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
  ): Promise<ReadonlyMap<string, NewestWindow>> {
    if (limitIds.length === 0) {
      return new Map();
    }
    const ids = sql.join(
      limitIds.map((id) => sql`(${id}::uuid)`),
      sql`, `,
    );
    const { rows } = await db.execute<{
      readonly limit_id: string;
      readonly starts_at: string;
      readonly ends_at: string;
      readonly settled: string;
      readonly current: boolean;
    }>(sql`
      SELECT
        asked_limit.id::text AS limit_id,
        ${iso(sql`newest.starts_at`)} AS starts_at,
        ${iso(sql`newest.ends_at`)} AS ends_at,
        newest.settled_microusd::text AS settled,
        newest.ends_at > ${at}::timestamptz AS current
      FROM
        (
          VALUES
            ${ids}
        ) AS asked_limit (id)
        -- One primary-key lookup per limit (USG-49): its newest window, however many it has had.
        CROSS JOIN LATERAL (
          SELECT
            usage_limit_window.starts_at,
            usage_limit_window.ends_at,
            usage_limit_window.settled_microusd
          FROM
            usage_limit_window
          WHERE
            usage_limit_window.limit_id = asked_limit.id
          ORDER BY
            usage_limit_window.starts_at DESC
          LIMIT
            1
        ) AS newest
    `);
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

  /**
   * The active limits in `mode` of the platform and of one account, or of the platform alone for
   * null: at most 64 rows (USG-67).
   */
  async readActiveLimits(
    db: Executor,
    mode: Mode,
    accountId: string | null,
  ): Promise<readonly Limit[]> {
    return await db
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

  private matchValue(column: AnyPgColumn, value: string | number | null): SQL {
    return value === null ? isNull(column) : eq(column, value);
  }

  private toTimestamp(instant: string): SQL {
    return sql`${instant}::timestamptz`;
  }
}
