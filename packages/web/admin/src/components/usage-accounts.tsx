'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import {
  modeSchema,
  type UsageAccounts as UsageAccountsPage,
} from '@offscreen/admin/schemas';
import { Button } from '@offscreen/design-system';
import { MODE_NAME } from '../modes';
import { formatUsd } from '../money';
import { usageAccountsOptions } from '../queries';
import { isNotAvailable } from '../refusals';
import { LocalTime } from './local-time';
import { Loading, ReadFailure } from './read-states';

export interface UsageAccountsProps {
  ownerTag: string;
  /** The signed-in user, marked in the list. */
  userId: string;
}

/** Usage's own account records, one page at a time: no name or email is read. */
export function UsageAccounts({ ownerTag, userId }: UsageAccountsProps) {
  const [after, setAfter] = useState<string | null>(null);
  const list = useQuery(usageAccountsOptions(ownerTag, after));
  const next = list.data?.next ?? null;
  return (
    <section aria-labelledby="usage-accounts-heading" className="space-y-3">
      <h2 id="usage-accounts-heading" className="text-lg font-semibold">
        Usage accounts
      </h2>
      <AccountRows list={list} userId={userId} />
      <div className="flex gap-2">
        {after !== null && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setAfter(null);
            }}
          >
            First page
          </Button>
        )}
        {next !== null && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setAfter(next);
            }}
          >
            Next page
          </Button>
        )}
      </div>
    </section>
  );
}

function AccountRows({
  list,
  userId,
}: {
  list: UseQueryResult<UsageAccountsPage>;
  userId: string;
}) {
  if (isNotAvailable(list.error)) {
    return <p role="status">Usage accounts are not available.</p>;
  }
  if (list.isError) {
    return <ReadFailure what="Usage accounts" onRetry={list.refetch} />;
  }
  if (list.isPending) {
    return <Loading what="Usage accounts" className="h-24 w-full" />;
  }
  if (list.data.accounts.length === 0) {
    return <p role="status">No Usage account yet.</p>;
  }
  return (
    <ul className="space-y-3">
      {list.data.accounts.map((account) => (
        <AccountRow
          key={account.userId}
          account={account}
          isOwn={account.userId === userId}
        />
      ))}
    </ul>
  );
}

function AccountRow({
  account,
  isOwn,
}: {
  account: UsageAccountsPage['accounts'][number];
  isOwn: boolean;
}) {
  return (
    <li>
      <p className="break-all">
        <Link
          href={`/control/${encodeURIComponent(account.userId)}`}
          className="underline"
        >
          {account.userId}
        </Link>
        {isOwn && ' (you)'}
        {account.frozen && <strong className="ml-2">Frozen</strong>}
      </p>
      <p className="text-sm text-muted-foreground">
        Created <LocalTime iso={account.createdAt} />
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
