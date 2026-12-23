import { sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { iso } from '../db/instant-text.mapper.js';

export class DatabaseClockRepository {
  /** The database's `clock_timestamp` as ISO text. A change reads it once, under the finance lock. */
  async readTime(db: Executor): Promise<string> {
    const { rows } = await db.execute<{ at: string }>(
      sql`select ${iso(sql`clock_timestamp()`)} as at`,
    );
    const [row] = rows;
    if (row === undefined) {
      throw new Error('the clock was not read');
    }
    return row.at;
  }
}
