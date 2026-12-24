'use client';

import type { BillingView } from '@offscreen/billing/schemas';
import { Alert, AlertTitle } from '@offscreen/design-system';
import { useRefreshOnReturn } from '../hooks/use-refresh-on-return';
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
  const confirmation = useRefreshOnReturn(ownerTag, returned);
  const isConfirming = confirmation === 'confirming';
  const isUnconfirmed =
    confirmation === 'unanswered' ||
    (confirmation === 'answered' && view.checkoutInProgress);
  // A person who may just have paid is told no state; a member keeps the one last known.
  const isMember = view.canManage && !view.canSubscribe;
  const isStateShown = !isConfirming && (!isUnconfirmed || isMember);
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Test mode: no real money moves.
      </p>
      {/* Announced only after a return: on any other visit just the date's zone changes here. */}
      <div role={returned ? 'status' : undefined}>
        {isConfirming && <p>Confirming your membership…</p>}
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
