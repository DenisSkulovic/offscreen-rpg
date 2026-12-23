import type { BillingStripeClient } from '../stripe/stripe.client.js';
import { idOf } from '../stripe/stripe-object.rules.js';
import type { ProjectionWriteService } from './projection-write.service.js';
import type { SyncOutcome } from './projection.types.js';

/** Reads objects from Stripe by id and projects them; event payloads are never projected. */
export class ProjectionSyncService {
  constructor(
    private readonly stripe: BillingStripeClient,
    private readonly projection: ProjectionWriteService,
  ) {}

  /** Read one subscription from Stripe with its latest invoice and project it (BIL-16). */
  async syncSubscription(subscriptionId: string): Promise<SyncOutcome> {
    const ticket = await this.projection.takeTicket();
    const subscription = await this.stripe.retrieveSubscription(subscriptionId);
    return this.projection.writeSubscription(subscription, ticket);
  }

  /** Read one invoice from Stripe, project it, then sync its subscription. */
  async syncInvoice(invoiceId: string): Promise<SyncOutcome> {
    const ticket = await this.projection.takeTicket();
    const invoice = await this.stripe.retrieveInvoice(invoiceId);
    const outcome = await this.projection.writeInvoice(invoice, ticket);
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
    const ticket = await this.projection.takeTicket();
    const list = await this.stripe.listSubscriptions(customerId);
    for (const subscription of list.data) {
      await this.projection.writeSubscription(subscription, ticket);
    }
    await this.projection.markCustomerSynced(customerId);
  }

  listLeastRecentlySynced(limit: number) {
    return this.projection.listLeastRecentlySynced(limit);
  }
}
