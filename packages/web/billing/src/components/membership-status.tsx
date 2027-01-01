import type { BillingView } from '@offscreen/billing/schemas';
import { LocalTime } from '@offscreen/design-system';
import { MEMBERSHIP_ENDING } from '../refusals';

const NEEDS_ATTENTION = ['past_due', 'unpaid', 'incomplete'];

interface MembershipStatusProps {
  view: BillingView;
  /** The sentence of BLW-37 may replace a button that had the focus (BLW-38). */
  takesFocus?: boolean;
}

/** Takes the focus that a removed button left behind, and no other. */
const takeLostFocus = (sentence: HTMLParagraphElement | null) => {
  if (sentence && document.activeElement === document.body) {
    // Read once: as the focused text, not also as news of the status around it.
    sentence.setAttribute('aria-live', 'off');
    sentence.focus();
  }
};

function EndingSentence({ takesFocus }: { takesFocus: boolean }) {
  return (
    <p key="ending" {...(takesFocus && { ref: takeLostFocus, tabIndex: -1 })}>
      {MEMBERSHIP_ENDING}
    </p>
  );
}

/** The one sentence that says where the membership stands (BLW-2, BLW-10, BLW-37). */
export function MembershipStatus({
  view,
  takesFocus = false,
}: MembershipStatusProps) {
  return view.membershipEnding ? (
    <EndingSentence takesFocus={takesFocus} />
  ) : (
    <StandingSentence view={view} />
  );
}

function StandingSentence({ view }: { view: BillingView }) {
  const { subscription } = view;
  if (view.membership === 'member' && subscription) {
    const end = subscription.currentPeriodEnd;
    const day = end ? <LocalTime iso={end} format="date" /> : 'an unknown date';
    return subscription.cancelAtPeriodEnd ? (
      <p>Your membership is active. It ends on {day}.</p>
    ) : (
      <p>Your membership is active. The next payment is on {day}.</p>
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
