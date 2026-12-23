import type Stripe from 'stripe';
import type { Tx } from '@offscreen/db';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import { idOf } from '../stripe/stripe-object.rules.js';
import { toInvoiceRow, toSubscriptionRow } from './projection.mapper.js';
import type { ProjectionRepository } from './projection.repository.js';
import { projectionOwner } from './projection.rules.js';
import type { SyncOutcome } from './projection.types.js';

/**
 * Our copy of subscriptions and invoices, read from Stripe by id (BIL-16 to BIL-19); event
 * payloads are never projected. A ticket taken before the read orders the writes, so an
 * earlier sync never overwrites a later one.
 */
export class ProjectionService {
  constructor(
    private readonly projections: ProjectionRepository,
    private readonly stripe: BillingStripeClient,
    /** The Price that is the membership offer (BIL-16). */
    readonly offerPriceId: string,
  ) {}

  /** Read one subscription from Stripe with its latest invoice and project it (BIL-16). */
  async syncSubscription(subscriptionId: string): Promise<SyncOutcome> {
    const ticket = await this.projections.nextTicket();
    const subscription = await this.stripe.retrieveSubscription(subscriptionId);
    return this.writeSubscription(subscription, ticket);
  }

  /** Read one invoice from Stripe, project it, then sync its subscription. */
  async syncInvoice(invoiceId: string): Promise<SyncOutcome> {
    const ticket = await this.projections.nextTicket();
    const invoice = await this.stripe.retrieveInvoice(invoiceId);
    const outcome = await this.writeInvoice(invoice, ticket);
    const subscriptionId = idOf(
      invoice.parent?.subscription_details?.subscription,
    );
    if (outcome !== 'synced' || subscriptionId === null) {
      return outcome;
    }
    return this.syncSubscription(subscriptionId);
  }

  /** List every subscription of one Customer from Stripe and project each (BIL-6, BIL-23). */
  async syncCustomer(customerId: string): Promise<void> {
    const ticket = await this.projections.nextTicket();
    const list = await this.stripe.listSubscriptions(customerId);
    for (const subscription of list.data) {
      await this.writeSubscription(subscription, ticket);
    }
    await this.projections.markCustomerSynced(customerId);
  }

  listLeastRecentlySynced(limit: number) {
    return this.projections.listLeastRecentlySynced(limit);
  }

  /** Read within `tx` when the caller decides under a lock (BIL-6). */
  hasUnendedSubscription(userId: string, tx?: Tx): Promise<boolean> {
    return this.projections.hasUnendedSubscription(userId, tx);
  }

  listSubscriptions(userId: string) {
    return this.projections.listSubscriptions(userId);
  }

  findInvoice(userId: string, invoiceId: string) {
    return this.projections.findInvoice(userId, invoiceId);
  }

  private async writeSubscription(
    subscription: Stripe.Subscription,
    ticket: bigint,
  ): Promise<SyncOutcome> {
    const owner = await this.findOwner(subscription);
    if (!('userId' in owner)) {
      return owner.outcome;
    }
    await this.projections.saveSubscription(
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

  private async writeInvoice(
    invoice: Stripe.Invoice,
    ticket: bigint,
  ): Promise<SyncOutcome> {
    const owner = await this.findOwner({ ...invoice, metadata: null });
    if (!('userId' in owner)) {
      return owner.outcome;
    }
    await this.projections.saveInvoice(
      toInvoiceRow(invoice, { userId: owner.userId, ticket }),
    );
    return 'synced';
  }

  /** The account a Stripe object belongs to, through Billing's mapping only (BIL-17). */
  private async findOwner(object: {
    customer: string | { id: string } | null;
    livemode: boolean;
    metadata?: Stripe.Metadata | null;
  }) {
    const customerId = idOf(object.customer);
    const userId = customerId
      ? await this.projections.findCustomerOwner(customerId)
      : null;
    return projectionOwner(object, userId ?? undefined);
  }
}
