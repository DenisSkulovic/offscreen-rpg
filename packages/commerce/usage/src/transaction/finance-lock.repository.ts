import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

/** Usage's advisory lock key; one lock for all of Usage's changes. */
const LOCK_KEY = 714092631;
/**
 * How long to wait for the lock before refusing with `busy`: the policy of USG-48
 * (REQUIREMENTS.md). Export it if a consumer must reason about the same wait.
 */
const LOCK_WAIT = '1s';

export class FinanceLockRepository {
  /** Takes Usage's lock for the transaction, waiting at most `LOCK_WAIT`. */
  async takeLock(tx: Tx): Promise<void> {
    const { rows } = await tx.execute<{ previous: string | undefined }>(
      sql`select current_setting('lock_timeout') as previous, set_config('lock_timeout', ${LOCK_WAIT}, true)`,
    );
    const previous = rows[0]?.previous;
    if (previous === undefined) {
      throw new Error('the lock timeout setting was not read');
    }
    await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_KEY})`);
    await tx.execute(sql`select set_config('lock_timeout', ${previous}, true)`);
  }
}
