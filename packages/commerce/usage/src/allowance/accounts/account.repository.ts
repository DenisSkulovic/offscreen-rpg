import { randomUUID } from 'node:crypto';
import { desc, eq, isNull } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { usageAccount, usageFreezeChange } from '../../db/tables/index.js';
import type { FreezeState } from './account.rules.js';

type AccountRow = typeof usageAccount.$inferSelect;
type FreezeRow = typeof usageFreezeChange.$inferSelect;

/** The paying accounts and the record of the freezes. */
export class AccountRepository {
  async findByUser(
    db: Executor,
    userId: string,
  ): Promise<AccountRow | undefined> {
    const [account] = await db
      .select()
      .from(usageAccount)
      .where(eq(usageAccount.userId, userId));
    return account;
  }

  /** Holds the user's account for the rest of the transaction, beside the caller's own work (USG-1). */
  async lockByUser(tx: Tx, userId: string): Promise<AccountRow | undefined> {
    const [account] = await tx
      .select()
      .from(usageAccount)
      .where(eq(usageAccount.userId, userId))
      .for('update');
    return account;
  }

  /** Holds the account for the rest of the transaction, beside rows that refer to it (USG-289). */
  async holdById(tx: Tx, accountId: string): Promise<void> {
    // Serializes the openings of one account, so that what they count is still true when they write.
    await tx
      .select({ id: usageAccount.id })
      .from(usageAccount)
      .where(eq(usageAccount.id, accountId))
      .for('no key update');
  }

  async accountExists(db: Executor, accountId: string): Promise<boolean> {
    const [account] = await db
      .select({ id: usageAccount.id })
      .from(usageAccount)
      .where(eq(usageAccount.id, accountId));
    return account !== undefined;
  }

  async insertIfAbsent(tx: Tx, userId: string): Promise<void> {
    await tx
      .insert(usageAccount)
      .values({ id: randomUUID(), userId })
      .onConflictDoNothing({ target: usageAccount.userId });
  }

  /** The latest freeze change of the account, or of the platform for null; undefined when none was recorded. */
  async findLatestFreeze(
    db: Executor,
    accountId: string | null,
  ): Promise<FreezeState | undefined> {
    const [latest] = await db
      .select()
      .from(usageFreezeChange)
      .where(this.matchFreezeChanges(accountId))
      .orderBy(desc(usageFreezeChange.version))
      .limit(1);
    if (latest === undefined) {
      return undefined;
    }
    const { frozen, version, operatorId, reason, changedAt } = latest;
    return { frozen, version, operatorId, reason, changedAt };
  }

  async findFreezeByChangeId(
    tx: Tx,
    changeId: string,
  ): Promise<FreezeRow | undefined> {
    const [recorded] = await tx
      .select()
      .from(usageFreezeChange)
      .where(eq(usageFreezeChange.changeId, changeId));
    return recorded;
  }

  async insertFreeze(
    tx: Tx,
    change: typeof usageFreezeChange.$inferInsert,
  ): Promise<void> {
    await tx.insert(usageFreezeChange).values(change);
  }

  /** The freeze changes of one account, or of the platform for null. */
  private matchFreezeChanges(accountId: string | null): SQL {
    return accountId === null
      ? isNull(usageFreezeChange.accountId)
      : eq(usageFreezeChange.accountId, accountId);
  }
}
