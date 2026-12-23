import { randomUUID } from 'node:crypto';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Tx } from '@offscreen/db';
import { usageLimit, usageLimitChange } from '../db/tables/index.js';
import type { LimitChange } from './limit-change.rules.js';

const sameAs = (column: AnyPgColumn, value: string | number | null) =>
  value === null ? isNull(column) : eq(column, value);

const at = (instant: string) => sql`${instant}::timestamptz`;

export type Limit = typeof usageLimit.$inferSelect;

/** The limits and the record of their changes. */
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
          sameAs(usageLimit.accountId, accountId),
          sameAs(usageLimit.source, scope.source),
          sameAs(usageLimit.provider, scope.provider),
          sameAs(usageLimit.item, scope.item),
          eq(usageLimit.window, window),
          sameAs(usageLimit.durationMinutes, durationMinutes),
        ),
      );
    return current;
  }

  async countActive(tx: Tx, { mode, accountId }: LimitChange): Promise<number> {
    const [row] = await tx
      .select({ n: count() })
      .from(usageLimit)
      .where(
        and(
          eq(usageLimit.mode, mode),
          sameAs(usageLimit.accountId, accountId),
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
      updatedAt: at(changedAt),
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
        retiredAt: change.kind === 'retire' ? at(changedAt) : null,
        updatedAt: at(changedAt),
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
      changedAt: at(written.changedAt),
    });
  }
}
