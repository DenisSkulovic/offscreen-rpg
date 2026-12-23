import Stripe from 'stripe';
import type { BillingConfig } from '../configuration/billing-config.rules.js';

/** Stated explicitly so an SDK upgrade never silently changes the API version (BIL-2). */
const STRIPE_API_VERSION = '2026-12-16.endive';

/** The official SDK client; its retries reuse each request's idempotency key. */
export function createStripeClient(config: BillingConfig): Stripe {
  return new Stripe(config.secretKey, {
    apiVersion: STRIPE_API_VERSION,
    maxNetworkRetries: 2,
    timeout: 20_000,
    appInfo: { name: 'storyhand-billing' },
  });
}
