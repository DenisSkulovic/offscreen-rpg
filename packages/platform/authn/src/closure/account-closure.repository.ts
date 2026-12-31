import type { Db, Tx } from '@offscreen/db';
import { sql } from 'drizzle-orm';

/** A closure held for a change, and the time of the database that judges it. */
export interface LockedClosure {
  readonly closedAt: Date;
  readonly at: Date;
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
        )::float8 AS at_ms
      FROM
        account_closure
      WHERE
        user_id = ${userId}
      FOR UPDATE
    `);
    const [row] = rows;
    return (
      row && { closedAt: new Date(row.closed_at_ms), at: new Date(row.at_ms) }
    );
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
