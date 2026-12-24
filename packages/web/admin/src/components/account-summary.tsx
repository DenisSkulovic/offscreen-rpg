'use client';

import { useQuery } from '@tanstack/react-query';
import { accountOptions } from '../queries';
import { isNotAvailable } from '../refusals';
import { LocalTime } from './local-time';
import { Loading, ReadFailure } from './read-states';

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
        <p>Name: {account.data.name || 'Unnamed account'}</p>
        <p>
          Created: <LocalTime iso={account.data.createdAt} />
        </p>
      </div>
    );
  }
  if (account.isError) {
    return <ReadFailure what="The account summary" onRetry={account.refetch} />;
  }
  return <Loading what="the account" className="h-10 w-full" />;
}
