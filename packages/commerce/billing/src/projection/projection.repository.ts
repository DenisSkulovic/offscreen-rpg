import { and, desc, eq, notInArray, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import {
  billingCustomer,
  billingInvoice,
  billingSubscription,
  billingSyncTicket,
} from '../db/tables/billing.table.js';
import { ENDED_STATUSES } from './projection.types.js';

/** The local projection of Stripe subscriptions and invoices (BIL-16 to BIL-19). */
export class ProjectionRepository {
  constructor(private readonly db: Db) {}

  async nextTicket(): Promise<bigint> {
    const result = await this.db.execute<{ ticket: string }>(
      sql`select nextval(${billingSyncTicket.seqName}) as ticket`,
    );
    return BigInt(String(result.rows[0]?.ticket));
  }

  /** A row a later sync wrote is left as it is (BIL-18). */
  async saveSubscription(
    row: typeof billingSubscription.$inferInsert,
  ): Promise<void> {
    await this.db
      .insert(billingSubscription)
      .values(row)
      .onConflictDoUpdate({
        target: billingSubscription.stripeSubscriptionId,
        set: row,
        setWhere: sql`${billingSubscription.syncTicket} < excluded.sync_ticket`,
      });
  }

  /** Under the same ticket rule as a subscription (BIL-19). */
  async saveInvoice(row: typeof billingInvoice.$inferInsert): Promise<void> {
    await this.db
      .insert(billingInvoice)
      .values(row)
      .onConflictDoUpdate({
        target: billingInvoice.stripeInvoiceId,
        set: row,
        setWhere: sql`${billingInvoice.syncTicket} < excluded.sync_ticket`,
      });
  }

  /** Read within `tx` when the caller decides under a lock. */
  async hasUnendedSubscription(userId: string, tx?: Tx): Promise<boolean> {
    const rows = await (tx ?? this.db)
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

  listSubscriptions(userId: string) {
    return this.db
      .select()
      .from(billingSubscription)
      .where(eq(billingSubscription.userId, userId))
      .orderBy(desc(billingSubscription.syncedAt));
  }

  async findInvoice(userId: string, invoiceId: string) {
    const [invoice] = await this.db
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
  async findCustomerOwner(customerId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ userId: billingCustomer.userId })
      .from(billingCustomer)
      .where(eq(billingCustomer.stripeCustomerId, customerId));
    return row?.userId ?? null;
  }

  async markCustomerSynced(customerId: string): Promise<void> {
    await this.db
      .update(billingCustomer)
      .set({ syncedAt: sql`now()` })
      .where(eq(billingCustomer.stripeCustomerId, customerId));
  }

  listLeastRecentlySynced(limit: number) {
    return this.db
      .select({ id: billingCustomer.stripeCustomerId })
      .from(billingCustomer)
      .orderBy(sql`${billingCustomer.syncedAt} asc nulls first`)
      .limit(limit);
  }
}
