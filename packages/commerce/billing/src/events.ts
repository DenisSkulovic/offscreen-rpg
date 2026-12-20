import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type Stripe from 'stripe';
import { applySession } from './checkout.js';
import type { BillingDeps } from './deps.js';
import { billingEvent } from './db/tables.js';
import { errorCode, isMissing, stripeFailure } from './operations.js';
import {
  syncInvoice,
  syncSubscription,
  type SyncOutcome,
} from './projection.js';

/*
 * Stripe webhooks (BIL-11 to BIL-15). `receiveEvent` verifies and stores; the caller
 * acknowledges, then `processEvent` re-reads the object from Stripe and projects it.
 */

export type ReceiveResult =
  | {
      readonly status: 'accepted';
      readonly eventId: string;
      readonly duplicate: boolean;
    }
  | { readonly status: 'invalid_signature' }
  | { readonly status: 'livemode_refused' };

type EventOutcome = SyncOutcome | 'ignored' | 'gone' | 'failed';

export type ProcessResult =
  | { readonly status: 'processed'; readonly outcome: EventOutcome }
  | { readonly status: 'skipped' }
  | { readonly status: 'failed'; readonly code: string };

/** An event is attempted at most this many times before it is left for an operator. */
const MAX_ATTEMPTS = 10;

export async function receiveEvent(
  deps: BillingDeps,
  rawBody: Buffer | string,
  signature: string | undefined,
): Promise<ReceiveResult> {
  let event: Stripe.Event;
  try {
    event = deps.stripe.webhooks.constructEvent(
      rawBody,
      signature ?? '',
      deps.config.webhookSecret,
    );
  } catch (error) {
    if (stripeFailure(error)?.type === 'StripeSignatureVerificationError') {
      return { status: 'invalid_signature' };
    }
    throw error;
  }
  if (event.livemode) {
    return { status: 'livemode_refused' };
  }
  const object: unknown = event.data.object;
  const objectId =
    typeof object === 'object' &&
    object !== null &&
    'id' in object &&
    typeof object.id === 'string'
      ? object.id
      : null;
  const inserted = await deps.db
    .insert(billingEvent)
    .values({
      stripeEventId: event.id,
      type: event.type,
      objectId,
      stripeCreatedAt: new Date(event.created * 1000),
    })
    .onConflictDoNothing()
    .returning({ id: billingEvent.stripeEventId });
  return {
    status: 'accepted',
    eventId: event.id,
    duplicate: inserted.length === 0,
  };
}

export async function processEvent(
  deps: BillingDeps,
  eventId: string,
): Promise<ProcessResult> {
  // A claim, so the webhook request and the sweep never process one event at once.
  const [claimed] = await deps.db
    .update(billingEvent)
    .set({
      claimedAt: sql`now()`,
      lastAttemptAt: sql`now()`,
      attempts: sql`${billingEvent.attempts} + 1`,
    })
    .where(
      and(
        eq(billingEvent.stripeEventId, eventId),
        isNull(billingEvent.processedAt),
        or(
          isNull(billingEvent.claimedAt),
          lt(billingEvent.claimedAt, sql`now() - interval '1 minute'`),
        ),
      ),
    )
    .returning();
  if (!claimed) {
    return { status: 'skipped' };
  }
  if (claimed.attempts > MAX_ATTEMPTS) {
    // Its earlier claims ended without an outcome: the processes handling it died.
    await finish(deps, eventId, 'failed');
    return { status: 'processed', outcome: 'failed' };
  }
  let outcome: EventOutcome;
  try {
    outcome = await handle(deps, claimed.type, claimed.objectId);
  } catch (error) {
    if (!isMissing(error)) {
      const code = errorCode(error);
      const exhausted = claimed.attempts >= MAX_ATTEMPTS;
      await deps.db
        .update(billingEvent)
        .set({
          lastError: code,
          claimedAt: null,
          ...(exhausted && { processedAt: sql`now()`, outcome: 'failed' }),
        })
        .where(eq(billingEvent.stripeEventId, eventId));
      return { status: 'failed', code };
    }
    outcome = 'gone';
  }
  await finish(deps, eventId, outcome);
  return { status: 'processed', outcome };
}

async function finish(
  deps: BillingDeps,
  eventId: string,
  outcome: EventOutcome,
) {
  await deps.db
    .update(billingEvent)
    .set({ processedAt: sql`now()`, outcome, claimedAt: null })
    .where(eq(billingEvent.stripeEventId, eventId));
}

async function handle(
  deps: BillingDeps,
  type: string,
  objectId: string | null,
): Promise<EventOutcome> {
  if (objectId === null) {
    return 'ignored';
  }
  if (
    type === 'checkout.session.completed' ||
    type === 'checkout.session.expired'
  ) {
    const session = await deps.stripe.checkout.sessions.retrieve(objectId);
    return (await applySession(deps, session)).outcome;
  }
  if (type.startsWith('customer.subscription.')) {
    return syncSubscription(deps, objectId);
  }
  if (type.startsWith('invoice.')) {
    return syncInvoice(deps, objectId);
  }
  return 'ignored';
}
