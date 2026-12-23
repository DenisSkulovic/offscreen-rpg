import type { billingOperation } from '../db/tables/billing.table.js';
import type { Failure } from '../stripe/stripe-error.rules.js';
import type { SyncOutcome } from '../projection/projection.types.js';

export type Operation = typeof billingOperation.$inferSelect;
export type Kind = Operation['kind'];

/** What a move out of flight records with the new state. */
export type OperationOutcome = Partial<
  Pick<Operation, 'stripeObjectId' | 'url' | 'expiresAt' | 'errorCode'>
>;

export type CustomerResult =
  { readonly status: 'customer'; readonly customerId: string } | Failure;

export type CheckoutResult =
  | { readonly status: 'redirect'; readonly url: string }
  | { readonly status: 'already_subscribed' }
  | Failure;

export type PortalResult =
  | { readonly status: 'redirect'; readonly url: string }
  | { readonly status: 'no_customer' }
  | Failure;

export const ALREADY_SUBSCRIBED = { status: 'already_subscribed' } as const;

export interface CheckoutInput {
  readonly userId: string;
  readonly returnUrl: string;
}

/** What a Checkout Session read from Stripe did to its operation. */
export interface AppliedSession {
  readonly state: 'complete' | 'expired' | 'open';
  readonly outcome: SyncOutcome;
}
