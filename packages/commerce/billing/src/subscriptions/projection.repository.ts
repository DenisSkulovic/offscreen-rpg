import { and, eq, lt, notInArray, sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  billingCustomer,
  billingInvoice,
  billingSubscription,
} from '../db/tables/index.js';
import { ENDED_STATUSES } from './projection.types.js';

export type SubscriptionRow = typeof billingSubscription.$inferSelect;
export type InvoiceRow = typeof billingInvoice.$inferSelect;

export interface CustomerLink {
  readonly userId: string;
  readonly customerId: string;
}

export interface InvoiceKey {
  readonly userId: string;
  readonly invoiceId: string;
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

  /** One that Stripe no longer has counts as canceled, under a ticket as every write (BIL-18, BIL-231). */
  async markGone(
    db: Executor,
    subscriptionId: string,
    ticket: bigint,
  ): Promise<void> {
    await db
      .update(billingSubscription)
      .set({
        status: 'canceled',
        endedAt: sql`coalesce(${billingSubscription.endedAt}, now())`,
        syncTicket: ticket,
      })
      .where(
        and(
          eq(billingSubscription.stripeSubscriptionId, subscriptionId),
          lt(billingSubscription.syncTicket, ticket),
        ),
      );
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

  /**
   * Links the Customer to an account that has started a checkout; a link that exists stays
   * (BIL-3, BIL-43, BIL-186, BIL-188).
   */
  async linkCustomer(
    db: Executor,
    { userId, customerId }: CustomerLink,
  ): Promise<void> {
    await db.execute(sql`
      INSERT INTO
        billing_customer (user_id, stripe_customer_id)
      SELECT
        ${userId},
        ${customerId}
      WHERE
        EXISTS (
          SELECT
          FROM
            billing_operation
          WHERE
            user_id = ${userId}
            AND kind = 'checkout'
        )
      ON CONFLICT DO NOTHING
    `);
  }

  async findCustomerId(
    db: Executor,
    userId: string,
  ): Promise<string | undefined> {
    const [row] = await db
      .select({ id: billingCustomer.stripeCustomerId })
      .from(billingCustomer)
      .where(eq(billingCustomer.userId, userId));
    return row?.id;
  }

  /**
   * Moves the account's link, only while its Customer has no subscription at all and the new one
   * is linked to no account (BIL-188, BIL-192). The new one was never listed (BIL-108).
   */
  async moveLink(
    db: Executor,
    { userId, customerId }: CustomerLink,
  ): Promise<void> {
    await db.execute(sql`
      UPDATE billing_customer AS linked
      SET
        stripe_customer_id = ${customerId},
        synced_at = NULL
      WHERE
        linked.user_id = ${userId}
        AND EXISTS (
          SELECT
          FROM
            billing_operation
          WHERE
            user_id = ${userId}
            AND kind = 'checkout'
        )
        AND NOT EXISTS (
          SELECT
          FROM
            billing_subscription
          WHERE
            stripe_customer_id = linked.stripe_customer_id
        )
        AND NOT EXISTS (
          SELECT
          FROM
            billing_customer
          WHERE
            stripe_customer_id = ${customerId}
        )
    `);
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
}
