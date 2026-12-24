'use client';

import { useSignOut } from '../hooks/use-sign-out';
import { AccountAction } from './account-action';

export function SignOutButton() {
  const { status, signOut } = useSignOut();
  return (
    <AccountAction
      status={status}
      label="Sign out"
      pendingLabel="Signing out…"
      failure="Sign-out could not be confirmed, so you may still be signed in. Please try again."
      variant="outline"
      onPress={signOut}
    />
  );
}
