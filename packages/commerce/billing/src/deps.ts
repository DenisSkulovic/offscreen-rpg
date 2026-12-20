import type Stripe from 'stripe';
import type { Db } from '@offscreen/db';
import type { BillingConfig } from './config.js';

/** What every Billing operation runs with: the database, the SDK client and the settings. */
export interface BillingDeps {
  readonly db: Db;
  readonly stripe: Stripe;
  readonly config: BillingConfig;
}

/** Subscription statuses that have ended (BIL-6); any other status blocks a new checkout. */
export const ENDED_STATUSES: readonly string[] = [
  'canceled',
  'incomplete_expired',
];

/** Paid-up statuses: a membership (BIL-22). */
export const MEMBER_STATUSES: readonly string[] = ['active', 'trialing'];

/** The id of an expandable Stripe field, whether it came as an id or an object. */
export function idOf(
  value: string | { id: string } | null | undefined,
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return typeof value === 'string' ? value : value.id;
}
