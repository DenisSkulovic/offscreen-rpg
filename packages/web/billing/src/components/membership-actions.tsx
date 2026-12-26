'use client';

import type { BillingView } from '@offscreen/billing/schemas';
import { ActionButton } from '@offscreen/design-system';
import { useMembershipAction } from '../hooks/use-membership-action';
import { refusalText } from '../refusals';

interface MembershipActionsProps {
  ownerTag: string;
  view: BillingView;
}

/** One control: Subscribe, or Manage membership once there is one, so focus survives the change (BLW-12, BLW-13). */
export function MembershipActions({ ownerTag, view }: MembershipActionsProps) {
  const { status, failure, open } = useMembershipAction(ownerTag);
  if (!view.canSubscribe && !view.canManage) {
    return null;
  }
  return (
    <ActionButton
      status={status}
      pendingLabel="Opening the payment page…"
      failure={failure && refusalText(failure.page, failure.error)}
      variant={view.canSubscribe ? 'default' : 'outline'}
      onClick={() => {
        open(view.canSubscribe ? 'checkout' : 'portal');
      }}
    >
      {view.canSubscribe ? 'Subscribe' : 'Manage membership'}
    </ActionButton>
  );
}
