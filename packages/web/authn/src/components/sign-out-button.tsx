'use client';
import { Button } from '@offscreen/design-system';
import { authClient } from '../auth-client';
import { useAccountAction } from './use-account-action';

/** Signs out only after the server has revoked the session, then leaves the page. */
export function SignOutButton() {
  const { buttonRef, pending, failed, start } = useAccountAction(async () => {
    const result = await authClient.signOut();
    if (result.error) {
      return false;
    }
    window.location.assign('/sign-in');
    return true;
  });

  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        variant="outline"
        className="h-auto min-h-11 w-full whitespace-normal py-2 border-input"
        disabled={pending}
        onClick={start}
      >
        {pending ? 'Signing out…' : 'Sign out'}
      </Button>
      <span role="status" className="sr-only">
        {pending ? 'Signing out…' : ''}
      </span>
      {failed ? (
        <p role="alert" className="text-destructive">
          Sign-out could not be completed. Please try again.
        </p>
      ) : null}
    </>
  );
}
