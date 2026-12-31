'use client';

import type { AccountClosure } from '@offscreen/authn/schemas';
import {
  ActionButton,
  Alert,
  AlertTitle,
  LocalTime,
} from '@offscreen/design-system';
import { useRestoreAccount } from '../hooks/use-restore-account';

interface RestoreAccountProps {
  closure: AccountClosure;
  /** The time to restore had passed when the page was read. */
  over: boolean;
}

const GONE = 'This account can no longer be restored.';

export function RestoreAccount({ closure, over }: RestoreAccountProps) {
  const { status, restore } = useRestoreAccount();
  if (status === 'expired') {
    return (
      <Alert role="alert">
        <AlertTitle>{GONE}</AlertTitle>
      </Alert>
    );
  }
  if (over) {
    return <p>{GONE}</p>;
  }
  return (
    <>
      <p className="wrap-anywhere">
        <strong dir="auto">{closure.name}</strong> ({closure.email}), you
        deleted this account on{' '}
        <LocalTime iso={closure.closedAt} format="date" />. You can have it back
        until <LocalTime iso={closure.restorableUntil} />.
      </p>
      <p>Nothing comes back until you confirm.</p>
      <ActionButton
        status={status}
        pendingLabel="Restoring your account…"
        failure="We could not confirm that your account was restored. Please try again."
        onClick={restore}
      >
        Restore my account
      </ActionButton>
    </>
  );
}
