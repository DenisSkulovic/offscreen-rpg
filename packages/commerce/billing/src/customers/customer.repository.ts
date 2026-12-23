import { eq, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { billingCustomer } from '../db/tables/billing.table.js';

/** The account's one Stripe Customer (BIL-3). */
export class CustomerRepository {
  async findCustomerId(db: Executor, userId: string): Promise<string | null> {
    const [row] = await db
      .select({ id: billingCustomer.stripeCustomerId })
      .from(billingCustomer)
      .where(eq(billingCustomer.userId, userId));
    return row?.id ?? null;
  }

  async findUserId(db: Executor, customerId: string): Promise<string | null> {
    const [row] = await db
      .select({ userId: billingCustomer.userId })
      .from(billingCustomer)
      .where(eq(billingCustomer.stripeCustomerId, customerId));
    return row?.userId ?? null;
  }

  /** A mapping that already exists stays. */
  async insertMapping(
    tx: Tx,
    userId: string,
    customerId: string,
  ): Promise<void> {
    await tx
      .insert(billingCustomer)
      .values({ userId, stripeCustomerId: customerId })
      .onConflictDoNothing();
  }

  async findSyncedAt(db: Executor, userId: string): Promise<Date | null> {
    const [mapping] = await db
      .select({ syncedAt: billingCustomer.syncedAt })
      .from(billingCustomer)
      .where(eq(billingCustomer.userId, userId));
    return mapping?.syncedAt ?? null;
  }

  async markSynced(db: Executor, customerId: string): Promise<void> {
    await db
      .update(billingCustomer)
      .set({ syncedAt: sql`now()` })
      .where(eq(billingCustomer.stripeCustomerId, customerId));
  }

  listLeastRecentlySynced(db: Executor, limit: number) {
    return db
      .select({ id: billingCustomer.stripeCustomerId })
      .from(billingCustomer)
      .orderBy(sql`${billingCustomer.syncedAt} asc nulls first`)
      .limit(limit);
  }
}
