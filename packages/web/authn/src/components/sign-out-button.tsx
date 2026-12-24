'use client';

import { ActionButton } from '@offscreen/design-system';
import { useSignOut } from '../hooks/use-sign-out';

export function SignOutButton() {
  const { status, signOut } = useSignOut();
  return (
    <ActionButton
      status={status}
      pendingLabel="Signing out…"
      failure="Sign-out could not be confirmed, so you may still be signed in. Please try again."
      variant="outline"
      onClick={signOut}
    >
      Sign out
    </ActionButton>
  );
}
