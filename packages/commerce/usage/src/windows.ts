import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { CountedLimit } from './counting.js';
import { usageOperationWindow } from './db/tables/index.js';

/**
 * Records the elapsed window each applicable elapsed limit counts the operation in: its
 * current window, or a new one that starts at `at` (USG-64).
 */
export async function recordWindows(
  tx: Tx,
  operationId: string,
  at: string,
  counted: readonly CountedLimit[],
): Promise<void> {
  for (const { limit, newestWindow } of counted) {
    if (limit.window !== 'elapsed') {
      continue;
    }
    let startsAt = newestWindow?.startsAt;
    if (newestWindow?.current !== true) {
      startsAt = at;
      await tx.execute(sql`
        insert into usage_limit_window (limit_id, starts_at, ends_at, settled_microusd)
        values (${limit.id}::uuid, ${at}::timestamptz,
                ${at}::timestamptz + make_interval(mins => ${limit.durationMinutes}), 0)`);
    }
    await tx.insert(usageOperationWindow).values({
      operationId,
      limitId: limit.id,
      startsAt: startsAt ?? at,
    });
  }
}
