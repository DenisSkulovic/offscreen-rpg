import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { JoinedWindow } from './decisions/admission.js';
import { usageOperationWindow } from './db/tables/index.js';

/** Records the elapsed windows the operation is counted in, creating those it opens (USG-64). */
export async function recordWindows(
  tx: Tx,
  operationId: string,
  windows: readonly JoinedWindow[],
): Promise<void> {
  for (const { limitId, startsAt, opensMinutes } of windows) {
    if (opensMinutes !== null) {
      await tx.execute(sql`
        insert into usage_limit_window (limit_id, starts_at, ends_at, settled_microusd)
        values (${limitId}::uuid, ${startsAt}::timestamptz,
                ${startsAt}::timestamptz + make_interval(mins => ${opensMinutes}), 0)`);
    }
    await tx
      .insert(usageOperationWindow)
      .values({ operationId, limitId, startsAt });
  }
}
