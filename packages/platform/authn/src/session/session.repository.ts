import type { Db } from '@offscreen/db';
import { sql } from 'drizzle-orm';

/** How many expired rows of each table one removal takes (AN-109). */
const EXPIRED_REMOVAL_LIMIT = 100;

/** The sessions and the OAuth state nobody can use any more. */
export class SessionRepository {
  constructor(private readonly db: Pick<Db, 'execute'>) {}

  async deleteExpired(now: Date): Promise<void> {
    // The columns hold UTC without a zone, so the time goes as text: the driver would turn a Date
    // into local time.
    const before = now.toISOString();
    // The lock keeps removals at the same time apart: each passes the rows that another one holds,
    // so none waits and none deadlocks. MATERIALIZED, so that the limit is applied once.
    await this.db.execute(sql`
      WITH
        expired AS MATERIALIZED (
          SELECT
            id
          FROM
            session
          WHERE
            expires_at < ${before}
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
    await this.db.execute(sql`
      WITH
        expired AS MATERIALIZED (
          SELECT
            id
          FROM
            verification
          WHERE
            expires_at < ${before}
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
  }
}
