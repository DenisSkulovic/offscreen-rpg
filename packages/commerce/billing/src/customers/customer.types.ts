import type { Failure } from '../stripe/stripe-error.rules.js';

export type CustomerResult =
  { readonly status: 'customer'; readonly customerId: string } | Failure;
