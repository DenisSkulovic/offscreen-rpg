import { desc, eq, isNull } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { usageFreezeChange } from '../db/tables/index.js';
import type { FreezeState } from './freeze.types.js';

const subject = (accountId: string | null) =>
  accountId === null
    ? isNull(usageFreezeChange.accountId)
    : eq(usageFreezeChange.accountId, accountId);

export class FreezeRepository {
  /** The latest change of the account, or of the platform for null; null when nothing was recorded. */
  async findLatest(
    db: Executor,
    accountId: string | null,
  ): Promise<FreezeState | null> {
    const [latest] = await db
      .select()
      .from(usageFreezeChange)
      .where(subject(accountId))
      .orderBy(desc(usageFreezeChange.version))
      .limit(1);
    if (latest === undefined) {
      return null;
    }
    const { frozen, version, operatorId, reason, changedAt } = latest;
    return { frozen, version, operatorId, reason, changedAt };
  }

  async findByChangeId(tx: Tx, changeId: string) {
    const [recorded] = await tx
      .select()
      .from(usageFreezeChange)
      .where(eq(usageFreezeChange.changeId, changeId));
    return recorded;
  }

  async insert(
    tx: Tx,
    change: typeof usageFreezeChange.$inferInsert,
  ): Promise<void> {
    await tx.insert(usageFreezeChange).values(change);
  }
}
