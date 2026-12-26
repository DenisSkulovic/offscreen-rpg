'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Loading,
  Page,
  PageHeader,
  FirstRead,
  ReadFailure,
  Skeleton,
} from '@offscreen/design-system';
import { MembershipDetails } from '../components/membership-details';
import { billingOptions } from '../queries';
import { isUnavailable } from '../refusals';

interface BillingScreenProps {
  ownerTag: string;
  /** Opened from the payment pages (`readBillingAddress`). */
  returned: boolean;
}

/** The participant's membership page (BLW-3, BLW-15, BLW-16). */
export function BillingScreen(props: BillingScreenProps) {
  return (
    <Page width="form">
      <PageHeader title="Membership" />
      <Membership {...props} />
    </Page>
  );
}

function Membership({ ownerTag, returned }: BillingScreenProps) {
  const membership = useQuery(billingOptions(ownerTag));
  if (membership.data) {
    return (
      <>
        {membership.isError && (
          <ReadFailure
            title="The membership could not be refreshed."
            description="What you see may be out of date."
            onRetry={membership.refetch}
            retrying={membership.isFetching}
          />
        )}
        <MembershipDetails
          ownerTag={ownerTag}
          view={membership.data}
          returned={returned}
        />
      </>
    );
  }
  if (membership.isError && isUnavailable(membership.error)) {
    return <p>Membership is not available on this deployment.</p>;
  }
  return (
    <FirstRead
      failed={membership.isError}
      title="The membership could not be loaded."
      onRetry={membership.refetch}
      retrying={membership.isFetching}
    >
      <Loading label="Loading your membership">
        <Skeleton className="h-6 w-full max-w-sm" />
      </Loading>
    </FirstRead>
  );
}
