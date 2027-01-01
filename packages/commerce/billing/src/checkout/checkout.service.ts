import { randomUUID } from 'node:crypto';
import type Stripe from 'stripe';
import type { Db } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import type { ProjectionService } from '../subscriptions/projection.service.js';
import {
  isMissing,
  stripeFailure,
  toFailure,
} from '../stripe/stripe-error.rules.js';
import { idOf } from '../stripe/stripe-object.rules.js';
import type { Failure } from '../stripe/stripe-error.rules.js';
import { PERSON_LIMIT_MS } from '../stripe/stripe.client.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import type { CheckoutRepository } from './checkout.repository.js';
import {
  checkoutFailure,
  checkoutRequest,
  createdSession,
  decideCheckoutStep,
  isPageOverdue,
  readSession,
  resolvedSession,
  toReturnedUrl,
} from './checkout.rules.js';
import type { SessionReading } from './checkout.rules.js';
import type { SyncOutcome } from '../subscriptions/projection.types.js';
import { ALREADY_SUBSCRIBED, ENDING } from './checkout.types.js';
import type {
  AppliedSession,
  CheckoutInput,
  CheckoutResult,
  CompletedCheckout,
  Ending,
  ExpiredSession,
  Operation,
  PortalResult,
} from './checkout.types.js';
import { operationFailure, pendingOperation } from './operation.rules.js';

/** Each round looks at the account once (BIL-136). */
const MAX_ROUNDS = 3;

/** Sends an account to Stripe's Checkout and Customer Portal; no Stripe call runs inside a transaction (BIL-33). */
export class CheckoutService {
  constructor(
    private readonly db: Db,
    private readonly records: CheckoutRepository,
    private readonly stripe: BillingStripeClient,
    private readonly projection: ProjectionService,
    private readonly clock: () => Date,
    private readonly logger: Pick<Logger, 'warn'> | undefined,
  ) {}

  async startCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const result = await this.refuseWhileEnding(
      input.userId,
      async () =>
        await this.stripe.withinTimeLimit(
          PERSON_LIMIT_MS,
          async () => await this.reachCheckout(input),
        ),
    );
    // Here, not where Stripe answers: a refresh logs its own failures (BIL-111, BIL-174).
    if (result.kind === 'failed') {
      this.logger?.warn({ code: result.code }, 'checkout failed');
    }
    return result;
  }

  /** A Stripe-hosted Customer Portal session for the account's own Customer (BIL-10). */
  async openPortal(input: CheckoutInput): Promise<PortalResult> {
    return await this.refuseWhileEnding(
      input.userId,
      async () =>
        await this.stripe.withinTimeLimit(
          PERSON_LIMIT_MS,
          async () => await this.reachPortal(input),
        ),
    );
  }

  async findCustomerId(userId: string): Promise<string | undefined> {
    return await this.records.findCustomerId(this.db, userId);
  }

  /** As stored, without the account's lock: for the view, not for handing out a page (BIL-231). */
  async hasUnfinishedEnding(userId: string): Promise<boolean> {
    return await this.records.hasUnfinishedEnding(this.db, userId);
  }

  async findCheckoutInFlight(userId: string): Promise<Operation | undefined> {
    return await this.records.findInFlight(this.db, userId);
  }

  /**
   * Ends the checkout in flight for an order to end the membership: a pending one is abandoned
   * (BIL-215), an open session expired (BIL-216). A paid one stays in flight and is answered, until
   * its subscription has ended (BIL-217, BIL-222).
   */
  async closeCheckout(userId: string): Promise<CompletedCheckout | undefined> {
    const operation = await this.findCheckoutInFlight(userId);
    if (operation === undefined) {
      return undefined;
    }
    if (operation.state === 'pending') {
      // One that a refresh has just opened stays in flight, and the next sweep expires it.
      await this.records.setState(this.db, operation.id, {
        from: 'pending',
        state: 'abandoned',
      });
      return undefined;
    }
    const session = await this.expireSession(operation.stripeObjectId ?? '');
    if (session?.status === 'complete') {
      return {
        operationId: operation.id,
        subscriptionId: idOf(session.subscription),
      };
    }
    await this.settleSession(operation.id, 'expired');
    return undefined;
  }

  /** The subscription of a paid checkout has ended, so the checkout is over (BIL-222). */
  async settleCompleted(operationId: string): Promise<void> {
    await this.settleSession(operationId, 'succeeded');
  }

  /**
   * Reuses, replays or settles a checkout in flight, so a new one may start (BIL-58, BIL-59, BIL-64, BIL-9).
   * `settled` means that the account is to be looked at again.
   */
  async settleCheckout(
    operation: Operation,
  ): Promise<CheckoutResult | 'settled'> {
    switch (decideCheckoutStep(operation, this.clock())) {
      case 'reuse':
        return { kind: 'redirect', url: operation.url ?? '' };
      case 'ask_stripe': {
        const resolved = await this.resolveSession(operation);
        return resolved.kind === 'expired' ? 'settled' : resolved;
      }
      case 'replay':
        return await this.sendCheckout(operation);
      case 'abandon':
        await this.records.setState(this.db, operation.id, {
          from: 'pending',
          state: 'abandoned',
        });
        return 'settled';
    }
  }

  /** Whether this call reads the session: of those that meet, one does (BIL-191, BIL-194). */
  async claimSessionRead(operation: Operation): Promise<boolean> {
    return await this.records.claimSessionRead(this.db, operation.id);
  }

  /**
   * Reads the session of an open checkout however far from its expiry, and applies it (BIL-190).
   * Answers with the code of a failure.
   */
  async confirmSession(operation: Operation): Promise<string | undefined> {
    const resolved = await this.resolveSession(operation);
    return resolved.kind === 'expired' ? undefined : checkoutFailure(resolved);
  }

  /** What a Checkout Session read from Stripe does to its operation in flight (BIL-20, BIL-68, BIL-91, BIL-92, BIL-146). */
  async applySession(
    session: Stripe.Checkout.Session,
  ): Promise<AppliedSession> {
    if (session.livemode) {
      return { state: 'open', outcome: 'livemode_refused' };
    }
    const operationId = await this.records.findCheckoutBySession(
      this.db,
      session.id,
    );
    const { state, settled, subscriptionId } = readSession(session);
    const outcome =
      subscriptionId === null
        ? 'synced'
        : await this.syncPaid(subscriptionId, operationId);
    // Only now, and only once projected: out of flight, the subscription must refuse a new one (BIL-173).
    if (outcome === 'synced') {
      await this.settleSession(operationId, settled);
    }
    return { state, outcome };
  }

  /** Asks Stripe whether an open session is complete, expired or still open (BIL-68 to BIL-71, BIL-138, BIL-146). */
  private async resolveSession(
    operation: Operation,
  ): Promise<CheckoutResult | ExpiredSession> {
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe.readCheckoutSession(
        operation.stripeObjectId ?? '',
      );
    } catch (error) {
      if (isMissing(error)) {
        await this.records.setState(this.db, operation.id, {
          from: 'open',
          state: 'expired',
        });
        return { kind: 'expired' };
      }
      return toFailure(error);
    }
    const { state } = await this.applySession(session);
    return resolvedSession(state, session.url);
  }

  /**
   * The session as it is once no one can pay it any more: expired or complete, or `undefined` when
   * Stripe no longer has it. Read first, and again when Stripe refuses to expire it (BIL-217).
   */
  private async expireSession(
    sessionId: string,
  ): Promise<Stripe.Checkout.Session | undefined> {
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe.readCheckoutSession(sessionId);
    } catch (error) {
      if (isMissing(error)) {
        return undefined;
      }
      throw error;
    }
    if (session.status !== 'open') {
      return session;
    }
    try {
      return await this.stripe.expireCheckoutSession(sessionId);
    } catch (error) {
      const now = await this.stripe.readCheckoutSession(sessionId);
      if (now.status === 'open') {
        throw error;
      }
      return now;
    }
  }

  /**
   * Asks for an order before it starts, and again before a page is handed out (BIL-209 to BIL-211).
   * An order may have been stored and finished in between, so a late page is not handed out (BIL-214).
   */
  private async refuseWhileEnding<Result extends CheckoutResult | PortalResult>(
    userId: string,
    reach: () => Promise<Result>,
  ): Promise<Result | Ending | Failure> {
    // The process's own time, which no correction of the wall clock moves.
    const startedAt = performance.now();
    if (await this.isEnding(userId)) {
      return ENDING;
    }
    const result = await reach();
    if (result.kind !== 'redirect') {
      return result;
    }
    if (await this.isEnding(userId)) {
      return ENDING;
    }
    // Measured after that look: an order finished before it is older than the wait (BIL-213).
    return isPageOverdue(performance.now() - startedAt)
      ? { kind: 'retry_later' }
      : result;
  }

  private async isEnding(userId: string): Promise<boolean> {
    return await this.db.transaction(async (tx) => {
      // The lock waits for an order that is being stored (BIL-207).
      await this.records.lockAccount(tx, userId);
      return await this.records.hasUnfinishedEnding(tx, userId);
    });
  }

  private async reachPortal(input: CheckoutInput): Promise<PortalResult> {
    const customer = await this.findCustomerId(input.userId);
    if (customer === undefined) {
      return { kind: 'no_customer' };
    }
    try {
      const session = await this.stripe.createPortalSession({
        customer,
        returnUrl: toReturnedUrl(input.returnUrl),
      });
      return { kind: 'redirect', url: session.url };
    } catch (error) {
      return toFailure(error);
    }
  }

  private async reachCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      if (await this.projection.hasUnendedSubscription(this.db, input.userId)) {
        return ALREADY_SUBSCRIBED;
      }
      const operation = await this.findCheckoutInFlight(input.userId);
      const result =
        operation === undefined
          ? await this.createCheckout(input)
          : await this.settleForStart(operation);
      if (result !== 'settled') {
        return result;
      }
    }
    return { kind: 'retry_later' };
  }

  /** One that Stripe no longer has can never be stored, so its checkout succeeds all the same (BIL-173). */
  private async syncPaid(
    subscriptionId: string,
    operationId: string | undefined,
  ): Promise<SyncOutcome> {
    try {
      return await this.projection.syncSubscription(subscriptionId);
    } catch (error) {
      if (isMissing(error)) {
        await this.settleSession(operationId, 'succeeded');
      }
      throw error;
    }
  }

  private async settleSession(
    operationId: string | undefined,
    state: SessionReading['settled'],
  ): Promise<void> {
    if (state !== undefined && operationId !== undefined) {
      await this.records.setState(this.db, operationId, {
        from: 'open',
        state,
      });
    }
  }

  /** As `settleCheckout`, with a failure of Stripe as the answer to the account (BIL-60, BIL-67). */
  private async settleForStart(
    operation: Operation,
  ): Promise<CheckoutResult | 'settled'> {
    try {
      return await this.settleCheckout(operation);
    } catch (error) {
      if (stripeFailure(error) === undefined) {
        throw error;
      }
      return toFailure(error);
    }
  }

  /** Nothing in flight: ask Stripe first, so a subscription whose events lag still refuses (BIL-57). */
  private async createCheckout(
    input: CheckoutInput,
  ): Promise<CheckoutResult | 'settled'> {
    const customerId = await this.findCustomerId(input.userId);
    if (customerId !== undefined) {
      try {
        await this.projection.syncCustomer(customerId);
      } catch (error) {
        return toFailure(error);
      }
    }
    const found = await this.findOrCreateCheckout(input, customerId);
    return 'id' in found ? await this.sendCheckout(found) : found;
  }

  /**
   * Under the account lock: the one in flight, else a new one unless none is needed (BIL-7,
   * BIL-55). An order to end the membership refuses both (BIL-207, BIL-209).
   */
  private async findOrCreateCheckout(
    { userId, returnUrl }: CheckoutInput,
    customerId: string | undefined,
  ): Promise<Operation | Ending | typeof ALREADY_SUBSCRIBED> {
    return await this.db.transaction(async (tx) => {
      await this.records.lockAccount(tx, userId);
      if (await this.records.hasUnfinishedEnding(tx, userId)) {
        return ENDING;
      }
      const existing = await this.records.findInFlight(tx, userId);
      if (existing !== undefined) {
        return existing;
      }
      if (await this.projection.hasUnendedSubscription(tx, userId)) {
        return ALREADY_SUBSCRIBED;
      }
      // Whole seconds, because Stripe's expiry has no smaller part (BIL-54).
      const createdAt = new Date(
        Math.floor(this.clock().getTime() / 1000) * 1000,
      );
      return await this.records.insert(
        tx,
        pendingOperation({
          id: randomUUID(),
          userId,
          createdAt,
          request: {
            checkout: checkoutRequest({
              userId,
              returnUrl,
              customerId,
              priceId: this.projection.offerPriceId,
              createdAt,
            }),
          },
        }),
      );
    });
  }

  /**
   * Sends the committed request with its key, the first time or again (BIL-55, BIL-59).
   * The answer to an operation that another call has moved on is not used (BIL-172).
   */
  private async sendCheckout(
    operation: Operation,
  ): Promise<CheckoutResult | 'settled'> {
    const request = operation.request.checkout;
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe.createCheckoutSession(
        request,
        operation.idempotencyKey,
      );
    } catch (error) {
      return await this.recordFailure(operation, error);
    }
    const made = createdSession(session, request.customer);
    const moved = await this.records.setState(this.db, operation.id, {
      ...made.fields,
      from: 'pending',
      state: made.state,
    });
    return moved ? made.result : 'settled';
  }

  private async recordFailure(
    operation: Operation,
    error: unknown,
  ): Promise<Failure> {
    const failure = operationFailure(error);
    await this.records.recordFailure(this.db, operation.id, failure);
    return failure.result;
  }
}
