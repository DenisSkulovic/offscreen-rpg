import type { Executor } from '@offscreen/db';
import { sql } from 'drizzle-orm';
import { toDrizzle } from '../db/drizzle.mapper.js';

/** What the database clock decides about a grant, and how long a change may take. */
export class DatabaseClockRepository {
  /**
   * Whether every expiry is still ahead of the database clock at this statement
   * (`clock_timestamp()`, not the transaction start). An expiry equal to it has passed.
   */
  async areUnexpired(
    db: Executor,
    expiries: readonly string[],
  ): Promise<boolean> {
    const ahead = expiries.map(
      (expiry) => sql`clock_timestamp() < ${expiry}::timestamptz`,
    );
    const { rows } = await toDrizzle(db).execute<{ current: boolean }>(
      sql`select ${sql.join(ahead, sql` and `)} as current`,
    );
    return rows[0]?.current === true;
  }

  /** Bounds the rest of this transaction (Admin's 5 s Usage transaction). */
  async boundTransaction(tx: Executor): Promise<void> {
    await toDrizzle(tx).execute(sql`set local transaction_timeout = '5s'`);
  }
}
