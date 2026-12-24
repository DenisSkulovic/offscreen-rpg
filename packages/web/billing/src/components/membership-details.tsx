'use client';

import type { BillingView } from '@offscreen/billing/schemas';
import { Alert, AlertTitle } from '@offscreen/design-system';
import {
  type ReturnStatus,
  useRefreshOnReturn,
} from '../hooks/use-refresh-on-return';
import { MembershipActions } from './membership-actions';
import { MembershipStatus } from './membership-status';

interface MembershipDetailsProps {
  ownerTag: string;
  view: BillingView;
  /** Opened from the payment pages: confirm with the payment service before showing a state. */
  returned: boolean;
}

/** The membership once it is read, and what may be said of it after a return (BLW-2, BLW-5). */
export function MembershipDetails({
  ownerTag,
  view,
  returned,
}: MembershipDetailsProps) {
  const standing = standingOf(view, useRefreshOnReturn(ownerTag, returned));
  const isStateShown = standing === 'known' || standing === 'last-known';
  const isUnconfirmed = standing === 'last-known' || standing === 'withheld';
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Test mode: no real money moves.
      </p>
      {/* Announced only after a return: on any other visit just the date's zone changes here. */}
      <div role={returned ? 'status' : undefined}>
        {standing === 'confirming' && <p>Confirming your membership…</p>}
        {isStateShown && <MembershipStatus view={view} />}
      </div>
      {isUnconfirmed && (
        <Alert role="alert">
          <AlertTitle>
            We could not confirm your membership yet. Reload the page in a
            moment.
          </AlertTitle>
        </Alert>
      )}
      {isStateShown && <MembershipActions ownerTag={ownerTag} view={view} />}
    </>
  );
}

/** What may be said of the membership: a person who may just have paid is told no state (BLW-5). */
function standingOf(
  view: BillingView,
  confirmation: ReturnStatus,
): 'confirming' | 'known' | 'last-known' | 'withheld' {
  if (confirmation === 'confirming') {
    return 'confirming';
  }
  const isUnconfirmed =
    confirmation === 'unanswered' ||
    (confirmation === 'answered' && view.checkoutInProgress);
  if (!isUnconfirmed) {
    return 'known';
  }
  const isMember = view.canManage && !view.canSubscribe;
  return isMember ? 'last-known' : 'withheld';
}
