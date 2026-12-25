import type { Db } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import type { CheckoutRepository } from '../checkout/checkout.repository.js';
import type { CheckoutService } from '../checkout/checkout.service.js';
import type { Operation } from '../checkout/checkout.types.js';
import type { StripeEventService } from '../events/stripe-event.service.js';
import type { ProjectionService } from '../projection/projection.service.js';
import { currentSubscription } from '../projection/projection.rules.js';
import { errorCode } from '../stripe/stripe-error.rules.js';
import type { BillingView } from '../schemas/billing-view.schema.js';
import { accountView, isRecentlySynced } from './membership-view.rules.js';
import { failureCode, readSweepLimit } from './sweep.rules.js';
import type { ItemAnswer, PhaseCount } from './sweep.rules.js';

/** What one sweep did with each kind of item (BIL-24, BIL-117). */
export type SweepReport = Readonly<
  Record<'operations' | 'events' | 'checkouts' | 'customers', PhaseCount>
>;

const DEFAULT_LIMIT = 25;

/**
 * What the account sees (BIL-21), and the recovery of lost responses and missed events
 * from Stripe's objects (BIL-23, BIL-24).
 */
export class MembershipService {
  constructor(
    private readonly db: Db,
    private readonly records: CheckoutRepository,
    private readonly projection: ProjectionService,
    private readonly checkout: CheckoutService,
    private readonly stripeEvents: StripeEventService,
    private readonly clock: () => Date,
    private readonly logger: Pick<Logger, 'warn'> | undefined,
  ) {}

  /** The account's own view from the projection alone; never calls Stripe (BIL-21, BIL-98). */
  async readBilling(userId: string): Promise<BillingView> {
    const subscriptions = await this.projection.listSubscriptions(userId);
    const invoiceId = currentSubscription(subscriptions)?.latestInvoiceId;
    return accountView(
      {
        subscriptions,
        latestInvoice:
          invoiceId === undefined || invoiceId === null
            ? undefined
            : await this.projection.findInvoice({ userId, invoiceId }),
        checkouts: await this.records.listInFlight(this.db, userId, 'checkout'),
        hasCustomer:
          (await this.records.findCustomerId(this.db, userId)) !== undefined,
      },
      this.clock(),
    );
  }

  /**
   * A browser returning from Checkout only triggers the read from Stripe; it proves nothing
   * (BIL-23).
   */
  async refreshAccount(userId: string): Promise<BillingView> {
    const customer = await this.records.findCustomerId(this.db, userId);
    if (customer === undefined) {
      return await this.readBilling(userId);
    }
    const syncedAt = await this.records.findSyncedAt(this.db, userId);
    const checkout = await this.records.findInFlight(
      this.db,
      userId,
      'checkout',
    );
    // Written last when Stripe answered with the page; a pending one has no page yet (BIL-110).
    const checkoutOpenedAt =
      checkout?.state === 'open' ? checkout.updatedAt : undefined;
    if (!isRecentlySynced({ syncedAt, checkoutOpenedAt }, this.clock())) {
      await this.syncFromStripe(customer, checkout);
    }
    return await this.readBilling(userId);
  }

  /** One bounded sweep: each phase takes at most `limit` items (BIL-24, BIL-131). */
  async reconcileBilling(limit = DEFAULT_LIMIT): Promise<SweepReport> {
    const most = readSweepLimit(limit);
    const operations = await this.recoverOperations(most);
    const events = await this.processEvents(most);
    const checkouts = await this.resolveExpiredCheckouts(most);
    const customers = await this.syncCustomers(most);
    return { operations, events, checkouts, customers };
  }

  /** Best effort: on a failure the projection stays as it was (BIL-111, BIL-112). */
  private async syncFromStripe(
    customerId: string,
    checkout: Operation | undefined,
  ): Promise<void> {
    let failed: string | undefined;
    try {
      await this.projection.syncCustomer(customerId);
      if (checkout !== undefined) {
        failed = failureCode(await this.checkout.settleCheckout(checkout));
      }
    } catch (error) {
      failed = errorCode(error);
    }
    if (failed !== undefined) {
      this.logger?.warn(
        { code: failed },
        'membership not refreshed from stripe',
      );
    }
  }

  private async recoverOperations(limit: number): Promise<PhaseCount> {
    return await this.workThrough(
      await this.records.listPending(this.db, limit),
      (operation) =>
        operation.kind === 'customer'
          ? this.checkout.resumeCustomer(operation)
          : this.checkout.settleCheckout(operation),
    );
  }

  private async processEvents(limit: number): Promise<PhaseCount> {
    return await this.workThrough(
      await this.stripeEvents.listUnprocessed(limit),
      ({ id }) => this.stripeEvents.processEvent(id),
    );
  }

  private async resolveExpiredCheckouts(limit: number): Promise<PhaseCount> {
    return await this.workThrough(
      await this.records.listExpiredCheckouts(this.db, limit),
      (operation) => this.checkout.resolveSession(operation),
    );
  }

  private async syncCustomers(limit: number): Promise<PhaseCount> {
    return await this.workThrough(
      await this.projection.listLeastRecentlySynced(limit),
      async ({ id }) => {
        await this.projection.syncCustomer(id);
        return undefined;
      },
    );
  }

  /** Works through the items in turn; one that fails is counted and left for the next sweep (BIL-121, BIL-122). */
  private async workThrough<T>(
    items: readonly T[],
    work: (item: T) => Promise<ItemAnswer>,
  ): Promise<PhaseCount> {
    const failures: string[] = [];
    for (const item of items) {
      const code = await work(item).then(failureCode, errorCode);
      if (code !== undefined) {
        failures.push(code);
      }
    }
    return { taken: items.length, failures };
  }
}
