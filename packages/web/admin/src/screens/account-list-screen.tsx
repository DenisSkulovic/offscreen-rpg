'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import type { AdminAccounts } from '@offscreen/admin/schemas';
import { Input, Label } from '@offscreen/design-system';
import { PlatformFreeze } from '../components/platform-freeze';
import { Loading, ReadFailure } from '../components/read-states';
import { UsageAccounts } from '../components/usage-accounts';
import { accountListOptions } from '../queries';
import { isNotAvailable } from '../refusals';

export interface AccountListScreenProps {
  ownerTag: string;
  /** The signed-in user, for the "My account" shortcut and the list's own mark. */
  userId: string;
  /** The operator holds the platform freeze grant; the server checks it. */
  canFreezePlatform: boolean;
}

const detailHref = (userId: string) => `/control/${encodeURIComponent(userId)}`;

/**
 * Keeps the filter in the address without a history entry per keystroke. Next keeps
 * `useSearchParams` in step with native `replaceState` and renders nothing on the server for it.
 */
function showFilter(filter: string) {
  const url = new URL(window.location.href);
  if (filter === '') {
    url.searchParams.delete('filter');
  } else {
    url.searchParams.set('filter', filter);
  }
  window.history.replaceState(null, '', url);
}

/** The accounts this operator was explicitly granted by name, and Usage's account records. */
export function AccountListScreen({
  ownerTag,
  userId,
  canFreezePlatform,
}: AccountListScreenProps) {
  const list = useQuery(accountListOptions(ownerTag));
  return (
    <main className="mx-auto w-full max-w-4xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Accounts</h1>
      <AccountList list={list} userId={userId} />
      {canFreezePlatform && <PlatformFreeze ownerTag={ownerTag} />}
      <UsageAccounts ownerTag={ownerTag} userId={userId} />
    </main>
  );
}

function AccountList({
  list,
  userId,
}: {
  list: UseQueryResult<AdminAccounts>;
  userId: string;
}) {
  if (isNotAvailable(list.error)) {
    return <p role="status">Accounts are not available.</p>;
  }
  if (list.isError) {
    return <ReadFailure what="Accounts" onRetry={list.refetch} />;
  }
  if (list.isPending) {
    return <Loading what="accounts" className="h-24 w-full" />;
  }
  return <GrantedAccounts accounts={list.data.accounts} userId={userId} />;
}

function GrantedAccounts({
  accounts,
  userId,
}: {
  accounts: AdminAccounts['accounts'];
  userId: string;
}) {
  // The address owns the filter; the field only edits it.
  const filter = useSearchParams().get('filter') ?? '';
  if (accounts.length === 0) {
    return <p role="status">No accounts are granted to you.</p>;
  }
  const wanted = filter.trim();
  const shown = accounts.filter(
    (account) =>
      account.userId === wanted ||
      account.name.toLowerCase().includes(wanted.toLowerCase()),
  );
  return (
    <>
      {accounts.some((account) => account.userId === userId) && (
        <p>
          <Link href={detailHref(userId)} className="underline">
            My account
          </Link>
        </p>
      )}
      <AccountFilter filter={filter} />
      {shown.length === 0 ? (
        <p role="status">No granted account matches.</p>
      ) : (
        <ul className="space-y-2">
          {shown.map((account) => (
            <li key={account.userId}>
              <Link href={detailHref(account.userId)} className="underline">
                {account.name || 'Unnamed account'}
              </Link>
              <span className="ml-2 text-sm break-all text-muted-foreground">
                {account.userId}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Holds what is typed, and follows the address when it changes from elsewhere (a link, Back). */
function AccountFilter({ filter }: { filter: string }) {
  const [typed, setTyped] = useState(filter);
  const [followed, setFollowed] = useState(filter);
  if (filter !== followed) {
    setFollowed(filter);
    setTyped(filter);
  }
  return (
    <div className="max-w-sm space-y-1">
      <Label htmlFor="account-filter">Filter by name or exact reference</Label>
      <Input
        id="account-filter"
        type="search"
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          showFilter(event.target.value);
        }}
      />
    </div>
  );
}
