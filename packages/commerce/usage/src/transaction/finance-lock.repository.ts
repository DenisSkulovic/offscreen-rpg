import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

/** Usage's advisory lock key; one lock for all of Usage's changes. */
const LOCK_KEY = 714_092_631;
/** The longest wait for the lock before the transaction is refused with `busy` (USG-48). */
const LOCK_WAIT = '1s';

/** Usage's one advisory lock. */
export class FinanceLockRepository {
  /** Takes Usage's lock for the transaction, waiting at most `LOCK_WAIT`. */
  async takeLock(tx: Tx): Promise<void> {
    const { rows } = await tx.execute<{
      readonly previous: string | undefined;
    }>(sql`
      SELECT
        current_setting('lock_timeout') AS previous,
        set_config('lock_timeout', ${LOCK_WAIT}, TRUE)
    `);
    const previous = rows[0]?.previous;
    if (previous === undefined) {
      throw new Error('the lock timeout setting was not read');
    }
    // Serializes every change of Usage: a total read under it stays true until the commit (USG-44).
    await tx.execute(sql`
      SELECT
        pg_advisory_xact_lock(${LOCK_KEY})
    `);
    // The caller's own locks wait as long as it had set, not as briefly as Usage's.
    await tx.execute(sql`
      SELECT
        set_config('lock_timeout', ${previous}, TRUE)
    `);
  }
}
