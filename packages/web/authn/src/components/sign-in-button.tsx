'use client';
import { Button } from '@offscreen/design-system';
import { authClient } from '../auth-client';
import { returnDestination } from '../return-destination';
import { useAccountAction } from './use-account-action';

/** Where sign-in returns, and the sign-in page to come back to if the provider fails. */
function signInTargets(): { destination: string; failurePage: string } {
  const returnTo = returnDestination(
    new URLSearchParams(window.location.search).get('returnTo'),
  );
  const failure = new URLSearchParams({ error: 'signin' });
  if (returnTo !== undefined) {
    failure.set('returnTo', returnTo);
  }
  return {
    destination: returnTo ?? '/home',
    failurePage: `/sign-in?${failure.toString()}`,
  };
}

export function SignInButton() {
  const { buttonRef, pending, failed, start } = useAccountAction(async () => {
    const { destination, failurePage } = signInTargets();
    const result = await authClient.signIn.social({
      provider: 'github',
      callbackURL: destination,
      errorCallbackURL: failurePage,
    });
    // Without an error the browser is navigating to GitHub.
    return !result.error;
  });

  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        className="h-auto min-h-11 w-full whitespace-normal py-2"
        disabled={pending}
        onClick={start}
      >
        {pending ? 'Opening GitHub…' : 'Continue with GitHub'}
      </Button>
      <span role="status" className="sr-only">
        {pending ? 'Opening GitHub…' : ''}
      </span>
      {failed ? (
        <p role="alert" className="text-destructive">
          Sign-in could not start. Please try again.
        </p>
      ) : null}
    </>
  );
}
