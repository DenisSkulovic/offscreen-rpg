import { randomUUID } from 'node:crypto';
import { asc, desc, eq, gt, isNull } from 'drizzle-orm';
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

  async accountExists(tx: Tx, accountId: string): Promise<boolean> {
    const [account] = await tx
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

  /** Accounts in user-identifier order, strictly after `after`. */
  async listAccounts(
    db: Executor,
    after: string | null,
    size: number,
  ): Promise<readonly AccountRow[]> {
    return await db
      .select()
      .from(usageAccount)
      .where(after === null ? undefined : gt(usageAccount.userId, after))
      .orderBy(asc(usageAccount.userId))
      .limit(size);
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
