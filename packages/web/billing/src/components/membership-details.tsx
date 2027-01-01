'use client';

import type { BillingView } from '@offscreen/billing/schemas';
import { Alert, AlertTitle } from '@offscreen/design-system';
import { useState } from 'react';
import { useRefreshOnReturn } from '../hooks/use-refresh-on-return';
import { MembershipActions } from './membership-actions';
import { MembershipStatus } from './membership-status';

interface MembershipDetailsProps {
  ownerTag: string;
  view: BillingView;
  /** Opened from the payment pages: confirm with the payment service before showing a state. */
  returned: boolean;
}

/** The membership once it is read, and what may be said of it after a return (BLW-5, BLW-14, BLW-29, BLW-30, BLW-37). */
export function MembershipDetails({
  ownerTag,
  view,
  returned,
}: MembershipDetailsProps) {
  const confirmation = useRefreshOnReturn(ownerTag, returned);
  // A page opened while the order is unfinished has no button whose focus could be lost (BLW-38).
  const [arrivedEnding] = useState(view.membershipEnding);
  const isUnconfirmed =
    confirmation === 'error' ||
    (confirmation === 'success' && view.checkoutInProgress);
  // Who could subscribe may just have paid, and is told no state; a member keeps the one last known.
  const isStateShown = isUnconfirmed
    ? !view.canSubscribe
    : confirmation === 'none' || confirmation === 'success';
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Test mode: no real money moves.
      </p>
      {/* Announced only after a return: on any other visit just the date's zone changes here. */}
      <div role={returned ? 'status' : undefined}>
        {confirmation === 'pending' && <p>Confirming your membership…</p>}
        {isStateShown && (
          <MembershipStatus view={view} takesFocus={!arrivedEnding} />
        )}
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
