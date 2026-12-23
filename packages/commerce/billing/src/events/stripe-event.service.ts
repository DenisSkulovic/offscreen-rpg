import type Stripe from 'stripe';
import type { CheckoutService } from '../checkout/checkout.service.js';
import type { ProjectionService } from '../projection/projection.service.js';
import { stripeFailure } from '../stripe/stripe-error.rules.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import type { EventRepository } from './event.repository.js';
import {
  afterEventError,
  eventObject,
  MAX_ATTEMPTS,
  readObjectId,
} from './event.rules.js';
import type {
  EventOutcome,
  ProcessResult,
  ReceiveResult,
} from './event.types.js';

type ClaimedEvent = NonNullable<Awaited<ReturnType<EventRepository['claim']>>>;

/*
 * Stripe webhooks (BIL-11 to BIL-15, BIL-20). Receipt verifies and stores; the caller
 * acknowledges, then processing re-reads the object from Stripe and projects it.
 */
export class StripeEventService {
  constructor(
    private readonly events: EventRepository,
    private readonly stripe: BillingStripeClient,
    private readonly projection: ProjectionService,
    private readonly checkout: CheckoutService,
  ) {}

  async receiveEvent(
    rawBody: Buffer | string,
    signature: string | undefined,
  ): Promise<ReceiveResult> {
    const event = this.verify(rawBody, signature);
    if (!event) {
      return { status: 'invalid_signature' };
    }
    if (event.livemode) {
      return { status: 'livemode_refused' };
    }
    const isNew = await this.store(event);
    return { status: 'accepted', eventId: event.id, duplicate: !isNew };
  }

  async processEvent(eventId: string): Promise<ProcessResult> {
    const claimed = await this.events.claim(eventId);
    if (!claimed) {
      return { status: 'skipped' };
    }
    if (claimed.attempts > MAX_ATTEMPTS) {
      // Its earlier claims ended without an outcome: the processes handling it died.
      await this.events.finish(eventId, 'failed');
      return { status: 'processed', outcome: 'failed' };
    }
    return this.applyClaimed(claimed);
  }

  listUnprocessed(limit: number) {
    return this.events.listUnprocessed(limit);
  }

  private verify(
    rawBody: Buffer | string,
    signature: string | undefined,
  ): Stripe.Event | null {
    try {
      return this.stripe.verifyEvent(rawBody, signature ?? '');
    } catch (error) {
      if (stripeFailure(error)?.type === 'StripeSignatureVerificationError') {
        return null;
      }
      throw error;
    }
  }

  private store(event: Stripe.Event): Promise<boolean> {
    return this.events.insert({
      stripeEventId: event.id,
      type: event.type,
      objectId: readObjectId(event.data.object),
      stripeCreatedAt: new Date(event.created * 1000),
    });
  }

  private async applyClaimed(claimed: ClaimedEvent): Promise<ProcessResult> {
    const eventId = claimed.stripeEventId;
    let outcome;
    try {
      outcome = await this.applyEvent(claimed);
    } catch (error) {
      const after = afterEventError(claimed.attempts, error);
      if (after.status !== 'gone') {
        await this.events.releaseWithError(eventId, {
          code: after.code,
          final: after.status === 'failed',
        });
        return { status: 'failed', code: after.code };
      }
      outcome = 'gone' as const;
    }
    await this.events.finish(eventId, outcome);
    return { status: 'processed', outcome };
  }

  /** Reads the event's object from Stripe again and applies it (BIL-15, BIL-20). */
  private async applyEvent(event: ClaimedEvent): Promise<EventOutcome> {
    const object = eventObject(event);
    switch (object?.kind) {
      case 'session': {
        const session = await this.stripe.retrieveCheckoutSession(object.id);
        return (await this.checkout.applySession(session)).outcome;
      }
      case 'subscription':
        return this.projection.syncSubscription(object.id);
      case 'invoice':
        return this.projection.syncInvoice(object.id);
      case undefined:
        return 'ignored';
    }
  }
}
