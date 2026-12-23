import type { CheckoutSessionService } from '../checkout/checkout-session.service.js';
import type { ProjectionSyncService } from '../projection/projection-sync.service.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import { eventObject } from './event.rules.js';
import type { EventOutcome } from './event.types.js';

export class EventApplicationService {
  constructor(
    private readonly stripe: BillingStripeClient,
    private readonly sessions: CheckoutSessionService,
    private readonly sync: ProjectionSyncService,
  ) {}

  /** Reads the event's object from Stripe again and applies it (BIL-15, BIL-20). */
  async applyEvent(event: {
    readonly type: string;
    readonly objectId: string | null;
  }): Promise<EventOutcome> {
    const object = eventObject(event);
    switch (object?.kind) {
      case 'session': {
        const session = await this.stripe.retrieveCheckoutSession(object.id);
        return (await this.sessions.applySession(session)).outcome;
      }
      case 'subscription':
        return this.sync.syncSubscription(object.id);
      case 'invoice':
        return this.sync.syncInvoice(object.id);
      case undefined:
        return 'ignored';
    }
  }
}
