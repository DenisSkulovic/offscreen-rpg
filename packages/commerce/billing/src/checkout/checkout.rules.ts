import type Stripe from 'stripe';
import type { Operation } from '../operating/operation.types.js';
import { idOf } from '../stripe/stripe-object.rules.js';

const MINUTE_MS = 60_000;
/** A Checkout replay must keep `expires_at` ≥ 30 minutes ahead of an expiry set at +60. */
const CHECKOUT_REPLAY_MS = 25 * MINUTE_MS;
/** An open session this close to its expiry is checked with Stripe before reuse. */
const EXPIRY_MARGIN_MS = MINUTE_MS;
const SESSION_LIFETIME_S = 3600;

/** What becomes of a checkout operation in flight (BIL-7 to BIL-9). */
export function checkoutStep(
  operation: Pick<Operation, 'state' | 'expiresAt' | 'createdAt'>,
  now: number,
): 'reuse' | 'ask_stripe' | 'replay' | 'abandon' {
  if (operation.state === 'open') {
    const left = (operation.expiresAt?.getTime() ?? 0) - now;
    return left > EXPIRY_MARGIN_MS ? 'reuse' : 'ask_stripe';
  }
  return now - operation.createdAt.getTime() < CHECKOUT_REPLAY_MS
    ? 'replay'
    : 'abandon';
}

export function checkoutRequest(input: {
  createdAt: Date;
  customerId: string;
  userId: string;
  priceId: string;
  returnUrl: string;
}): Stripe.Checkout.SessionCreateParams {
  const owner = { storyhand_user_id: input.userId };
  return {
    mode: 'subscription',
    customer: input.customerId,
    line_items: [{ price: input.priceId, quantity: 1 }],
    client_reference_id: input.userId,
    success_url: `${input.returnUrl}?checkout=returned`,
    cancel_url: `${input.returnUrl}?checkout=cancelled`,
    metadata: owner,
    subscription_data: { metadata: owner },
    expires_at:
      Math.floor(input.createdAt.getTime() / 1000) + SESSION_LIFETIME_S,
  };
}

/** A session that may be handed out: test-mode, of the requested Customer, with a URL. */
export function canHandOut(
  session: Pick<Stripe.Checkout.Session, 'livemode' | 'customer' | 'url'>,
  customer: Stripe.Checkout.SessionCreateParams['customer'],
): session is typeof session & { readonly url: string } {
  return (
    !session.livemode &&
    idOf(session.customer) === customer &&
    Boolean(session.url)
  );
}
