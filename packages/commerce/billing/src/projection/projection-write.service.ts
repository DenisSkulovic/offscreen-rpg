import type Stripe from 'stripe';
import type { Db } from '@offscreen/db';
import type { CustomerRepository } from '../customers/customer.repository.js';
import { idOf } from '../stripe/stripe-object.rules.js';
import { toInvoiceRow, toSubscriptionRow } from './projection.mapper.js';
import type { ProjectionRepository } from './projection.repository.js';
import { projectionOwner } from './projection.rules.js';
import type { SyncOutcome } from './projection.types.js';

/**
 * Writes objects read from Stripe into the projection (BIL-16 to BIL-19). A ticket taken
 * before the read orders the writes, so an earlier sync never overwrites a later one.
 */
export class ProjectionWriteService {
  constructor(
    private readonly db: Db,
    private readonly projections: ProjectionRepository,
    private readonly customers: CustomerRepository,
    private readonly offerPriceId: string,
  ) {}

  takeTicket(): Promise<bigint> {
    return this.projections.nextTicket(this.db);
  }

  async writeSubscription(
    subscription: Stripe.Subscription,
    ticket: bigint,
  ): Promise<SyncOutcome> {
    const owner = await this.findOwner(subscription);
    if (!('userId' in owner)) {
      return owner.outcome;
    }
    await this.projections.saveSubscription(
      this.db,
      toSubscriptionRow(
        subscription,
        { userId: owner.userId, ticket },
        this.offerPriceId,
      ),
    );
    const invoice = subscription.latest_invoice;
    if (invoice !== null && typeof invoice === 'object') {
      await this.writeInvoice(invoice, ticket);
    }
    return 'synced';
  }

  async writeInvoice(
    invoice: Stripe.Invoice,
    ticket: bigint,
  ): Promise<SyncOutcome> {
    const owner = await this.findOwner({ ...invoice, metadata: null });
    if (!('userId' in owner)) {
      return owner.outcome;
    }
    await this.projections.saveInvoice(
      this.db,
      toInvoiceRow(invoice, { userId: owner.userId, ticket }),
    );
    return 'synced';
  }

  markCustomerSynced(customerId: string): Promise<void> {
    return this.customers.markSynced(this.db, customerId);
  }

  listLeastRecentlySynced(limit: number) {
    return this.customers.listLeastRecentlySynced(this.db, limit);
  }

  /** The account a Stripe object belongs to, through Billing's mapping only (BIL-17). */
  private async findOwner(object: {
    customer: string | { id: string } | null;
    livemode: boolean;
    metadata?: Stripe.Metadata | null;
  }) {
    const customerId = idOf(object.customer);
    const userId = customerId
      ? await this.customers.findUserId(this.db, customerId)
      : null;
    return projectionOwner(object, userId ?? undefined);
  }
}
