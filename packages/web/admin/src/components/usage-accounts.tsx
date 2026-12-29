'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';
import {
  modeSchema,
  type AccountPosition,
  type UsageAccounts as UsageAccountsPage,
} from '@offscreen/admin/schemas';
import {
  Button,
  Loading,
  LocalTime,
  FirstRead,
  Skeleton,
  TextLink,
} from '@offscreen/design-system';
import { accountHref } from '../address';
import { MODE_NAME } from '../modes';
import { formatUsd } from '../money';
import { usageAccountsOptions } from '../queries';
import { isNotAvailable } from '../refusals';
import { ControlLink } from './control-link';
import { ControlSection } from './control-section';

interface UsageAccountsProps {
  ownerTag: string;
  /** The signed-in user, marked in the list. */
  userId: string;
}

/** Usage's own account records, one page at a time: no name or email is read. */
export function UsageAccounts({ ownerTag, userId }: UsageAccountsProps) {
  const [after, setAfter] = useState<AccountPosition | null>(null);
  const list = useQuery(usageAccountsOptions(ownerTag, after));
  const next = list.data?.next ?? null;
  return (
    <ControlSection title="Usage accounts" level={2}>
      <p className="text-sm text-muted-foreground">
        Sorted by what was spent or reserved today (UTC), highest first.
      </p>
      <AccountRows list={list} userId={userId} />
      {/* A page that is retried says it is loading itself. */}
      <p role="status" className="text-sm text-muted-foreground">
        {list.isPlaceholderData && list.errorUpdateCount === 0
          ? 'Reading another page of the Usage accounts…'
          : ''}
      </p>
      {/* Both stay while one leads nowhere, so that the one just pressed keeps the focus. */}
      {(after !== null || next !== null || list.isPlaceholderData) && (
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={after === null}
            focusableWhenDisabled
            onClick={() => {
              setAfter(null);
            }}
          >
            First page
          </Button>
          <Button
            variant="outline"
            pending={list.isPlaceholderData}
            disabled={next === null}
            focusableWhenDisabled
            onClick={() => {
              setAfter(next);
            }}
          >
            Next page
          </Button>
        </div>
      )}
    </ControlSection>
  );
}

function AccountRows({
  list,
  userId,
}: {
  list: UseQueryResult<UsageAccountsPage>;
  userId: string;
}) {
  // Tried again, a page that failed is not covered by the page before it.
  const isRetried = list.isPlaceholderData && list.errorUpdateCount > 0;
  if (list.data && !isRetried) {
    return list.data.accounts.length === 0 ? (
      <p>No Usage account yet.</p>
    ) : (
      <ul
        aria-busy={list.isPlaceholderData}
        className="space-y-3 aria-busy:opacity-60"
      >
        {list.data.accounts.map((account) => (
          <AccountRow
            key={account.userId}
            account={account}
            own={account.userId === userId}
          />
        ))}
      </ul>
    );
  }
  if (isNotAvailable(list.error)) {
    return <p>Usage accounts are not available.</p>;
  }
  return (
    <FirstRead
      failed={list.isError}
      title="The Usage accounts could not be loaded."
      onRetry={list.refetch}
      retrying={list.isFetching}
    >
      <Loading label="Loading the Usage accounts">
        <Skeleton className="h-24 w-full" />
      </Loading>
    </FirstRead>
  );
}

function AccountRow({
  account,
  own,
}: {
  account: UsageAccountsPage['accounts'][number];
  own: boolean;
}) {
  return (
    <li>
      <p className="break-all">
        <TextLink
          render={
            <ControlLink href={accountHref(account.userId)} prefetch={false} />
          }
        >
          {account.userId}
        </TextLink>
        {own && ' (you)'}
        {account.frozen && <strong className="ms-2">Frozen</strong>}
      </p>
      <p className="text-sm text-muted-foreground">
        Created <LocalTime iso={account.createdAt} />
      </p>
      <p className="text-sm tabular-nums">
        {`Live, spent or reserved today (UTC): ${formatUsd(account.spentTodayMicrousd)}`}
      </p>
      {modeSchema.options.map((mode) => {
        const { allowanceMicrousd, spentMicrousd, provisionalMicrousd } =
          account.modes[mode];
        const allowance =
          allowanceMicrousd === null ? 'not set' : formatUsd(allowanceMicrousd);
        return (
          <p key={mode} className="text-sm">
            {`${MODE_NAME[mode]}: allowance ${allowance}, spent ${formatUsd(spentMicrousd)}`}
            {provisionalMicrousd !== '0' &&
              `. ${formatUsd(provisionalMicrousd)} of it is an estimate and may still change.`}
          </p>
        );
      })}
    </li>
  );
}
