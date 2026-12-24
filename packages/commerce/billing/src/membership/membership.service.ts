import type { CheckoutRepository } from '../checkout/checkout.repository.js';
import type { Operation } from '../checkout/checkout.types.js';
import type { CheckoutService } from '../checkout/checkout.service.js';
import type { StripeEventService } from '../events/stripe-event.service.js';
import type { ProjectionService } from '../projection/projection.service.js';
import { currentSubscription } from '../projection/projection.rules.js';
import { errorCode } from '../stripe/stripe-error.rules.js';
import type { BillingView } from '../schemas/billing-view.schema.js';
import { accountView, isRecentlySynced } from './membership-view.rules.js';
import {
  failureCode,
  readSweepLimit,
  type ItemAnswer,
  type PhaseCount,
} from './sweep.rules.js';

/** One sweep's phases (BIL-24). */
export type SweepReport = Readonly<
  Record<'operations' | 'events' | 'checkouts' | 'customers', PhaseCount>
>;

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
        checkouts: await this.records.listInFlight(userId, 'checkout'),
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
    const checkout = await this.records.findInFlight(userId, 'checkout');
    // Written last when Stripe answered with the page; a pending one has no page yet.
    const openedAt = checkout?.state === 'open' ? checkout.updatedAt : null;
    if (!isRecentlySynced(syncedAt, openedAt, Date.now())) {
      await this.syncFromStripe(customer, checkout);
    }
    return this.readBilling(userId);
  }

  /** One bounded sweep: each phase takes at most `limit` rows, oldest first (BIL-24). */
  async reconcileBilling(limit = 25): Promise<SweepReport> {
    const most = readSweepLimit(limit);
    const operations = await this.recoverOperations(most);
    const events = await this.processEvents(most);
    const checkouts = await this.resolveExpiredCheckouts(most);
    const customers = await this.syncCustomers(most);
    return { operations, events, checkouts, customers };
  }

  /** Best effort: on a failure the projection stays as it was, and the sweep tries again. */
  private async syncFromStripe(
    customerId: string,
    checkout: Operation | null,
  ): Promise<void> {
    let failed: string | null = null;
    try {
      await this.projection.syncCustomer(customerId);
      if (checkout) {
        failed = failureCode(await this.checkout.settleCheckout(checkout));
      }
    } catch (error) {
      failed = errorCode(error);
    }
    if (failed !== null) {
      console.error(`billing: refresh from Stripe failed: ${failed}`);
    }
  }

  private async recoverOperations(limit: number): Promise<PhaseCount> {
    return this.workThrough(
      await this.records.listPending(limit),
      (operation) =>
        operation.kind === 'customer'
          ? this.checkout.resumeCustomer(operation)
          : this.checkout.settleCheckout(operation),
    );
  }

  private async processEvents(limit: number): Promise<PhaseCount> {
    return this.workThrough(
      await this.stripeEvents.listUnprocessed(limit),
      ({ id }) => this.stripeEvents.processEvent(id),
    );
  }

  private async resolveExpiredCheckouts(limit: number): Promise<PhaseCount> {
    return this.workThrough(
      await this.records.listExpiredCheckouts(limit),
      (operation) => this.checkout.resolveSession(operation),
    );
  }

  private async syncCustomers(limit: number): Promise<PhaseCount> {
    return this.workThrough(
      await this.projection.listLeastRecentlySynced(limit),
      async ({ id }) => {
        await this.projection.syncCustomer(id);
        return undefined;
      },
    );
  }

  /** Works through the items in turn; one that fails is counted and left for the next sweep. */
  private async workThrough<T>(
    items: readonly T[],
    work: (item: T) => Promise<ItemAnswer>,
  ): Promise<PhaseCount> {
    const failures = [];
    for (const item of items) {
      const code = await work(item).then(failureCode, errorCode);
      if (code !== null) {
        failures.push(code);
      }
    }
    return { taken: items.length, failures };
  }
}
