import type { BillingView } from '@offscreen/billing/schemas';
import { LocalTime } from '@offscreen/design-system';

const NEEDS_ATTENTION = ['past_due', 'unpaid', 'incomplete'];

/** The one sentence that says where the membership stands (BLW-2, BLW-10). */
export function MembershipStatus({ view }: { view: BillingView }) {
  const { subscription } = view;
  if (view.membership === 'member' && subscription) {
    const end = subscription.currentPeriodEnd;
    const day = end ? <LocalTime iso={end} format="date" /> : 'an unknown date';
    return subscription.cancelAtPeriodEnd ? (
      <p>Your membership is active. It ends on {day}.</p>
    ) : (
      <p>Your membership is active. The current period ends on {day}.</p>
    );
  }
  if (subscription && NEEDS_ATTENTION.includes(subscription.status)) {
    return (
      <p>
        Your membership needs attention: a payment failed or needs your action.
      </p>
    );
  }
  if (view.checkoutInProgress) {
    return <p>You have a checkout in progress. Subscribe to continue it.</p>;
  }
  if (subscription) {
    return view.canSubscribe ? (
      <p>Your membership has ended.</p>
    ) : (
      <p>Your membership is not active.</p>
    );
  }
  return <p>You are not a member.</p>;
}
