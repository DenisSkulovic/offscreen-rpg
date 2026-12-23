import type { CheckoutRepository } from '../checkout/checkout.repository.js';
import type { CheckoutService } from '../checkout/checkout.service.js';
import type { StripeEventService } from '../events/stripe-event.service.js';
import type { ProjectionService } from '../projection/projection.service.js';
import { currentSubscription } from '../projection/projection.rules.js';
import type { BillingView } from '../schemas/billing-view.schema.js';
import { accountView, isRecentlySynced } from './membership-view.rules.js';
import { readSweepLimit } from './sweep.rules.js';

interface ReconcileCounts {
  readonly operations: number;
  readonly events: number;
  readonly checkouts: number;
  readonly customers: number;
}

/*
 * What the account sees (BIL-21, BIL-22) and the recovery of lost responses and missed
 * events (BIL-23 to BIL-25), always from Stripe's objects.
 */
export class MembershipService {
  constructor(
    private readonly records: CheckoutRepository,
    private readonly projection: ProjectionService,
    private readonly checkout: CheckoutService,
    private readonly stripeEvents: StripeEventService,
  ) {}

  /** The account's own view from the projection alone; never calls Stripe (BIL-21, BIL-22). */
  async readBilling(userId: string): Promise<BillingView> {
    const subscriptions = await this.projection.listSubscriptions(userId);
    const invoiceId = currentSubscription(subscriptions)?.latestInvoiceId;
    return accountView(
      {
        subscriptions,
        latestInvoice: invoiceId
          ? await this.projection.findInvoice(userId, invoiceId)
          : undefined,
        checkouts: await this.records.findInFlight(userId, 'checkout'),
        hasCustomer: (await this.records.findCustomerId(userId)) !== null,
      },
      Date.now(),
    );
  }

  /**
   * A browser returning from Checkout only triggers the read from Stripe; it proves nothing
   * (BIL-23).
   */
  async refreshAccount(userId: string): Promise<BillingView> {
    const customer = await this.records.findCustomerId(userId);
    if (!customer) {
      return this.readBilling(userId);
    }
    const syncedAt = await this.records.findSyncedAt(userId);
    if (!isRecentlySynced(syncedAt, Date.now())) {
      await this.syncFromStripe(userId, customer);
    }
    return this.readBilling(userId);
  }

  /** One bounded sweep: each phase takes at most `limit` rows, oldest first (BIL-24). */
  async reconcileBilling(limit = 25): Promise<ReconcileCounts> {
    const most = readSweepLimit(limit);
    const operations = await this.recoverOperations(most);
    const events = await this.processEvents(most);
    const checkouts = await this.resolveExpiredCheckouts(most);
    const customers = await this.syncCustomers(most);
    return { operations, events, checkouts, customers };
  }

  /** Best effort: on a failure the projection stays as it was, and the sweep tries again. */
  private async syncFromStripe(
    userId: string,
    customerId: string,
  ): Promise<void> {
    try {
      await this.projection.syncCustomer(customerId);
      const operation = await this.records.findOpen(userId, 'checkout');
      if (operation) {
        await this.checkout.settleCheckout(operation);
      }
    } catch {
      return;
    }
  }

  private async recoverOperations(limit: number): Promise<number> {
    return this.workThrough(
      await this.records.listPending(limit),
      (operation) =>
        operation.kind === 'customer'
          ? this.checkout.resumeCustomer(operation)
          : this.checkout.settleCheckout(operation),
    );
  }

  private async processEvents(limit: number): Promise<number> {
    return this.workThrough(
      await this.stripeEvents.listUnprocessed(limit),
      ({ id }) => this.stripeEvents.processEvent(id),
    );
  }

  private async resolveExpiredCheckouts(limit: number): Promise<number> {
    return this.workThrough(
      await this.records.listExpiredCheckouts(limit),
      (operation) => this.checkout.resolveSession(operation),
    );
  }

  private async syncCustomers(limit: number): Promise<number> {
    return this.workThrough(
      await this.projection.listLeastRecentlySynced(limit),
      ({ id }) => this.projection.syncCustomer(id),
    );
  }

  /** Works through the items in turn; one item's failure never stops the sweep, the next sweep retries it. */
  private async workThrough<T>(
    items: readonly T[],
    work: (item: T) => Promise<unknown>,
  ): Promise<number> {
    for (const item of items) {
      try {
        await work(item);
      } catch {
        // Left for the next sweep.
      }
    }
    return items.length;
  }
}
