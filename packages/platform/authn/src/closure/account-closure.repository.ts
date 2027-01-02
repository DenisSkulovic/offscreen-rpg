import type { Db, Tx } from '@offscreen/db';
import { sql } from 'drizzle-orm';

import type { OverdueErasures } from './closure.types.js';

/** A closure held for a change, and the time of the database that judges it. */
export interface LockedClosure {
  readonly closedAt: Date;
  readonly at: Date;
  readonly erasureStarted: boolean;
}

/** The closures of accounts. */
export class AccountClosureRepository {
  constructor(private readonly db: Pick<Db, 'execute'>) {}

  /** When the account was closed, if it is. Read in the caller's transaction where it gives one. */
  async readClosedAt(
    userId: string,
    on: Pick<Db, 'execute'> = this.db,
  ): Promise<Date | undefined> {
    const { rows } = await on.execute<{ readonly closed_at_ms: number }>(sql`
      SELECT
        (
          extract(
            epoch
            FROM
              closed_at
          ) * 1000
        )::float8 AS closed_at_ms
      FROM
        account_closure
      WHERE
        user_id = ${userId}
    `);
    const [row] = rows;
    return row && new Date(row.closed_at_ms);
  }

  /** The closure of the account, locked until the transaction ends. */
  async lock(tx: Tx, userId: string): Promise<LockedClosure | undefined> {
    const { rows } = await tx.execute<{
      readonly closed_at_ms: number;
      readonly at_ms: number;
      readonly erasure_started: boolean;
    }>(sql`
      SELECT
        (
          extract(
            epoch
            FROM
              closed_at
          ) * 1000
        )::float8 AS closed_at_ms,
        (
          extract(
            epoch
            FROM
              now()
          ) * 1000
        )::float8 AS at_ms,
        erasure_started_at IS NOT NULL AS erasure_started
      FROM
        account_closure
      WHERE
        user_id = ${userId}
      FOR UPDATE
    `);
    const [row] = rows;
    return (
      row && {
        closedAt: new Date(row.closed_at_ms),
        at: new Date(row.at_ms),
        erasureStarted: row.erasure_started,
      }
    );
  }

  /** Whether the user is still there, as the store is now. */
  async hasUser(
    userId: string,
    on: Pick<Db, 'execute'> = this.db,
  ): Promise<boolean> {
    const { rows } = await on.execute(sql`
      SELECT
        1
      FROM
        "user"
      WHERE
        id = ${userId}
    `);
    return rows.length > 0;
  }

  /**
   * One statement: marks and returns one due account. A row that another transaction holds is
   * passed over, so a restore and a second claim never get it (AN-123, AN-124, AN-127).
   */
  async claimDue(
    windowMs: number,
    leaseMs: number,
  ): Promise<string | undefined> {
    const { rows } = await this.db.execute<{ readonly user_id: string }>(sql`
      UPDATE account_closure
      SET
        erasure_started_at = coalesce(erasure_started_at, now()),
        erasure_tried_at = now()
      WHERE
        user_id = (
          SELECT
            user_id
          FROM
            account_closure
          WHERE
            closed_at < now() - ${windowMs}::float8 * interval '1 millisecond'
            AND (
              erasure_tried_at IS NULL
              OR erasure_tried_at < now() - ${leaseMs}::float8 * interval '1 millisecond'
            )
          ORDER BY
            erasure_tried_at NULLS FIRST,
            closed_at
          LIMIT
            1
          FOR UPDATE
            SKIP LOCKED
        )
      RETURNING
        user_id
    `);
    return rows[0]?.user_id;
  }

  /** Deletes the user only where the erasure of its closure has begun; the rest cascades. */
  async deleteClaimedUser(userId: string): Promise<boolean> {
    const { rows } = await this.db.execute(sql`
      DELETE FROM "user"
      WHERE
        id = ${userId}
        AND EXISTS (
          SELECT
            1
          FROM
            account_closure
          WHERE
            user_id = ${userId}
            AND erasure_started_at IS NOT NULL
        )
      RETURNING
        id
    `);
    return rows.length > 0;
  }

  /** The closures older than this, and the age of the oldest of them. */
  async readOverdue(olderThanMs: number): Promise<OverdueErasures> {
    const { rows } = await this.db.execute<{
      readonly count: number;
      readonly oldest_age_seconds: number;
    }>(sql`
      SELECT
        count(*)::int AS count,
        coalesce(
          floor(
            extract(
              epoch
              FROM
                now() - min(closed_at)
            )
          ),
          0
        )::float8 AS oldest_age_seconds
      FROM
        account_closure
      WHERE
        closed_at < now() - ${olderThanMs}::float8 * interval '1 millisecond'
    `);
    const [row] = rows;
    return {
      count: row?.count ?? 0,
      oldestAgeSeconds: row?.oldest_age_seconds ?? 0,
    };
  }

  async remove(tx: Tx, userId: string): Promise<void> {
    await tx.execute(sql`
      DELETE FROM account_closure
      WHERE
        user_id = ${userId}
    `);
  }

  async endOtherSessions(
    tx: Tx,
    userId: string,
    sessionId: string,
  ): Promise<void> {
    await tx.execute(sql`
      DELETE FROM session
      WHERE
        user_id = ${userId}
        AND id <> ${sessionId}
    `);
  }
}
