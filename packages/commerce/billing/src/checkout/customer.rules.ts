import type Stripe from 'stripe';
import { SAVED_SERVER_ERROR } from '../stripe/stripe-error.rules.js';
import type { Operation } from './checkout.types.js';

const MINUTE_MS = 60_000;
/** Stripe keeps idempotency keys for at least 24 hours; replay a Customer create within 23 (BIL-4). */
const CUSTOMER_REPLAY_MS = 23 * 60 * MINUTE_MS;
/** Stripe's search index may lag a create; trust "not found" only this long after the last attempt (BIL-48). */
const SEARCH_LAG_MS = 5 * MINUTE_MS;

/** A pending Customer create is replayed while its key is kept and holds no server error (BIL-4, BIL-46, BIL-151). */
export function decideCustomerStep(
  operation: Pick<Operation, 'errorCode' | 'createdAt'>,
  now: Date,
): 'replay' | 'search' {
  return now.getTime() - operation.createdAt.getTime() < CUSTOMER_REPLAY_MS &&
    operation.errorCode !== SAVED_SERVER_ERROR
    ? 'replay'
    : 'search';
}

/** What a search that found no Customer means, while Stripe's index may lag (BIL-48, BIL-49). */
export function customerNotFound(
  operation: Pick<Operation, 'updatedAt'>,
  now: Date,
): 'awaiting_search' | 'abandoned' {
  return now.getTime() - operation.updatedAt.getTime() < SEARCH_LAG_MS
    ? 'awaiting_search'
    : 'abandoned';
}

/** The search result that is the account's own Customer (BIL-47). */
export function ownCustomer(
  found: {
    readonly data: readonly Stripe.Customer[];
  },
  userId: string,
): Stripe.Customer | undefined {
  return found.data.find(
    (customer) => customer.metadata.storyhand_user_id === userId,
  );
}
