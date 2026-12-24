'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import type { AdminAccounts } from '@offscreen/admin/schemas';
import {
  Field,
  FieldLabel,
  Input,
  Loading,
  ReadFailure,
  Skeleton,
  TextLink,
} from '@offscreen/design-system';
import { accountHref, readFilter, withFilter } from '../address';
import { accountListOptions } from '../queries';
import { isNotAvailable } from '../refusals';
import { ControlLink } from './control-link';

interface GrantedAccountsProps {
  ownerTag: string;
  /** The signed-in user, for the "My account" shortcut. */
  userId: string;
}

/** The accounts this operator was explicitly granted by name (ADW-3 to ADW-5, ADW-9). */
export function GrantedAccounts({ ownerTag, userId }: GrantedAccountsProps) {
  const list = useQuery(accountListOptions(ownerTag));
  if (list.data) {
    return <FilteredAccounts accounts={list.data.accounts} userId={userId} />;
  }
  if (isNotAvailable(list.error)) {
    return <p>Accounts are not available.</p>;
  }
  if (list.isError) {
    return (
      <ReadFailure
        title="The accounts could not be loaded."
        onRetry={list.refetch}
        retrying={list.isFetching}
      />
    );
  }
  return (
    <Loading label="Loading the accounts">
      <Skeleton className="h-24 w-full" />
    </Loading>
  );
}

function FilteredAccounts({
  accounts,
  userId,
}: {
  accounts: AdminAccounts['accounts'];
  userId: string;
}) {
  // The address owns the filter; the field only edits it.
  const filter = readFilter(useSearchParams());
  if (accounts.length === 0) {
    return <p>No accounts are granted to you.</p>;
  }
  const wanted = filter.trim();
  const shown = accounts.filter(
    (account) =>
      account.userId === wanted ||
      account.name.toLowerCase().includes(wanted.toLowerCase()),
  );
  return (
    <div className="space-y-4">
      {accounts.some((account) => account.userId === userId) && (
        <p>
          <TextLink render={<ControlLink href={accountHref(userId)} />}>
            My account
          </TextLink>
        </p>
      )}
      <AccountFilter filter={filter} />
      <div role="status">
        {shown.length === 0 && <p>No granted account matches.</p>}
      </div>
      <ul className="space-y-2">
        {shown.map((account) => (
          <li key={account.userId}>
            <TextLink
              dir="auto"
              render={
                <ControlLink
                  href={accountHref(account.userId)}
                  prefetch={false}
                />
              }
            >
              {account.name || 'Unnamed account'}
            </TextLink>
            <span className="ms-2 text-sm break-all text-muted-foreground">
              {account.userId}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Holds what is typed, because the address follows a moment later, and follows the address when it
 * changes from elsewhere (a link, Back). No history entry per keystroke: Next keeps
 * `useSearchParams` in step with native `replaceState`.
 */
function AccountFilter({ filter }: { filter: string }) {
  const [typed, setTyped] = useState(filter);
  const [followed, setFollowed] = useState(filter);
  if (filter !== followed) {
    setFollowed(filter);
    setTyped(filter);
  }
  return (
    <Field className="max-w-sm">
      <FieldLabel>Filter by name or exact reference</FieldLabel>
      <Input
        type="search"
        name="filter"
        value={typed}
        onChange={(event) => {
          const { value } = event.target;
          setTyped(value);
          window.history.replaceState(
            null,
            '',
            withFilter(window.location.href, value),
          );
        }}
      />
    </Field>
  );
}
