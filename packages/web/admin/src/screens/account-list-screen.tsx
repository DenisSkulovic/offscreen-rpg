'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Input, Label, Skeleton } from '@offscreen/design-system';
import { ReadFailure } from '../components/read-failure';
import { accountListOptions, isNotAvailable } from '../queries';

export type AccountListScreenProps = {
  ownerTag: string;
  /** The signed-in user, for the "My account" shortcut. */
  userId: string;
};

const detailHref = (userId: string) => `/control/${encodeURIComponent(userId)}`;

/** The accounts this operator was explicitly granted. There is no wider search. */
export function AccountListScreen({
  ownerTag,
  userId,
}: AccountListScreenProps) {
  const [filter, setFilter] = useState('');
  const list = useQuery(accountListOptions(ownerTag));
  const accounts = list.data?.accounts ?? [];
  const wanted = filter.trim();
  const shown = accounts.filter(
    (account) =>
      account.userId === wanted ||
      account.name.toLowerCase().includes(wanted.toLowerCase()),
  );

  return (
    <main className="mx-auto w-full max-w-4xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Accounts</h1>
      {isNotAvailable(list.error) ? (
        <p role="status">Accounts are not available.</p>
      ) : list.isError ? (
        <ReadFailure what="Accounts" onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <div role="status" aria-label="Loading accounts">
          <Skeleton className="h-24 w-full" />
        </div>
      ) : accounts.length === 0 ? (
        <p role="status">No accounts are granted to you.</p>
      ) : (
        <>
          {accounts.some((account) => account.userId === userId) && (
            <p>
              <Link href={detailHref(userId)} className="underline">
                My account
              </Link>
            </p>
          )}
          <div className="max-w-sm space-y-1">
            <Label htmlFor="account-filter">
              Filter by name or exact reference
            </Label>
            <Input
              id="account-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          </div>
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
      )}
    </main>
  );
}
