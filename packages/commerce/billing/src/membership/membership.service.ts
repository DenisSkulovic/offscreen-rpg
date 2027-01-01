import type { Logger } from '@offscreen/observability';
import type { CheckoutService } from '../checkout/checkout.service.js';
import type { Operation } from '../checkout/checkout.types.js';
import type { ProjectionService } from '../subscriptions/projection.service.js';
import { PERSON_LIMIT_MS } from '../stripe/stripe.client.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import { checkoutFailure } from '../checkout/checkout.rules.js';
import { currentSubscription } from '../subscriptions/projection.rules.js';
import { errorCode, stripeFailure } from '../stripe/stripe-error.rules.js';
import type { BillingView } from '../schemas/billing-view.schema.js';
import { accountView, isRecentlySynced } from './membership-view.rules.js';

/** Of the time for Stripe in a refresh, how much settling the checkout may take (BIL-178). */
const SETTLE_LIMIT_MS = 5000;

/**
 * What the account sees (BIL-21), and the recovery of lost responses and missed events
 * from Stripe's objects when the account asks (BIL-23).
 */
export class MembershipService {
  constructor(
    private readonly projection: ProjectionService,
    private readonly checkout: CheckoutService,
    private readonly clock: () => Date,
    private readonly logger: Pick<Logger, 'warn'> | undefined,
    private readonly stripe: BillingStripeClient,
  ) {}

  /** The account's own view from the projection alone; never calls Stripe (BIL-21, BIL-98). */
  async readBilling(userId: string): Promise<BillingView> {
    // First: an order finishes only once our records show its subscriptions ended (BIL-234), so one
    // that finishes between the reads never leaves an active subscription without it (BIL-231).
    const isMembershipEnding = await this.checkout.hasUnfinishedEnding(userId);
    const subscriptions = await this.projection.listSubscriptions(userId);
    const invoiceId = currentSubscription(subscriptions)?.latestInvoiceId;
    return accountView(
      {
        subscriptions,
        latestInvoice:
          invoiceId === undefined || invoiceId === null
            ? undefined
            : await this.projection.findInvoice({ userId, invoiceId }),
        checkout: await this.checkout.findCheckoutInFlight(userId),
        hasCustomer: (await this.checkout.findCustomerId(userId)) !== undefined,
        isMembershipEnding,
      },
      this.clock(),
    );
  }

  /**
   * A browser returning from Checkout only triggers the read from Stripe; it proves nothing
   * (BIL-23).
   */
  async refreshAccount(userId: string): Promise<BillingView> {
    return await this.stripe.withinTimeLimit(
      PERSON_LIMIT_MS,
      async () => await this.confirmAccount(userId),
    );
  }

  private async confirmAccount(userId: string): Promise<BillingView> {
    const customer = await this.checkout.findCustomerId(userId);
    if (customer === undefined) {
      return await this.confirmFirstPayment(userId);
    }
    const syncedAt = await this.projection.findSyncedAt(userId);
    const checkout = await this.checkout.findCheckoutInFlight(userId);
    // Written last when Stripe answered with the page; a pending one has no page yet (BIL-110).
    const checkoutOpenedAt =
      checkout?.state === 'open' ? checkout.updatedAt : undefined;
    const unconfirmed =
      !isRecentlySynced({ syncedAt, checkoutOpenedAt }, this.clock()) &&
      !(await this.syncFromStripe(customer, checkout));
    return { ...(await this.readBilling(userId)), unconfirmed };
  }

  /**
   * Without a Customer there is nothing to list: the checkout in flight tells whether it was
   * paid (BIL-107, BIL-190, BIL-191).
   */
  private async confirmFirstPayment(userId: string): Promise<BillingView> {
    const checkout = await this.checkout.findCheckoutInFlight(userId);
    const unconfirmed =
      checkout !== undefined && !(await this.confirmCheckout(checkout));
    return { ...(await this.readBilling(userId)), unconfirmed };
  }

  /** Whether the view is confirmed: a pending checkout was never shown to anyone (BIL-169). */
  private async confirmCheckout(checkout: Operation): Promise<boolean> {
    if (checkout.state === 'pending') {
      await this.stripe.withinTimeLimit(SETTLE_LIMIT_MS, async () => {
        await this.trySettling(checkout);
      });
      return true;
    }
    try {
      if (!(await this.checkout.claimSessionRead(checkout))) {
        return false;
      }
      const failed = await this.checkout.confirmSession(checkout);
      if (failed !== undefined) {
        this.warnNotRefreshed(failed);
      }
      return failed === undefined;
    } catch (error) {
      this.warnNotRefreshed(errorCode(error));
      if (stripeFailure(error) === undefined) {
        throw error;
      }
      return false;
    }
  }

  /**
   * Whether the subscriptions were synced. The checkout is settled first, so the listing holds
   * what a payment just made, and however Stripe fails it the listing follows (BIL-106). Every
   * failure is logged; one that is not Stripe's is thrown (BIL-111, BIL-112, BIL-169, BIL-170).
   */
  private async syncFromStripe(
    customerId: string,
    checkout: Operation | undefined,
  ): Promise<boolean> {
    try {
      if (checkout !== undefined) {
        await this.stripe.withinTimeLimit(SETTLE_LIMIT_MS, async () => {
          await this.trySettling(checkout);
        });
      }
      await this.projection.syncCustomer(customerId);
      return true;
    } catch (error) {
      this.warnNotRefreshed(errorCode(error));
      if (stripeFailure(error) === undefined) {
        throw error;
      }
      return false;
    }
  }

  /**
   * A failure of Stripe is only logged. An operation still in flight is settled by a later
   * refresh or checkout; the listing that follows reads the subscription of a completed one.
   */
  private async trySettling(checkout: Operation): Promise<void> {
    try {
      const failed = checkoutFailure(
        await this.checkout.settleCheckout(checkout),
      );
      if (failed !== undefined) {
        this.warnNotRefreshed(failed);
      }
    } catch (error) {
      if (stripeFailure(error) === undefined) {
        throw error;
      }
      this.warnNotRefreshed(errorCode(error));
    }
  }

  private warnNotRefreshed(code: string): void {
    this.logger?.warn({ code }, 'membership not refreshed from stripe');
  }
}
