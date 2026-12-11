'use client';
import { Button } from '@offscreen/design-system';
import { authClient } from '../auth-client';
import { useAccountAction } from './use-account-action';

/**
 * The return destination, if it is a path on Web's own origin in every decoding: one leading `/`,
 * no second `/` or `\` after it, no dot segment and no control character. Anything else is dropped.
 */
function ownOriginPath(value: string | null): string | undefined {
  if (!value) {
    return undefined;
  }
  let reading = value;
  // Each pass decodes once more; a value still changing after a few passes is refused.
  for (let pass = 0; pass < 4; pass += 1) {
    if (!isPlainPath(reading)) {
      return undefined;
    }
    let next: string;
    try {
      next = decodeURIComponent(reading);
    } catch {
      return undefined;
    }
    if (next === reading) {
      return value;
    }
    reading = next;
  }
  return undefined;
}

function isPlainPath(path: string): boolean {
  const pathname = path.split(/[?#]/, 1)[0] ?? '';
  return (
    path.startsWith('/') &&
    !path.startsWith('//') &&
    !path.includes('\\') &&
    !/\p{Cc}/u.test(path) &&
    !pathname.split('/').some((segment) => segment === '.' || segment === '..')
  );
}

/** Where sign-in returns, and the sign-in page to come back to if the provider fails. */
function signInTargets(): { destination: string; failurePage: string } {
  const returnTo = ownOriginPath(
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
