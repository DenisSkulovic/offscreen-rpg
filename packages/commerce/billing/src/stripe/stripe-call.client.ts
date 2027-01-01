import { metrics } from '@opentelemetry/api';
import { callOutcome } from './stripe-error.rules.js';

export type StripeOperation =
  | 'create_checkout_session'
  | 'read_checkout_session'
  | 'expire_checkout_session'
  | 'create_portal_session'
  | 'list_events'
  | 'read_subscription'
  | 'list_subscriptions'
  | 'cancel_subscription'
  | 'read_price'
  | 'read_invoice'
  | 'read_customer';

/** In seconds: from a quick read to a create that the SDK sent three times. */
const DURATION_BOUNDARIES = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 30, 60];

/** The calls to Stripe: each is measured, by what was called and how it ended. */
export class StripeCalls {
  private readonly durations = metrics
    .getMeter('offscreen.billing')
    .createHistogram('offscreen.billing.stripe.operation.duration', {
      unit: 's',
      advice: { explicitBucketBoundaries: DURATION_BOUNDARIES },
    });

  async run<Answer>(
    operation: StripeOperation,
    request: () => Promise<Answer>,
  ): Promise<Answer> {
    const startedAt = performance.now();
    let outcome = 'completed';
    try {
      return await request();
    } catch (error) {
      outcome = callOutcome(error);
      throw error;
    } finally {
      this.durations.record((performance.now() - startedAt) / 1000, {
        'offscreen.billing.stripe.operation': operation,
        'offscreen.billing.stripe.outcome': outcome,
      });
    }
  }
}
