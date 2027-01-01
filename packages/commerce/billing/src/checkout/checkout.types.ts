import type { billingOperation } from '../db/tables/index.js';
import type { SyncOutcome } from '../subscriptions/projection.types.js';
import type { Failure } from '../stripe/stripe-error.rules.js';

export type Operation = typeof billingOperation.$inferSelect;

/** What a move out of flight records with the new state. */
export type OperationOutcome = Partial<
  Pick<Operation, 'stripeObjectId' | 'url' | 'expiresAt' | 'errorCode'>
>;

/** The membership is ordered to end, and the order is unfinished (BIL-209, BIL-210). */
export interface Ending {
  readonly kind: 'ending';
}

export type CheckoutResult =
  | { readonly kind: 'redirect'; readonly url: string }
  | { readonly kind: 'already_subscribed' }
  | Ending
  | Failure;

export type PortalResult =
  | { readonly kind: 'redirect'; readonly url: string }
  | { readonly kind: 'no_customer' }
  | Ending
  | Failure;

export interface CheckoutInput {
  readonly userId: string;
  readonly returnUrl: string;
}

/** A checkout in flight whose session turned out to be paid. */
export interface CompletedCheckout {
  readonly operationId: string;
  readonly subscriptionId: string | null;
}

/** What a Checkout Session read from Stripe did to its operation. */
export interface AppliedSession {
  readonly state: 'complete' | 'expired' | 'open';
  readonly outcome: SyncOutcome;
}

/** A session that Stripe ended, or no longer has. */
export interface ExpiredSession {
  readonly kind: 'expired';
}

export const ALREADY_SUBSCRIBED = { kind: 'already_subscribed' } as const;
export const ENDING: Ending = { kind: 'ending' };
