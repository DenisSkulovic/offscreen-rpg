import { and, eq, notInArray, sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  billingCustomer,
  billingInvoice,
  billingSubscription,
} from '../db/tables/billing.table.js';
import { ENDED_STATUSES } from './projection.types.js';

export type SubscriptionRow = typeof billingSubscription.$inferSelect;
export type InvoiceRow = typeof billingInvoice.$inferSelect;

export interface InvoiceKey {
  readonly userId: string;
  readonly invoiceId: string;
}

export interface CustomerReference {
  readonly id: string;
}

/** The local projection of Stripe subscriptions and invoices (BIL-16, BIL-19). */
export class ProjectionRepository {
  async nextTicket(db: Executor): Promise<bigint> {
    const { rows } = await db.execute<{ readonly ticket: string }>(sql`
      SELECT
        nextval('billing_sync_ticket') AS ticket
    `);
    const [row] = rows;
    if (row === undefined) {
      throw new Error('no ticket was drawn');
    }
    return BigInt(row.ticket);
  }

  /** A row a later sync wrote is left as it is (BIL-18). */
  async saveSubscription(
    db: Executor,
    row: typeof billingSubscription.$inferInsert,
  ): Promise<void> {
    await db
      .insert(billingSubscription)
      .values(row)
      .onConflictDoUpdate({
        target: billingSubscription.stripeSubscriptionId,
        set: row,
        setWhere: sql`${billingSubscription.syncTicket} < excluded.sync_ticket`,
      });
  }

  /** A row a later sync wrote is left as it is (BIL-18). */
  async saveInvoice(
    db: Executor,
    row: typeof billingInvoice.$inferInsert,
  ): Promise<void> {
    await db
      .insert(billingInvoice)
      .values(row)
      .onConflictDoUpdate({
        target: billingInvoice.stripeInvoiceId,
        set: row,
        setWhere: sql`${billingInvoice.syncTicket} < excluded.sync_ticket`,
      });
  }

  async hasUnendedSubscription(db: Executor, userId: string): Promise<boolean> {
    const rows = await db
      .select({ id: billingSubscription.stripeSubscriptionId })
      .from(billingSubscription)
      .where(
        and(
          eq(billingSubscription.userId, userId),
          notInArray(billingSubscription.status, [...ENDED_STATUSES]),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async listSubscriptions(
    db: Executor,
    userId: string,
  ): Promise<readonly SubscriptionRow[]> {
    return await db
      .select()
      .from(billingSubscription)
      .where(eq(billingSubscription.userId, userId));
  }

  async findInvoice(
    db: Executor,
    { userId, invoiceId }: InvoiceKey,
  ): Promise<InvoiceRow | undefined> {
    const [invoice] = await db
      .select()
      .from(billingInvoice)
      .where(
        and(
          eq(billingInvoice.stripeInvoiceId, invoiceId),
          eq(billingInvoice.userId, userId),
        ),
      );
    return invoice;
  }

  /** The account a Customer is mapped to (BIL-17). */
  async findCustomerOwner(
    db: Executor,
    customerId: string,
  ): Promise<string | undefined> {
    const [row] = await db
      .select({ userId: billingCustomer.userId })
      .from(billingCustomer)
      .where(eq(billingCustomer.stripeCustomerId, customerId));
    return row?.userId;
  }

  async findSyncedAt(db: Executor, userId: string): Promise<Date | undefined> {
    const [mapping] = await db
      .select({ syncedAt: billingCustomer.syncedAt })
      .from(billingCustomer)
      .where(eq(billingCustomer.userId, userId));
    return mapping?.syncedAt ?? undefined;
  }

  async markCustomerSynced(db: Executor, customerId: string): Promise<void> {
    await db
      .update(billingCustomer)
      .set({ syncedAt: sql`now()` })
      .where(eq(billingCustomer.stripeCustomerId, customerId));
  }

  /** A Customer that was never synced comes first (BIL-116). */
  async listLeastRecentlySynced(
    db: Executor,
    limit: number,
  ): Promise<readonly CustomerReference[]> {
    return await db
      .select({ id: billingCustomer.stripeCustomerId })
      .from(billingCustomer)
      .orderBy(sql`${billingCustomer.syncedAt} ASC NULLS FIRST`)
      .limit(limit);
  }
}
