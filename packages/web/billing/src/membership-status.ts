import type { BillingView } from '@offscreen/billing/schemas';

const NEEDS_ATTENTION = ['past_due', 'unpaid', 'incomplete'];

const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString(undefined, { dateStyle: 'long' })
    : 'an unknown date';

/** The one sentence that says where the membership stands (BLW-2). */
export function statusText(view: BillingView): string {
  const subscription = view.subscription;
  if (view.membership === 'member' && subscription) {
    return subscription.cancelAtPeriodEnd
      ? `Your membership is active. It ends on ${day(subscription.currentPeriodEnd)}.`
      : `Your membership is active. The current period ends on ${day(subscription.currentPeriodEnd)}.`;
  }
  if (subscription && NEEDS_ATTENTION.includes(subscription.status)) {
    return 'Your membership needs attention: a payment failed or needs your action.';
  }
  if (view.checkoutInProgress) {
    return 'You have a checkout in progress. Subscribe to continue it.';
  }
  if (subscription) {
    return view.canSubscribe
      ? 'Your membership has ended.'
      : 'Your membership is not active.';
  }
  return 'You are not a member.';
}
