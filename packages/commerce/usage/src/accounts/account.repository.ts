import { randomUUID } from 'node:crypto';
import { asc, eq, gt } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { usageAccount } from '../db/tables/index.js';

type AccountRow = typeof usageAccount.$inferSelect;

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

  async lockByUser(tx: Tx, userId: string): Promise<AccountRow | undefined> {
    const [account] = await tx
      .select()
      .from(usageAccount)
      .where(eq(usageAccount.userId, userId))
      .for('update');
    return account;
  }

  async insertIfAbsent(tx: Tx, userId: string): Promise<void> {
    await tx
      .insert(usageAccount)
      .values({ id: randomUUID(), userId })
      .onConflictDoNothing({ target: usageAccount.userId });
  }

  /** Accounts in user-identifier order, strictly after `after`. */
  readPage(
    db: Executor,
    after: string | null,
    size: number,
  ): Promise<AccountRow[]> {
    return db
      .select()
      .from(usageAccount)
      .where(after === null ? undefined : gt(usageAccount.userId, after))
      .orderBy(asc(usageAccount.userId))
      .limit(size);
  }
}
