import type Stripe from 'stripe';
import type { Db } from '@offscreen/db';
import { stripeFailure } from '../stripe/stripe-error.rules.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import { readObjectId } from './event.rules.js';
import type { EventRepository } from './event.repository.js';
import type { ReceiveResult } from './event.types.js';

/*
 * Stripe webhooks (BIL-11 to BIL-15). Receipt verifies and stores; the caller acknowledges,
 * then processing re-reads the object from Stripe and projects it.
 */

export class EventReceiptService {
  constructor(
    private readonly db: Db,
    private readonly events: EventRepository,
    private readonly stripe: BillingStripeClient,
    private readonly webhookSecret: string,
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

  private verify(
    rawBody: Buffer | string,
    signature: string | undefined,
  ): Stripe.Event | null {
    try {
      return this.stripe.verifyEvent(
        rawBody,
        signature ?? '',
        this.webhookSecret,
      );
    } catch (error) {
      if (stripeFailure(error)?.type === 'StripeSignatureVerificationError') {
        return null;
      }
      throw error;
    }
  }

  private store(event: Stripe.Event): Promise<boolean> {
    return this.events.insert(this.db, {
      stripeEventId: event.id,
      type: event.type,
      objectId: readObjectId(event.data.object),
      stripeCreatedAt: new Date(event.created * 1000),
    });
  }
}
