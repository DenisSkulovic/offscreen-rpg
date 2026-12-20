import type { BillingView } from '@offscreen/billing/schemas';
import { z } from 'zod';

/** A refusal's problem document: only its status and code are read. */
export const problemSchema = z.looseObject({
  status: z.int().min(400).max(599),
  code: z.string().min(1).max(64),
});

export const redirectSchema = z.strictObject({
  url: z.url({ protocol: /^https$/ }),
});

export const BILLING_PATH = '/api/billing';

/** What the page's server read hands the screen. */
export type BillingLoad =
  | { readonly status: 'ready'; readonly view: BillingView }
  | { readonly status: 'unavailable' }
  | { readonly status: 'error' };
