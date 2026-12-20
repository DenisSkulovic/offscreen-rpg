'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import Link from 'next/link';
import type { AccountUsage, AdminAccount } from '@offscreen/admin/schemas';
import { Button } from '@offscreen/design-system';
import { AllowanceForm } from '../components/allowance-form';
import { LocalTime } from '../components/local-time';
import { Loading, ReadFailure } from '../components/read-states';
import { UsageView } from '../components/usage-view';
import {
  accountOptions,
  accountUsageOptions,
  isNotAvailable,
} from '../queries';

export interface AccountDetailScreenProps {
  ownerTag: string;
  targetUserId: string;
  /** The operator holds an allowance grant for some account; the server checks which. */
  canSetAllowance: boolean;
}

export function AccountDetailScreen({
  ownerTag,
  targetUserId,
  canSetAllowance,
}: AccountDetailScreenProps) {
  const account = useQuery(accountOptions(ownerTag, targetUserId));
  const usage = useQuery(accountUsageOptions(ownerTag, targetUserId));

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 p-4">
      <nav aria-label="Control">
        <Link href="/control" className="underline">
          All accounts
        </Link>
      </nav>

      <section aria-labelledby="account-heading" className="space-y-1">
        <h1 id="account-heading" className="text-xl font-semibold">
          Account
        </h1>
        <p className="text-sm break-all">Reference: {targetUserId}</p>
        <AccountSummary account={account} />
      </section>

      <section aria-labelledby="usage-heading" className="space-y-3">
        <h2 id="usage-heading" className="text-lg font-semibold">
          Usage
        </h2>
        <Button
          type="button"
          variant="outline"
          disabled={usage.isFetching}
          onClick={() => {
            usage.refetch().catch(() => undefined);
          }}
        >
          Refresh figures
        </Button>
        <p role="status" className="text-sm text-muted-foreground">
          {usage.isFetching && usage.data ? 'Reading the figures again…' : ''}
        </p>
        <UsageFigures
          usage={usage}
          ownerTag={ownerTag}
          targetUserId={targetUserId}
          canSetAllowance={canSetAllowance}
        />
      </section>
    </main>
  );
}

function AccountSummary({
  account,
}: {
  account: UseQueryResult<AdminAccount>;
}) {
  if (isNotAvailable(account.error)) {
    return <p role="status">The account summary is not available.</p>;
  }
  if (account.isError) {
    return <ReadFailure what="The account summary" onRetry={account.refetch} />;
  }
  if (account.isPending) {
    return <Loading what="the account" className="h-10 w-full" />;
  }
  return (
    <>
      <p>Name: {account.data.name || 'Unnamed account'}</p>
      <p>
        Created: <LocalTime iso={account.data.createdAt} />
      </p>
    </>
  );
}

function UsageFigures({
  usage,
  ownerTag,
  targetUserId,
  canSetAllowance,
}: AccountDetailScreenProps & { usage: UseQueryResult<AccountUsage> }) {
  // After access is refused, nothing read earlier stays on screen.
  if (isNotAvailable(usage.error)) {
    return <p role="status">Usage is not available for this account.</p>;
  }
  if (!usage.data) {
    return usage.isError ? (
      <ReadFailure what="Usage" onRetry={usage.refetch} />
    ) : (
      <Loading what="usage" className="h-40 w-full" />
    );
  }
  return (
    <>
      {usage.isError && (
        <>
          <ReadFailure what="Usage" onRetry={usage.refetch} />
          <p>
            The figures below were read at{' '}
            <LocalTime iso={usage.data.observedAt} /> and may be out of date.
          </p>
        </>
      )}
      <UsageView
        usage={usage.data}
        ownerTag={ownerTag}
        targetUserId={targetUserId}
      />
      {canSetAllowance && usage.data.status === 'account' && (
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
  );
}
