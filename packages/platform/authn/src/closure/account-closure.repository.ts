import type { Db } from '@offscreen/db';
import { sql } from 'drizzle-orm';

/** The closures of accounts. */
export class AccountClosureRepository {
  constructor(private readonly db: Pick<Db, 'execute'>) {}

  /** Read in the caller's transaction where it gives one. */
  async isClosed(
    userId: string,
    on: Pick<Db, 'execute'> = this.db,
  ): Promise<boolean> {
    const { rowCount } = await on.execute(sql`
      SELECT
      FROM
        account_closure
      WHERE
        user_id = ${userId}
    `);
    return (rowCount ?? 0) > 0;
  }
}
