import type { BillingView } from '@offscreen/billing/schemas';

/** A participant who is not a member, with `patch` applied. */
export const view = (patch: Partial<BillingView> = {}): BillingView => ({
  mode: 'test',
  membership: 'not_member',
  subscription: null,
  latestInvoice: null,
  checkoutInProgress: false,
  canSubscribe: true,
  canManage: false,
  membershipEnding: false,
  unconfirmed: false,
  ...patch,
});

export const activeSubscription = {
  status: 'active',
  offer: 'membership-monthly',
  currentPeriodEnd: '2030-03-17T12:00:00.000Z',
  cancelAtPeriodEnd: false,
  endedAt: null,
} as const;

export const active = view({
  membership: 'member',
  subscription: activeSubscription,
  canSubscribe: false,
  canManage: true,
});
