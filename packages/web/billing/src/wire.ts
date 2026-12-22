import type { BillingView } from '@offscreen/billing/schemas';
import { z } from 'zod';

export const redirectSchema = z.strictObject({
  url: z.url({ protocol: /^https$/ }),
});

export const BILLING_PATH = '/api/billing';

/** What the page's server read hands the screen. */
export type BillingLoad =
  | { readonly status: 'ready'; readonly view: BillingView }
  | { readonly status: 'unavailable' }
  | { readonly status: 'error' };
