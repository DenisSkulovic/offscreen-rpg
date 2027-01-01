'use client';

import type { BillingView } from '@offscreen/billing/schemas';
import { ActionButton, Alert, AlertTitle } from '@offscreen/design-system';
import { useId } from 'react';
import {
  type MembershipAction,
  useMembershipAction,
} from '../hooks/use-membership-action';
import { isBeingEnded, refusalText } from '../refusals';

interface MembershipActionsProps {
  ownerTag: string;
  view: BillingView;
}

/** Which of the two the one control is. */
function mainButton({ canSubscribe }: BillingView) {
  return canSubscribe
    ? ({ page: 'checkout', label: 'Subscribe', variant: 'default' } as const)
    : ({
        page: 'portal',
        label: 'Manage membership',
        variant: 'outline',
      } as const);
}

const takeFocus = (notice: HTMLDivElement | null) => {
  notice?.focus();
};

/** After a membership ended (BLW-35). */
const offersInvoices = ({
  subscription,
  canSubscribe,
  canManage,
}: BillingView) => subscription !== null && canSubscribe && canManage;

/**
 * Subscribe, or Manage membership once there is one, as one control, so focus survives the change (BLW-12, BLW-13).
 * After a membership ended, a quieter second button leads to the invoices (BLW-35).
 * While the earlier membership is being ended, words stand in place of both (BLW-37).
 */
export function MembershipActions({ ownerTag, view }: MembershipActionsProps) {
  // One command for both buttons, so that the page sends one request (BLW-19).
  const action = useMembershipAction(ownerTag);
  const { failure } = action;
  if (failure && isBeingEnded(failure.error)) {
    // It takes the focus, because the pressed button is gone.
    return (
      <Alert ref={takeFocus} role="alert" tabIndex={-1}>
        <AlertTitle>{refusalText(failure.page, failure.error)}</AlertTitle>
      </Alert>
    );
  }
  return <PaymentButtons view={view} action={action} />;
}

interface PaymentButtonsProps {
  view: BillingView;
  action: MembershipAction;
}

function PaymentButtons({ view, action }: PaymentButtonsProps) {
  const { status, page, failure, open } = action;
  const termsId = useId();
  if (!view.canSubscribe && !view.canManage) {
    return null;
  }
  const main = mainButton(view);
  const hasInvoices = offersInvoices(view);
  const isForInvoices = hasInvoices && page === 'portal';
  const outcome = {
    status,
    pendingLabel: 'Opening the payment page…',
    failure: failure && refusalText(failure.page, failure.error),
  };
  return (
    <>
      {view.canSubscribe && (
        <p id={termsId}>
          The membership renews monthly by itself. You can cancel it at any time
          on this page.
        </p>
      )}
      <ActionButton
        {...outcome}
        status={isForInvoices ? 'idle' : status}
        variant={main.variant}
        aria-describedby={view.canSubscribe ? termsId : undefined}
        onClick={() => {
          open(main.page);
        }}
      >
        {main.label}
      </ActionButton>
      {hasInvoices && (
        <ActionButton
          {...outcome}
          status={isForInvoices ? status : 'idle'}
          variant="ghost"
          onClick={() => {
            open('portal');
          }}
        >
          See your invoices
        </ActionButton>
      )}
    </>
  );
}
