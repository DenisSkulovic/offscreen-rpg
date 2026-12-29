import type { Db } from '@offscreen/db';
import { sql } from 'drizzle-orm';

/** How many rows of one table one batch takes (AN-109). */
const EXPIRED_REMOVAL_LIMIT = 100;

/** The sessions and the OAuth state nobody can use any more. */
export class SessionRepository {
  constructor(private readonly db: Pick<Db, 'execute'>) {}

  /** One batch of the sessions that expired before this time; how many it deleted. */
  async deleteExpiredSessions(before: Date): Promise<number> {
    // The column holds UTC without a zone, so the time goes as text: the driver would turn a Date
    // into local time.
    // The lock keeps runs at the same time apart: each passes the rows that another one holds,
    // so none waits and none deadlocks. MATERIALIZED, so that the limit is applied once.
    const { rowCount } = await this.db.execute(sql`
      WITH
        expired AS MATERIALIZED (
          SELECT
            id
          FROM
            session
          WHERE
            expires_at < ${before.toISOString()}
          ORDER BY
            expires_at
          LIMIT
            ${EXPIRED_REMOVAL_LIMIT}
          FOR UPDATE
            SKIP LOCKED
        )
      DELETE FROM session AS stale USING expired
      WHERE
        stale.id = expired.id
    `);
    return rowCount ?? 0;
  }

  /** One batch of the OAuth state that expired before this time, as above. */
  async deleteExpiredStates(before: Date): Promise<number> {
    const { rowCount } = await this.db.execute(sql`
      WITH
        expired AS MATERIALIZED (
          SELECT
            id
          FROM
            verification
          WHERE
            expires_at < ${before.toISOString()}
          ORDER BY
            expires_at
          LIMIT
            ${EXPIRED_REMOVAL_LIMIT}
          FOR UPDATE
            SKIP LOCKED
        )
      DELETE FROM verification AS stale USING expired
      WHERE
        stale.id = expired.id
    `);
    return rowCount ?? 0;
  }
}
