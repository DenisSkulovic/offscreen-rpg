import type Stripe from 'stripe';
import type {
  AppliedSession,
  CheckoutResult,
  Operation,
  OperationOutcome,
} from './checkout.types.js';
import { ALREADY_SUBSCRIBED } from './checkout.types.js';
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

/** Where the payment pages send a participant back to, so that the page asks for the membership's state. */
export const toReturnedUrl = (returnUrl: string) =>
  `${returnUrl}?checkout=returned`;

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
    success_url: toReturnedUrl(input.returnUrl),
    cancel_url: `${input.returnUrl}?checkout=cancelled`,
    metadata: owner,
    subscription_data: { metadata: owner },
    expires_at:
      Math.floor(input.createdAt.getTime() / 1000) + SESSION_LIFETIME_S,
  };
}

/** Only a test-mode session of the requested Customer, with a URL, is handed out (BIL-5). */
export function createdSession(
  session: Pick<
    Stripe.Checkout.Session,
    'id' | 'livemode' | 'customer' | 'url' | 'expires_at'
  >,
  customer: Stripe.Checkout.SessionCreateParams['customer'],
): {
  readonly state: 'open' | 'failed';
  readonly fields: OperationOutcome;
  readonly result: CheckoutResult;
} {
  const { url } = session;
  if (session.livemode || idOf(session.customer) !== customer || !url) {
    return {
      state: 'failed',
      fields: { errorCode: 'unexpected_session' },
      result: { status: 'failed', code: 'unexpected_session' },
    };
  }
  return {
    state: 'open',
    fields: {
      stripeObjectId: session.id,
      url,
      expiresAt: new Date(session.expires_at * 1000),
    },
    result: { status: 'redirect', url },
  };
}

/** What a session settles its operation as, and which subscription to read (BIL-9, BIL-20). */
export function readSession(
  session: Pick<Stripe.Checkout.Session, 'status' | 'subscription'>,
): {
  readonly state: AppliedSession['state'];
  readonly settled: 'succeeded' | 'expired' | null;
  readonly subscriptionId: string | null;
} {
  if (session.status === 'complete') {
    return {
      state: 'complete',
      settled: 'succeeded',
      subscriptionId: idOf(session.subscription),
    };
  }
  return session.status === 'expired'
    ? { state: 'expired', settled: 'expired', subscriptionId: null }
    : { state: 'open', settled: null, subscriptionId: null };
}

/** The answer for a session checked with Stripe (BIL-9). */
export function resolvedSession(
  state: AppliedSession['state'],
  url: string | null,
): CheckoutResult | { readonly status: 'expired' } {
  if (state === 'complete') {
    return ALREADY_SUBSCRIBED;
  }
  return state === 'expired'
    ? { status: 'expired' }
    : { status: 'redirect', url: url ?? '' };
}
