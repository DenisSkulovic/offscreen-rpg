'use client';

import type { ReactNode } from 'react';
import type { BillingView } from '@offscreen/billing/schemas';
import { Button } from '@offscreen/design-system';
import type { BillingLoad } from '../billing.types';
import { statusText } from '../membership-status';
import { useMembershipAction } from '../hooks/use-membership-action';
import { useRefreshOnReturn } from '../hooks/use-refresh-on-return';

/** The participant's membership page (BLW-2 to BLW-5). */
export function BillingScreen({
  ownerTag,
  initial,
  returned,
}: {
  ownerTag: string;
  initial: BillingLoad;
  /** Opened with `checkout=returned`: confirm with the payment service before showing a state. */
  returned: boolean;
}) {
  const ready = initial.status === 'ready' ? initial.view : null;
  const refresh = useRefreshOnReturn(ownerTag, ready, returned);
  const action = useMembershipAction(ownerTag);

  if (initial.status === 'unavailable') {
    return <Page>Membership is not available on this deployment.</Page>;
  }
  if (!refresh.view) {
    return (
      <Page>
        <p>We could not load your membership.</p>
        <Button
          onClick={() => {
            window.location.reload();
          }}
        >
          Try again
        </Button>
      </Page>
    );
  }
  const message = refresh.message ?? action.message;
  return (
    <Page>
      <p className="text-sm text-muted-foreground">
        Test mode: no real money moves.
      </p>
      {!refresh.hidesState && (
        <p aria-live="polite">
          {refresh.confirming
            ? 'Confirming your membership…'
            : statusText(refresh.view)}
        </p>
      )}
      {message && <p role="alert">{message}</p>}
      {!refresh.confirming && !refresh.hidesState && (
        <Actions view={refresh.view} busy={action.busy} go={action.go} />
      )}
    </Page>
  );
}

function Actions({
  view,
  busy,
  go,
}: {
  view: BillingView;
  busy: boolean;
  go: (action: 'checkout' | 'portal') => void;
}) {
  return (
    <div className="flex gap-2">
      {view.canSubscribe && (
        <Button
          disabled={busy}
          onClick={() => {
            go('checkout');
          }}
        >
          Subscribe
        </Button>
      )}
      {view.canManage && !view.canSubscribe && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            go('portal');
          }}
        >
          Manage membership
        </Button>
      )}
    </div>
  );
}

function Page({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Membership</h1>
      {children}
    </main>
  );
}
