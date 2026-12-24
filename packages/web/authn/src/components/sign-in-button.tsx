'use client';

import { ActionButton } from '@offscreen/design-system';
import { useSignIn } from '../hooks/use-sign-in';

export function SignInButton({ destination }: { destination: string }) {
  const { status, signIn } = useSignIn(destination);
  return (
    <ActionButton
      status={status}
      pendingLabel="Opening GitHub…"
      failure="Sign-in could not start. Please try again."
      onClick={signIn}
    >
      Continue with GitHub
    </ActionButton>
  );
}
