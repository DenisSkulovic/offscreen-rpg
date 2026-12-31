import type { Logger } from '@offscreen/observability';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import { readEventMessage } from './event-message.rules.js';
import type { ProcessResult } from './event.types.js';
import type { StripeEventService } from './stripe-event.service.js';

/** How long Stripe has for one message: inside the claim of one minute (BIL-203). */
const STRIPE_LIMIT_MS = 45_000;

/**
 * A stored event that a message asks for. The row holds the work, so a message is only a wake-up:
 * what an attempt leaves undone, the repair does.
 */
export class EventMessageService {
  constructor(
    private readonly events: Pick<StripeEventService, 'processEvent'>,
    private readonly stripe: Pick<BillingStripeClient, 'withinTimeLimit'>,
    private readonly logger: Pick<Logger, 'warn'> | undefined,
  ) {}

  /** The id of the event a message asks for, if it is such a message (BIL-202). */
  findEventId(body: Buffer): string | undefined {
    const message = readEventMessage(body);
    return message.kind === 'event' ? message.eventId : undefined;
  }

  /** Returns once the event was processed, skipped or left to the repair (BIL-202). */
  async settleEvent(eventId: string): Promise<void> {
    const result = await this.stripe.withinTimeLimit(
      STRIPE_LIMIT_MS,
      async () => await this.events.processEvent(eventId),
    );
    this.warnOfFailure(eventId, result);
  }

  private warnOfFailure(eventId: string, result: ProcessResult): void {
    if (result.kind === 'failed') {
      this.warn(eventId, result.code);
    } else if (result.kind === 'processed' && result.outcome === 'failed') {
      this.warn(eventId, 'event_given_up');
    }
  }

  private warn(eventId: string, code: string): void {
    this.logger?.warn({ eventId, code }, 'stripe event failed');
  }
}
