import type Stripe from 'stripe';
import type { Db } from '@offscreen/db';
import type { CheckoutService } from '../checkout/checkout.service.js';
import type { ProjectionService } from '../subscriptions/projection.service.js';
import { stripeFailure } from '../stripe/stripe-error.rules.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import type {
  EventReference,
  EventRepository,
  StoredEvent,
} from './event.repository.js';
import {
  afterEventError,
  eventObject,
  findObjectId,
  isApplied,
  MAX_ATTEMPTS,
} from './event.rules.js';
import type {
  EventOutcome,
  ProcessResult,
  ReceiveResult,
  UndeliveredPage,
} from './event.types.js';

/**
 * Stripe's webhook events. Receipt verifies and stores (BIL-11, BIL-13); the caller
 * acknowledges, then processing reads the object from Stripe again (BIL-81).
 */
export class StripeEventService {
  constructor(
    private readonly db: Db,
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
    if (event === undefined) {
      return { kind: 'refused', code: 'invalid_signature' };
    }
    if (event.livemode) {
      return { kind: 'refused', code: 'livemode_refused' };
    }
    const isNew = await this.store(event);
    return { kind: 'accepted', eventId: event.id, duplicate: !isNew };
  }

  async processEvent(eventId: string): Promise<ProcessResult> {
    const claimed = await this.events.claim(this.db, eventId);
    if (claimed === undefined) {
      return { kind: 'skipped' };
    }
    if (claimed.attempts > MAX_ATTEMPTS) {
      // Its earlier claims ended without an outcome: the processes handling it died (BIL-89).
      await this.events.finish(this.db, eventId, 'failed');
      return { kind: 'processed', outcome: 'failed' };
    }
    return await this.applyClaimed(claimed);
  }

  /** Stores a page of what Stripe could not deliver, as a delivery is stored (BIL-160, BIL-161). */
  async storeUndelivered(after: string | undefined): Promise<UndeliveredPage> {
    const page = await this.stripe.listUndeliveredEvents(after);
    let stored = 0;
    for (const event of page.data) {
      if (isApplied(event) && (await this.store(event))) {
        stored += 1;
      }
    }
    return {
      listed: page.data.length,
      stored,
      next: page.has_more ? page.data.at(-1)?.id : undefined,
    };
  }

  async listUnprocessed(limit: number): Promise<readonly EventReference[]> {
    return await this.events.listUnprocessed(this.db, limit);
  }

  /** `undefined` when the signature is missing, invalid or expired (BIL-78). */
  private verify(
    rawBody: Buffer | string,
    signature: string | undefined,
  ): Stripe.Event | undefined {
    try {
      return this.stripe.verifyEvent(rawBody, signature ?? '');
    } catch (error) {
      if (stripeFailure(error)?.type === 'StripeSignatureVerificationError') {
        return undefined;
      }
      throw error;
    }
  }

  private async store(event: Stripe.Event): Promise<boolean> {
    return await this.events.insert(this.db, {
      stripeEventId: event.id,
      type: event.type,
      objectId: findObjectId(event.data.object) ?? null,
      stripeCreatedAt: new Date(event.created * 1000),
    });
  }

  private async applyClaimed(claimed: StoredEvent): Promise<ProcessResult> {
    const eventId = claimed.stripeEventId;
    let outcome: EventOutcome;
    try {
      outcome = await this.applyEvent(claimed);
    } catch (error) {
      const after = afterEventError(claimed.attempts, error);
      if (after.kind !== 'gone') {
        const isFinal = after.kind === 'failed';
        await this.events.releaseWithError(this.db, eventId, {
          code: after.code,
          isFinal,
        });
        // The row keeps the error's code; the caller learns that the event is given up (BIL-153).
        return isFinal
          ? { kind: 'processed', outcome: 'failed' }
          : { kind: 'failed', code: after.code };
      }
      outcome = 'gone';
    }
    await this.events.finish(this.db, eventId, outcome);
    return { kind: 'processed', outcome };
  }

  /** Applies what Stripe holds now, not what the event said (BIL-15, BIL-81). */
  private async applyEvent(event: StoredEvent): Promise<EventOutcome> {
    const object = eventObject(event);
    switch (object?.kind) {
      case 'session': {
        const session = await this.stripe.readCheckoutSession(object.id);
        return (await this.checkout.applySession(session)).outcome;
      }
      case 'subscription':
        return await this.projection.syncSubscription(object.id);
      case 'invoice':
        return await this.projection.syncInvoice(object.id);
      case undefined:
        return 'ignored';
    }
  }
}
