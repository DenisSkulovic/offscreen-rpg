import type { BillingView } from '@offscreen/billing/schemas';

/** What the page's server read hands the screen. */
export type BillingLoad =
  | { readonly status: 'ready'; readonly view: BillingView }
  | { readonly status: 'unavailable' }
  | { readonly status: 'error' };
