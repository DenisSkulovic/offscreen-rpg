import { eq } from 'drizzle-orm';
import type Stripe from 'stripe';
import type { Executor } from '@offscreen/db';
import type { BillingDeps } from './deps.js';
import { billingCustomer } from './db/tables.js';
import {
  inFlight,
  isReplayable,
  recordFailure,
  SAVED_SERVER_ERROR,
  setState,
  type Failure,
  type Operation,
} from './operations.js';

/** Stripe's search index may lag a create; trust "not found" only this long after the last attempt. */
const SEARCH_LAG_MS = 5 * 60 * 1000;

/*
 * The account's one Stripe Customer (BIL-3, BIL-4). Created with only our user id in its
 * metadata: Checkout collects the email, and Stripe keeps it.
 */

export type CustomerResult =
  { readonly status: 'customer'; readonly customerId: string } | Failure;

export async function customerOf(
  db: Executor,
  userId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ id: billingCustomer.stripeCustomerId })
    .from(billingCustomer)
    .where(eq(billingCustomer.userId, userId));
  return row?.id ?? null;
}

export async function ensureCustomer(
  deps: BillingDeps,
  userId: string,
): Promise<CustomerResult> {
  const mapped = await customerOf(deps.db, userId);
  if (mapped) {
    return { status: 'customer', customerId: mapped };
  }
  const operation = await inFlight(deps.db, {
    userId,
    kind: 'customer',
    request: () => ({ customer: { metadata: { storyhand_user_id: userId } } }),
    settled: async (tx) => (await customerOf(tx, userId)) !== null,
  });
  if (!operation) {
    return ensureCustomer(deps, userId);
  }
  const resumed = await resumeCustomer(deps, operation);
  // Only a caller that needs a Customer starts a new operation after an abandoned one.
  return resumed.status === 'abandoned'
    ? ensureCustomer(deps, userId)
    : resumed;
}

/**
 * Replay a pending Customer create with its key, while the key is kept and Stripe has not saved
 * a server error under it; otherwise search. Never creates a new Customer itself (BIL-4).
 */
export async function resumeCustomer(
  deps: BillingDeps,
  operation: Operation,
): Promise<CustomerResult | { readonly status: 'abandoned' }> {
  try {
    if (
      isReplayable(operation) &&
      operation.errorCode !== SAVED_SERVER_ERROR &&
      'customer' in operation.request
    ) {
      const customer = await deps.stripe.customers.create(
        operation.request.customer,
        { idempotencyKey: operation.idempotencyKey },
      );
      return await recordCustomer(deps, operation, customer);
    }
    const found = await deps.stripe.customers.search({
      query: `metadata['storyhand_user_id']:'${operation.userId.replaceAll(/['\\]/g, '\\$&')}'`,
    });
    const customer = found.data.find(
      (c) => c.metadata.storyhand_user_id === operation.userId,
    );
    if (customer) {
      return await recordCustomer(deps, operation, customer);
    }
  } catch (error) {
    return recordFailure(deps.db, operation, error);
  }
  if (Date.now() - operation.updatedAt.getTime() < SEARCH_LAG_MS) {
    return { status: 'retry_later' };
  }
  await setState(deps.db, operation.id, 'abandoned');
  return { status: 'abandoned' };
}

async function recordCustomer(
  deps: BillingDeps,
  operation: Operation,
  customer: Stripe.Customer,
): Promise<CustomerResult> {
  if (customer.livemode) {
    await setState(deps.db, operation.id, 'failed', {
      errorCode: 'livemode_refused',
    });
    return { status: 'failed', code: 'livemode_refused' };
  }
  await deps.db.transaction(async (tx) => {
    await tx
      .insert(billingCustomer)
      .values({ userId: operation.userId, stripeCustomerId: customer.id })
      .onConflictDoNothing();
    await setState(tx, operation.id, 'succeeded', {
      stripeObjectId: customer.id,
    });
  });
  // The mapping that holds, whichever resume wrote it first, is the account's Customer.
  return {
    status: 'customer',
    customerId: (await customerOf(deps.db, operation.userId)) ?? customer.id,
  };
}
