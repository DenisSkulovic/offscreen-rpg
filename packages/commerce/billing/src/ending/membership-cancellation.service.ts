import type { Db } from '@offscreen/db';
import type { CheckoutService } from '../checkout/checkout.service.js';
import { errorCode, isMissing } from '../stripe/stripe-error.rules.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import { hasEnded } from '../subscriptions/projection.rules.js';
import type { ProjectionService } from '../subscriptions/projection.service.js';
import type {
  DueOrder,
  EndingRepository,
  UnfinishedCount,
} from './ending.repository.js';

interface EndedCharges {
  /** The code of the first step that failed. */
  readonly failed: string | undefined;
  /** The code of the first ended subscription that could not be stored. */
  readonly notStored: string | undefined;
}

/** How long the calls of one order to Stripe have, all together (BIL-226). */
const ORDER_LIMIT_MS = 20_000;
/** Of it, how long one step has, so that a slow one leaves the others their time (BIL-232). */
const STEP_LIMIT_MS = 5000;

/**
 * Carries an order out until nothing of the account is charged by itself any more (BIL-212).
 * Each step reads before it changes something, so all of them may be repeated.
 */
export class MembershipCancellationService {
  constructor(
    private readonly db: Db,
    private readonly orders: EndingRepository,
    private readonly checkout: CheckoutService,
    private readonly projection: ProjectionService,
    private readonly stripe: BillingStripeClient,
  ) {}

  async listDue(limit: number): Promise<readonly DueOrder[]> {
    return await this.orders.listDue(this.db, limit);
  }

  async countUnfinished(): Promise<UnfinishedCount> {
    return await this.orders.countUnfinished(this.db);
  }

  /**
   * Answers with the code of the first thing that failed. A step that failed leaves the order
   * unfinished; a copy of a subscription that could not be stored does not (BIL-223).
   */
  async carryOut({ id, userId }: DueOrder): Promise<string | undefined> {
    // Another run may have finished it since it was listed, and the account paid anew (BIL-238).
    if (!(await this.orders.markAttempted(this.db, id))) {
      return undefined;
    }
    const { failed, notStored } = await this.stripe.withinTimeLimit(
      ORDER_LIMIT_MS,
      async () => await this.endCharges(userId),
    );
    if (failed === undefined) {
      await this.orders.finish(this.db, id);
    }
    return failed ?? notStored;
  }

  /** A step that fails does not stop the others (BIL-221). */
  private async endCharges(userId: string): Promise<EndedCharges> {
    const failures: string[] = [];
    const notStored: string[] = [];
    const ended = new Set<string>();
    // 1. The checkout in flight. A paid one is ended from its session: at a first payment our
    //    records know no Customer yet, and storing this subscription links it (BIL-217).
    await this.attempt(failures, async () => {
      const paid = await this.checkout.closeCheckout(userId);
      if (paid === undefined) {
        return;
      }
      if (paid.subscriptionId !== null) {
        ended.add(paid.subscriptionId);
        // Stripe has just returned its session, so its word that it is missing holds (BIL-235).
        await this.endSubscription(paid.subscriptionId, true, notStored);
      }
      await this.checkout.settleCompleted(paid.operationId);
    });
    // 2. Every other subscription that our records or Stripe know of (BIL-218).
    const others = new Set<string>();
    await this.attempt(failures, async () => {
      for (const id of await this.listRecorded(userId)) {
        others.add(id);
      }
    });
    // Without this answer, a missing subscription may only mean a key of another account (BIL-235).
    let isListed = false;
    await this.attempt(failures, async () => {
      for (const id of await this.listAtStripe(userId)) {
        others.add(id);
      }
      isListed = true;
    });
    for (const subscriptionId of others) {
      if (!ended.has(subscriptionId)) {
        await this.attempt(failures, async () => {
          await this.endSubscription(subscriptionId, isListed, notStored);
        });
      }
    }
    return { failed: failures[0], notStored: notStored[0] };
  }

  private async attempt(
    failures: string[],
    step: () => Promise<void>,
  ): Promise<void> {
    try {
      await this.stripe.withinTimeLimit(STEP_LIMIT_MS, step);
    } catch (error) {
      failures.push(errorCode(error));
    }
  }

  private async listRecorded(userId: string): Promise<readonly string[]> {
    const subscriptions = await this.projection.listSubscriptions(userId);
    return subscriptions
      .filter((subscription) => !hasEnded(subscription))
      .map(({ stripeSubscriptionId }) => stripeSubscriptionId);
  }

  /** A Customer that Stripe says it deleted is one without subscriptions (BIL-220). */
  private async listAtStripe(userId: string): Promise<readonly string[]> {
    const customerId = await this.checkout.findCustomerId(userId);
    if (customerId === undefined) {
      return [];
    }
    try {
      const subscriptions = await this.stripe.listSubscriptions(customerId);
      return subscriptions
        .filter((subscription) => !hasEnded(subscription))
        .map(({ id }) => id);
    } catch (error) {
      if (isMissing(error) && (await this.isDeleted(customerId))) {
        return [];
      }
      throw error;
    }
  }

  /** A key of another account has no such Customer at all, and this read fails as the list did. */
  private async isDeleted(customerId: string): Promise<boolean> {
    const customer = await this.stripe.readCustomer(customerId);
    return customer.deleted === true;
  }

  /** One that Stripe no longer has counts as ended, where its word on that holds (BIL-220, BIL-235). */
  private async endSubscription(
    subscriptionId: string,
    isMissingTrusted: boolean,
    notStored: string[],
  ): Promise<void> {
    try {
      const subscription = await this.stripe.readSubscription(subscriptionId);
      if (!hasEnded(subscription)) {
        await this.stripe.cancelSubscription(subscriptionId);
      }
    } catch (error) {
      if (isMissing(error) && isMissingTrusted) {
        await this.projection.recordEnded(subscriptionId);
        return;
      }
      throw error;
    }
    // Stripe has said that it ended: our record shows that before anything else (BIL-233).
    await this.projection.recordEnded(subscriptionId);
    // Its message and the next refresh store what this cannot.
    try {
      await this.projection.syncSubscription(subscriptionId);
    } catch (error) {
      notStored.push(errorCode(error));
    }
  }
}
