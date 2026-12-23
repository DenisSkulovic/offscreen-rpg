import type { Failure } from '../stripe/stripe-error.rules.js';

export type CheckoutResult =
  | { readonly status: 'redirect'; readonly url: string }
  | { readonly status: 'already_subscribed' }
  | Failure;

export const ALREADY_SUBSCRIBED = { status: 'already_subscribed' } as const;

export interface CheckoutInput {
  readonly userId: string;
  readonly returnUrl: string;
}
