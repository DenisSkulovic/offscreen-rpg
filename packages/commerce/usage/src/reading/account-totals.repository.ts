import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { usageLimit, usageMeter } from '../db/tables/index.js';

/** The money of several accounts over all their spending. */
export class AccountTotalsRepository {
  /** The active lifetime limits over all spending. */
  readAllowances(db: Executor, ids: readonly string[]) {
    return db
      .select()
      .from(usageLimit)
      .where(
        and(
          inArray(usageLimit.accountId, [...ids]),
          eq(usageLimit.window, 'lifetime'),
          isNull(usageLimit.source),
          isNull(usageLimit.provider),
          isNull(usageLimit.item),
          isNull(usageLimit.retiredAt),
        ),
      );
  }

  /** The meters over all spending. */
  readSpent(db: Executor, ids: readonly string[]) {
    return db
      .select()
      .from(usageMeter)
      .where(
        and(
          inArray(usageMeter.accountId, [...ids]),
          isNull(usageMeter.source),
          isNull(usageMeter.provider),
          isNull(usageMeter.item),
        ),
      );
  }
}
