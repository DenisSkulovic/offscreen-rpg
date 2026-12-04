'use client';

import { useRef, useState } from 'react';
import { authClient } from '../auth-client';

export function SignInButton() {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signIn() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailed(false);
    try {
      const result = await authClient.signIn.social({
        provider: 'github',
        callbackURL: '/account',
        errorCallbackURL: '/sign-in?error=signin',
      });
      if (!result.error) return; // the browser is navigating to GitHub
    } catch {
      // fall through to the retryable message
    }
    setFailed(true);
    setPending(false);
    inFlight.current = false;
  }

  return (
    <>
      <button type="button" disabled={pending} onClick={() => void signIn()}>
        {pending ? 'Opening GitHub…' : 'Continue with GitHub'}
      </button>
      {failed ? (
        <p role="alert">Sign-in could not start. Please try again.</p>
      ) : null}
    </>
  );
}
