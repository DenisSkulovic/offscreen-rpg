import type { billingOperation } from '../db/tables/billing.table.js';
import type { SyncOutcome } from '../projection/projection.types.js';
import type { Failure } from '../stripe/stripe-error.rules.js';

export type Operation = typeof billingOperation.$inferSelect;
export type Kind = Operation['kind'];

/** What a move out of flight records with the new state. */
export type OperationOutcome = Partial<
  Pick<Operation, 'stripeObjectId' | 'url' | 'expiresAt' | 'errorCode'>
>;

export type CustomerResult =
  { readonly kind: 'customer'; readonly customerId: string } | Failure;

export type CheckoutResult =
  | { readonly kind: 'redirect'; readonly url: string }
  | { readonly kind: 'already_subscribed' }
  | Failure;

export type PortalResult =
  | { readonly kind: 'redirect'; readonly url: string }
  | { readonly kind: 'no_customer' }
  | Failure;

export interface CheckoutInput {
  readonly userId: string;
  readonly returnUrl: string;
}

/** What a Checkout Session read from Stripe did to its operation. */
export interface AppliedSession {
  readonly state: 'complete' | 'expired' | 'open';
  readonly outcome: SyncOutcome;
}

/** What a resumed Customer create came to, when it is not an answer to the account yet. */
export interface UnsettledCustomer {
  readonly kind: 'abandoned' | 'awaiting_search';
}

/** A session that Stripe ended, or no longer has. */
export interface ExpiredSession {
  readonly kind: 'expired';
}

export const ALREADY_SUBSCRIBED = { kind: 'already_subscribed' } as const;
