import { and, asc, eq, gt } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { usageMeter } from '../db/tables/index.js';
import { buildScopeKey, type Scope } from '../meters/meter.rules.js';
import type { Mode } from '../finance/usage-value.schema.js';

export class AccountSpendingRepository {
  /** The account's meters in `mode`, in scope-key order, strictly after `after`. */
  readPage(
    db: Executor,
    {
      accountId,
      mode,
      after,
      limit,
    }: {
      readonly accountId: string;
      readonly mode: Mode;
      readonly after: Scope | null;
      readonly limit: number;
    },
  ) {
    return db
      .select()
      .from(usageMeter)
      .where(
        and(
          eq(usageMeter.mode, mode),
          eq(usageMeter.accountId, accountId),
          after ? gt(usageMeter.scopeKey, buildScopeKey(after)) : undefined,
        ),
      )
      .orderBy(asc(usageMeter.scopeKey))
      .limit(limit);
  }
}
