import { and, desc, eq, notInArray, sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  billingInvoice,
  billingSubscription,
  billingSyncTicket,
} from '../db/tables/billing.table.js';
import { ENDED_STATUSES } from './projection.types.js';

/** The local projection of Stripe subscriptions and invoices (BIL-16 to BIL-19). */
export class ProjectionRepository {
  async nextTicket(db: Executor): Promise<bigint> {
    const result = await db.execute<{ ticket: string }>(
      sql`select nextval(${billingSyncTicket.seqName}) as ticket`,
    );
    return BigInt(String(result.rows[0]?.ticket));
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

  /** Under the same ticket rule as a subscription (BIL-19). */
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

  listSubscriptions(db: Executor, userId: string) {
    return db
      .select()
      .from(billingSubscription)
      .where(eq(billingSubscription.userId, userId))
      .orderBy(desc(billingSubscription.syncedAt));
  }

  async findInvoice(db: Executor, userId: string, invoiceId: string) {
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
}
