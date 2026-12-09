'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Button, Skeleton } from '@offscreen/design-system';
import { AllowanceForm } from '../components/allowance-form';
import { ReadFailure } from '../components/read-failure';
import { UsageView } from '../components/usage-view';
import {
  accountOptions,
  accountUsageOptions,
  isNotAvailable,
} from '../queries';

export type AccountDetailScreenProps = {
  ownerTag: string;
  targetUserId: string;
  /** The operator holds an allowance grant for some account; the server checks which. */
  canSetAllowance: boolean;
};

export function AccountDetailScreen({
  ownerTag,
  targetUserId,
  canSetAllowance,
}: AccountDetailScreenProps) {
  const account = useQuery(accountOptions(ownerTag, targetUserId));
  const usage = useQuery(accountUsageOptions(ownerTag, targetUserId));
  // After access is refused, nothing read earlier stays on screen.
  const usageRefused = isNotAvailable(usage.error);

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 p-4">
      <nav aria-label="Control">
        <Link href="/control" className="underline">
          All accounts
        </Link>
      </nav>

      <section aria-label="Account" className="space-y-1">
        <h1 className="text-xl font-semibold">Account</h1>
        <p className="text-sm break-all">Reference: {targetUserId}</p>
        {isNotAvailable(account.error) ? (
          <p role="status">The account summary is not available.</p>
        ) : account.isError ? (
          <ReadFailure
            what="The account summary"
            onRetry={() => void account.refetch()}
          />
        ) : !account.data ? (
          <div role="status" aria-label="Loading the account">
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <>
            <p>Name: {account.data.name || 'Unnamed account'}</p>
            <p>Created: {account.data.createdAt}</p>
          </>
        )}
      </section>

      <section aria-label="Usage" className="space-y-3">
        <h2 className="text-lg font-semibold">Usage</h2>
        <Button
          type="button"
          variant="outline"
          disabled={usage.isFetching}
          onClick={() => void usage.refetch()}
        >
          Refresh figures
        </Button>
        {usageRefused ? (
          <p role="status">Usage is not available for this account.</p>
        ) : (
          <>
            {usage.isError && (
              <ReadFailure what="Usage" onRetry={() => void usage.refetch()} />
            )}
            {usage.data ? (
              <>
                {usage.isError && (
                  <p>
                    The figures below were read at {usage.data.observedAt} and
                    may be out of date.
                  </p>
                )}
                <UsageView usage={usage.data} />
                {canSetAllowance &&
                  (usage.data.status === 'account' ||
                    usage.data.status === 'accountWithoutLane') && (
                    // One account's change state: another account, or none, starts empty.
                    <AllowanceForm
                      key={usage.data.accountId}
                      ownerTag={ownerTag}
                      targetUserId={targetUserId}
                      usage={usage.data}
                      figuresAreCurrent={!usage.isError && !usage.isFetching}
                    />
                  )}
              </>
            ) : (
              !usage.isError && (
                <div role="status" aria-label="Loading usage">
                  <Skeleton className="h-40 w-full" />
                </div>
              )
            )}
          </>
        )}
      </section>
    </main>
  );
}
