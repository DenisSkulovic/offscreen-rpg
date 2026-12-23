import type Stripe from 'stripe';
import type { OperationService } from '../operating/operation.service.js';
import type { Operation } from '../operating/operation.types.js';
import type { ProjectionSyncService } from '../projection/projection-sync.service.js';
import type { SyncOutcome } from '../projection/projection.types.js';
import { isMissing, toFailure } from '../stripe/stripe-error.rules.js';
import { idOf } from '../stripe/stripe-object.rules.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import { ALREADY_SUBSCRIBED, type CheckoutResult } from './checkout.types.js';

export interface AppliedSession {
  readonly state: 'complete' | 'expired' | 'open';
  readonly outcome: SyncOutcome;
}

export class CheckoutSessionService {
  constructor(
    private readonly stripe: BillingStripeClient,
    private readonly operations: OperationService,
    private readonly sync: ProjectionSyncService,
  ) {}

  /** Check an open session with Stripe (BIL-9): complete, expired or still open. */
  async resolveSession(
    operation: Operation,
  ): Promise<CheckoutResult | { readonly status: 'expired' }> {
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe.retrieveCheckoutSession(
        operation.stripeObjectId ?? '',
      );
    } catch (error) {
      if (isMissing(error)) {
        await this.operations.setState(operation.id, 'expired');
        return { status: 'expired' };
      }
      return toFailure(error);
    }
    const applied = await this.applySession(session);
    if (applied.state === 'complete') {
      return ALREADY_SUBSCRIBED;
    }
    if (applied.state === 'expired') {
      return { status: 'expired' };
    }
    return { status: 'redirect', url: session.url ?? '' };
  }

  /** What a Checkout Session read from Stripe means for its operation (BIL-9, BIL-20). */
  async applySession(
    session: Stripe.Checkout.Session,
  ): Promise<AppliedSession> {
    if (session.livemode) {
      return { state: 'open', outcome: 'livemode_refused' };
    }
    const operationId = await this.operations.findCheckoutBySession(session.id);
    if (session.status === 'complete') {
      await this.settleOperation(operationId, 'succeeded');
      const subscriptionId = idOf(session.subscription);
      const outcome = subscriptionId
        ? await this.sync.syncSubscription(subscriptionId)
        : 'synced';
      return { state: 'complete', outcome };
    }
    if (session.status === 'expired') {
      await this.settleOperation(operationId, 'expired');
      return { state: 'expired', outcome: 'synced' };
    }
    return { state: 'open', outcome: 'synced' };
  }

  private async settleOperation(
    operationId: string | null,
    state: 'succeeded' | 'expired',
  ): Promise<void> {
    if (operationId !== null) {
      await this.operations.setState(operationId, state);
    }
  }
}
