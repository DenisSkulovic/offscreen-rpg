import type Stripe from 'stripe';
import { idOf } from '../stripe/stripe-object.rules.js';
import { ALREADY_SUBSCRIBED } from './checkout.types.js';
import type {
  AppliedSession,
  CheckoutInput,
  CheckoutResult,
  Operation,
  OperationOutcome,
} from './checkout.types.js';

export interface CheckoutRequestInput extends CheckoutInput {
  readonly createdAt: Date;
  /** The account's linked Customer; without one Stripe creates it at payment (BIL-152). */
  readonly customerId: string | undefined;
  readonly priceId: string;
}

/** What a new session does to its operation, and the answer to the account. */
export interface CreatedSession {
  readonly state: 'open' | 'failed';
  readonly fields: OperationOutcome;
  readonly result: CheckoutResult;
}

/** What a session read from Stripe settles its operation as, if at all. */
export interface SessionReading {
  readonly state: AppliedSession['state'];
  readonly settled: 'succeeded' | 'expired' | undefined;
  readonly subscriptionId: string | null;
}

/**
 * How long after a call began it may still hand out a page; the membership page gives up then
 * (BIL-214). An order to end the membership is not finished sooner (BIL-213).
 */
export const PAGE_WAIT_MS = 15_000;
const MINUTE_MS = 60_000;
/** A Checkout replay must keep `expires_at` ≥ 30 minutes ahead of an expiry set at +60 (BIL-63). */
const CHECKOUT_REPLAY_MS = 25 * MINUTE_MS;
/** An open session this close to its expiry is checked with Stripe before reuse (BIL-9). */
const EXPIRY_MARGIN_MS = MINUTE_MS;
/** How long after its operation a session expires (BIL-54). */
const SESSION_LIFETIME_S = 3600;

/** Whether a call that has taken `tookMs` is too old to hand out a page (BIL-214). */
export function isPageOverdue(tookMs: number): boolean {
  return tookMs > PAGE_WAIT_MS;
}

/** What becomes of a checkout operation in flight (BIL-9, BIL-58, BIL-59, BIL-64). */
export function decideCheckoutStep(
  operation: Pick<Operation, 'state' | 'expiresAt' | 'createdAt'>,
  now: Date,
): 'reuse' | 'ask_stripe' | 'replay' | 'abandon' {
  if (operation.state === 'open') {
    const left = (operation.expiresAt?.getTime() ?? 0) - now.getTime();
    return left > EXPIRY_MARGIN_MS ? 'reuse' : 'ask_stripe';
  }
  return now.getTime() - operation.createdAt.getTime() < CHECKOUT_REPLAY_MS
    ? 'replay'
    : 'abandon';
}

/** Where Stripe's pages send the account back to, so that the page asks for its state (BIL-53, BIL-72). */
export function toReturnedUrl(returnUrl: string): string {
  return `${returnUrl}?checkout=returned`;
}

/** The exact request an operation commits and sends (BIL-51 to BIL-54, BIL-148, BIL-152, BIL-155). */
export function checkoutRequest(
  input: CheckoutRequestInput,
): Stripe.Checkout.SessionCreateParams {
  const owner = { storyhand_user_id: input.userId };
  return {
    mode: 'subscription',
    ...(input.customerId !== undefined && { customer: input.customerId }),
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

/** Only a test-mode session of the request's Customer, or of none, with a URL, is handed out (BIL-137). */
export function createdSession(
  session: Pick<
    Stripe.Checkout.Session,
    'id' | 'livemode' | 'customer' | 'url' | 'expires_at'
  >,
  customer: Stripe.Checkout.SessionCreateParams['customer'],
): CreatedSession {
  const { url } = session;
  if (
    session.livemode ||
    idOf(session.customer) !== (customer ?? null) ||
    url === null ||
    url === ''
  ) {
    return {
      state: 'failed',
      fields: { errorCode: 'unexpected_session' },
      result: { kind: 'failed', code: 'unexpected_session' },
    };
  }
  return {
    state: 'open',
    fields: {
      stripeObjectId: session.id,
      url,
      expiresAt: new Date(session.expires_at * 1000),
    },
    result: { kind: 'redirect', url },
  };
}

/** What a session settles its operation as, and which subscription to read (BIL-68, BIL-70, BIL-146). */
export function readSession(
  session: Pick<Stripe.Checkout.Session, 'status' | 'subscription'>,
): SessionReading {
  if (session.status === 'complete') {
    return {
      state: 'complete',
      settled: 'succeeded',
      subscriptionId: idOf(session.subscription),
    };
  }
  return session.status === 'expired'
    ? { state: 'expired', settled: 'expired', subscriptionId: null }
    : { state: 'open', settled: undefined, subscriptionId: null };
}

/** The answer for a session checked with Stripe (BIL-69 to BIL-71). */
export function resolvedSession(
  state: AppliedSession['state'],
  url: string | null,
): CheckoutResult | { readonly kind: 'expired' } {
  if (state === 'complete') {
    return ALREADY_SUBSCRIBED;
  }
  return state === 'expired'
    ? { kind: 'expired' }
    : { kind: 'redirect', url: url ?? '' };
}

/** The code of a checkout that could not be settled, or `undefined` when it was (BIL-111). */
export function checkoutFailure(
  result: CheckoutResult | 'settled',
): string | undefined {
  if (result === 'settled') {
    return undefined;
  }
  if (result.kind === 'failed') {
    return result.code;
  }
  return result.kind === 'retry_later' ? result.kind : undefined;
}
