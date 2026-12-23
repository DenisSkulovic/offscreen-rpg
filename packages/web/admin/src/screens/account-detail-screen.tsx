'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import type { AccountUsage, AdminAccount } from '@offscreen/admin/schemas';
import { Button } from '@offscreen/design-system';
import { AllowanceForm } from '../components/allowance-form';
import { FreezeChange, FreezeSummary } from '../components/freeze-control';
import { LocalTime } from '../components/local-time';
import { Loading, ReadFailure } from '../components/read-states';
import { UsageView } from '../components/usage-view';
import { accountOptions, accountUsageOptions } from '../queries';
import { isNotAvailable } from '../refusals';

export interface AccountDetailScreenProps {
  ownerTag: string;
  targetUserId: string;
  /** The operator holds an allowance grant, which also freezes; the server checks for which. */
  canSetAllowance: boolean;
  /** The operator holds the summary grant for this account; without it the summary is not asked for. */
  canReadSummary: boolean;
}

export function AccountDetailScreen({
  ownerTag,
  targetUserId,
  canSetAllowance,
  canReadSummary,
}: AccountDetailScreenProps) {
  const account = useQuery({
    ...accountOptions(ownerTag, targetUserId),
    enabled: canReadSummary,
  });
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
        <AccountSummary account={account} granted={canReadSummary} />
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
  granted,
}: {
  account: UseQueryResult<AdminAccount>;
  granted: boolean;
}) {
  if (!granted || isNotAvailable(account.error)) {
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
}: Omit<AccountDetailScreenProps, 'canReadSummary'> & {
  usage: UseQueryResult<AccountUsage>;
}) {
  const account = useAccountGeneration(
    usage.data?.status === 'account' ? usage.data.accountId : null,
  );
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
      {/* One account's change state: another account, or none where there was one, starts empty. */}
      <AccountFreeze
        key={`freeze ${String(account)}`}
        ownerTag={ownerTag}
        targetUserId={targetUserId}
        usage={usage.data}
        canChange={canSetAllowance}
        figuresAreCurrent={!usage.isError && !usage.isFetching}
      />
      {canSetAllowance && (
        <AllowanceForm
          key={account}
          ownerTag={ownerTag}
          targetUserId={targetUserId}
          usage={usage.data}
          figuresAreCurrent={!usage.isError && !usage.isFetching}
        />
      )}
    </>
  );
}

/** Counts the accounts replaced; an account appearing where there was none is not one. */
function useAccountGeneration(accountId: string | null): number {
  const [seen, setSeen] = useState({ accountId, generation: 0 });
  if (accountId !== seen.accountId) {
    setSeen({
      accountId,
      generation: seen.generation + (seen.accountId === null ? 0 : 1),
    });
  }
  return seen.generation;
}

function AccountFreeze({
  ownerTag,
  targetUserId,
  usage,
  canChange,
  figuresAreCurrent,
}: {
  ownerTag: string;
  targetUserId: string;
  usage: AccountUsage;
  canChange: boolean;
  figuresAreCurrent: boolean;
}) {
  return (
    <section aria-labelledby="freeze-heading" className="space-y-3">
      <h3 id="freeze-heading" className="font-semibold">
        Freeze
      </h3>
      <FreezeSummary
        subject="The whole platform"
        state={usage.platformFreeze}
      />
      {usage.status === 'account' && (
        <>
          <FreezeSummary subject="This account" state={usage.accountFreeze} />
          {canChange && (
            <FreezeChange
              ownerTag={ownerTag}
              userId={targetUserId}
              accountId={usage.accountId}
              state={usage.accountFreeze}
              unfreezeEffect={
                usage.platformFreeze?.frozen
                  ? 'This account is no longer frozen, but the whole platform is: no new provider call is authorized until that is unfrozen too.'
                  : 'New provider calls are allowed again, within the allowance.'
              }
              readKey={accountUsageOptions(ownerTag, targetUserId).queryKey}
              stateIsCurrent={figuresAreCurrent}
            />
          )}
        </>
      )}
    </section>
  );
}
