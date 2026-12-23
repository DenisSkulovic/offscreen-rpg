export type SyncOutcome =
  'synced' | 'unmapped_customer' | 'owner_mismatch' | 'livemode_refused';

/** Subscription statuses that have ended (BIL-6); any other status blocks a new checkout. */
export const ENDED_STATUSES: readonly string[] = [
  'canceled',
  'incomplete_expired',
];

/** Paid-up statuses: a membership (BIL-22). */
export const MEMBER_STATUSES: readonly string[] = ['active', 'trialing'];
