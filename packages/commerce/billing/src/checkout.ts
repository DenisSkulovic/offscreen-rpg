import { and, eq, notInArray } from 'drizzle-orm';
import type Stripe from 'stripe';
import type { Executor } from '@offscreen/db';
import { ensureCustomer } from './customers.js';
import { ENDED_STATUSES, idOf, type BillingDeps } from './deps.js';
import { billingOperation, billingSubscription } from './db/tables.js';
import {
  findInFlight,
  inFlight,
  isAmbiguous,
  errorCode,
  isMissing,
  isReplayable,
  isSavedServerError,
  recordFailure,
  setState,
  type Failure,
  type Operation,
} from './operations.js';
import {
  syncCustomer,
  syncSubscription,
  type SyncOutcome,
} from './projection.js';

/*
 * Stripe-hosted Checkout in subscription mode (BIL-5 to BIL-9). One checkout operation in
 * flight per account; its request and key are committed before the first send.
 */

export type CheckoutResult =
  | { readonly status: 'redirect'; readonly url: string }
  | { readonly status: 'already_subscribed' }
  | Failure;

const ALREADY = { status: 'already_subscribed' } as const;
const SESSION_LIFETIME_S = 3600;
/** An open session this close to its expiry is checked with Stripe before reuse. */
const EXPIRY_MARGIN_MS = 60_000;

async function hasUnendedSubscription(
  db: Executor,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: billingSubscription.stripeSubscriptionId })
    .from(billingSubscription)
    .where(
      and(
        eq(billingSubscription.userId, userId),
        notInArray(billingSubscription.status, [...ENDED_STATUSES]),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function startCheckout(
  deps: BillingDeps,
  input: { readonly userId: string; readonly returnUrl: string },
): Promise<CheckoutResult> {
  const customer = await ensureCustomer(deps, input.userId);
  if (customer.status !== 'customer') {
    return customer;
  }
  // Each round settles one stale operation; three rounds cover the worst chain.
  for (let round = 0; round < 3; round += 1) {
    if (await hasUnendedSubscription(deps.db, input.userId)) {
      return ALREADY;
    }
    const [operation] = await findInFlight(deps.db, input.userId, 'checkout');
    if (!operation) {
      return createCheckout(deps, input, customer.customerId);
    }
    const result = await settleCheckout(deps, operation);
    if (result !== 'settled') {
      return result;
    }
  }
  return { status: 'retry_later' };
}

/**
 * An operation in flight is reused, replayed, or settled so a new one may start (BIL-7 to
 * BIL-9). Also the reconciliation of a pending or expired checkout (BIL-23, BIL-24).
 */
export async function settleCheckout(
  deps: BillingDeps,
  operation: Operation,
): Promise<CheckoutResult | 'settled'> {
  if (operation.state === 'open') {
    if ((operation.expiresAt?.getTime() ?? 0) - Date.now() > EXPIRY_MARGIN_MS) {
      return { status: 'redirect', url: operation.url ?? '' };
    }
    const resolved = await resolveSession(deps, operation);
    return resolved.status === 'expired' ? 'settled' : resolved;
  }
  if (isReplayable(operation)) {
    return sendCheckout(deps, operation);
  }
  await setState(deps.db, operation.id, 'abandoned');
  return 'settled';
}

/** Nothing in flight: ask Stripe first, so a subscription whose events lag still refuses (BIL-6). */
async function createCheckout(
  deps: BillingDeps,
  input: { readonly userId: string; readonly returnUrl: string },
  customerId: string,
): Promise<CheckoutResult> {
  try {
    await syncCustomer(deps, customerId);
  } catch (error) {
    return isAmbiguous(error)
      ? { status: 'retry_later' }
      : { status: 'failed', code: errorCode(error) };
  }
  const created = await inFlight(deps.db, {
    userId: input.userId,
    kind: 'checkout',
    request: (_id, createdAt) => ({
      checkout: checkoutRequest({
        createdAt,
        customerId,
        userId: input.userId,
        priceId: deps.config.offer.stripePriceId,
        returnUrl: input.returnUrl,
      }),
    }),
    settled: (tx) => hasUnendedSubscription(tx, input.userId),
  });
  return created ? sendCheckout(deps, created) : ALREADY;
}

function checkoutRequest(input: {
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

/** Send (or replay) the operation's exact request with its key. */
async function sendCheckout(
  deps: BillingDeps,
  operation: Operation,
): Promise<CheckoutResult> {
  if (!('checkout' in operation.request)) {
    throw new Error('not a checkout operation');
  }
  const request = operation.request.checkout;
  let session: Stripe.Checkout.Session;
  try {
    session = await deps.stripe.checkout.sessions.create(request, {
      idempotencyKey: operation.idempotencyKey,
    });
  } catch (error) {
    if (isSavedServerError(error)) {
      // Replaying the key would return the same error; the session, if any, was never handed out.
      await setState(deps.db, operation.id, 'abandoned');
      return { status: 'retry_later' };
    }
    return recordFailure(deps.db, operation, error);
  }
  if (
    session.livemode ||
    idOf(session.customer) !== request.customer ||
    !session.url
  ) {
    await setState(deps.db, operation.id, 'failed', {
      errorCode: 'unexpected_session',
    });
    return { status: 'failed', code: 'unexpected_session' };
  }
  await setState(deps.db, operation.id, 'open', {
    stripeObjectId: session.id,
    url: session.url,
    expiresAt: new Date(session.expires_at * 1000),
  });
  return { status: 'redirect', url: session.url };
}

/** Check an open session with Stripe (BIL-9): complete, expired or still open. */
export async function resolveSession(
  deps: BillingDeps,
  operation: Operation,
): Promise<CheckoutResult | { readonly status: 'expired' }> {
  let session: Stripe.Checkout.Session;
  try {
    session = await deps.stripe.checkout.sessions.retrieve(
      operation.stripeObjectId ?? '',
    );
  } catch (error) {
    if (isMissing(error)) {
      await setState(deps.db, operation.id, 'expired');
      return { status: 'expired' };
    }
    return isAmbiguous(error)
      ? { status: 'retry_later' }
      : { status: 'failed', code: errorCode(error) };
  }
  const applied = await applySession(deps, session);
  if (applied.state === 'complete') {
    return ALREADY;
  }
  if (applied.state === 'expired') {
    return { status: 'expired' };
  }
  return { status: 'redirect', url: session.url ?? '' };
}

/** What a Checkout Session read from Stripe means for its operation (BIL-9, BIL-20). */
export async function applySession(
  deps: BillingDeps,
  session: Stripe.Checkout.Session,
): Promise<{
  state: 'complete' | 'expired' | 'open';
  outcome: SyncOutcome | 'synced';
}> {
  if (session.livemode) {
    return { state: 'open', outcome: 'livemode_refused' };
  }
  const [operation] = await deps.db
    .select({ id: billingOperation.id })
    .from(billingOperation)
    .where(
      and(
        eq(billingOperation.kind, 'checkout'),
        eq(billingOperation.stripeObjectId, session.id),
      ),
    );
  if (session.status === 'complete') {
    if (operation) {
      await setState(deps.db, operation.id, 'succeeded');
    }
    const subscriptionId = idOf(session.subscription);
    const outcome = subscriptionId
      ? await syncSubscription(deps, subscriptionId)
      : 'synced';
    return { state: 'complete', outcome };
  }
  if (session.status === 'expired') {
    if (operation) {
      await setState(deps.db, operation.id, 'expired');
    }
    return { state: 'expired', outcome: 'synced' };
  }
  return { state: 'open', outcome: 'synced' };
}
