'use client';

import type { BillingView } from '@offscreen/billing/schemas';
import { Alert, AlertTitle, Button } from '@offscreen/design-system';
import { useMembershipAction } from '../hooks/use-membership-action';
import { refusalText } from '../refusals';

interface MembershipActionsProps {
  ownerTag: string;
  view: BillingView;
}

/** What the membership allows now: Subscribe or Manage membership (BLW-2, BLW-4). */
export function MembershipActions({ ownerTag, view }: MembershipActionsProps) {
  const { status, error, open } = useMembershipAction(ownerTag);
  const isPending = status === 'pending';
  return (
    <div className="space-y-4">
      <span role="status" className="sr-only">
        {isPending && 'Opening the payment page…'}
      </span>
      {view.canSubscribe && (
        <Button
          size="touch"
          pending={isPending}
          onClick={() => {
            open('checkout');
          }}
        >
          Subscribe
        </Button>
      )}
      {view.canManage && !view.canSubscribe && (
        <Button
          variant="outline"
          size="touch"
          pending={isPending}
          onClick={() => {
            open('portal');
          }}
        >
          Manage membership
        </Button>
      )}
      {status === 'failed' && (
        <Alert role="alert" variant="destructive">
          <AlertTitle>{refusalText(error)}</AlertTitle>
        </Alert>
      )}
    </div>
  );
}
