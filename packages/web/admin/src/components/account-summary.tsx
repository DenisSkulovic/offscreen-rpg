'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Loading,
  LocalTime,
  ReadFailure,
  Skeleton,
} from '@offscreen/design-system';
import { accountOptions } from '../queries';
import { isNotAvailable } from '../refusals';

interface AccountSummaryProps {
  ownerTag: string;
  targetUserId: string;
  /** The operator holds the summary grant for this account; without it nothing is asked. */
  granted: boolean;
}

/** The account's name and when it was created (ADW-5, ADW-9). */
export function AccountSummary({
  ownerTag,
  targetUserId,
  granted,
}: AccountSummaryProps) {
  const account = useQuery({
    ...accountOptions(ownerTag, targetUserId),
    enabled: granted,
  });
  if (!granted || isNotAvailable(account.error)) {
    return <p>The account summary is not available.</p>;
  }
  if (account.data) {
    return (
      <div>
        <p>
          Name: <span dir="auto">{account.data.name || 'Unnamed account'}</span>
        </p>
        <p>
          Created: <LocalTime iso={account.data.createdAt} />
        </p>
      </div>
    );
  }
  if (account.isError) {
    return (
      <ReadFailure
        title="The account summary could not be loaded."
        onRetry={account.refetch}
        retrying={account.isFetching}
      />
    );
  }
  return (
    <Loading label="Loading the account">
      <Skeleton className="h-10 w-full" />
    </Loading>
  );
}
