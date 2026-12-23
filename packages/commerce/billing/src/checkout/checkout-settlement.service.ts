import type Stripe from 'stripe';
import type { OperationService } from '../operating/operation.service.js';
import type { Operation } from '../operating/operation.types.js';
import { isSavedServerError } from '../stripe/stripe-error.rules.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import type { CheckoutSessionService } from './checkout-session.service.js';
import { canHandOut, checkoutStep } from './checkout.rules.js';
import type { CheckoutResult } from './checkout.types.js';

export class CheckoutSettlementService {
  constructor(
    private readonly stripe: BillingStripeClient,
    private readonly operations: OperationService,
    private readonly sessions: CheckoutSessionService,
  ) {}

  /**
   * An operation in flight is reused, replayed, or settled so a new one may start (BIL-7 to
   * BIL-9). Also the reconciliation of a pending or expired checkout (BIL-23, BIL-24).
   */
  async settleCheckout(
    operation: Operation,
  ): Promise<CheckoutResult | 'settled'> {
    switch (checkoutStep(operation, Date.now())) {
      case 'reuse':
        return { status: 'redirect', url: operation.url ?? '' };
      case 'ask_stripe': {
        const resolved = await this.sessions.resolveSession(operation);
        return resolved.status === 'expired' ? 'settled' : resolved;
      }
      case 'replay':
        return this.sendCheckout(operation);
      case 'abandon':
        await this.operations.setState(operation.id, 'abandoned');
        return 'settled';
    }
  }

  async settleCheckoutInFlight(userId: string): Promise<void> {
    const operation = await this.operations.findCheckoutInFlight(userId);
    if (operation) {
      await this.settleCheckout(operation);
    }
  }

  /** Send (or replay) the operation's exact request with its key. */
  async sendCheckout(operation: Operation): Promise<CheckoutResult> {
    if (!('checkout' in operation.request)) {
      throw new Error('not a checkout operation');
    }
    const request = operation.request.checkout;
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe.createCheckoutSession(
        request,
        operation.idempotencyKey,
      );
    } catch (error) {
      return this.recordSendFailure(operation, error);
    }
    return this.recordSession(operation, session, request.customer);
  }

  private async recordSendFailure(
    operation: Operation,
    error: unknown,
  ): Promise<CheckoutResult> {
    if (isSavedServerError(error)) {
      // Replaying the key would return the same error; the session, if any, was never handed out.
      await this.operations.setState(operation.id, 'abandoned');
      return { status: 'retry_later' };
    }
    return this.operations.recordFailure(operation, error);
  }

  private async recordSession(
    operation: Operation,
    session: Stripe.Checkout.Session,
    customer: Stripe.Checkout.SessionCreateParams['customer'],
  ): Promise<CheckoutResult> {
    if (!canHandOut(session, customer)) {
      await this.operations.setState(operation.id, 'failed', {
        errorCode: 'unexpected_session',
      });
      return { status: 'failed', code: 'unexpected_session' };
    }
    await this.operations.setState(operation.id, 'open', {
      stripeObjectId: session.id,
      url: session.url,
      expiresAt: new Date(session.expires_at * 1000),
    });
    return { status: 'redirect', url: session.url };
  }
}
