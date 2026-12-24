'use client';

import { useSignIn } from '../hooks/use-sign-in';
import { AccountAction } from './account-action';

export function SignInButton({ destination }: { destination: string }) {
  const { status, signIn } = useSignIn(destination);
  return (
    <AccountAction
      status={status}
      label="Continue with GitHub"
      pendingLabel="Opening GitHub…"
      failure="Sign-in could not start. Please try again."
      onPress={signIn}
    />
  );
}
