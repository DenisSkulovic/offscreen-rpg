'use client';
import { Button } from '@offscreen/design-system';
import { useEffect, useRef, useState } from 'react';
import { authClient } from '../auth-client';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** The only paths a `returnTo` query value may name; anything else is dropped. */
const RETURN_PATH = new RegExp(
  `^/(home|stories(/new|/launches/${UUID}|/${UUID}(/history(/\\d+)?)?)?)$`,
);

function signInDestination(): string {
  const returnTo = new URLSearchParams(window.location.search).get('returnTo');
  return returnTo && RETURN_PATH.test(returnTo) ? returnTo : '/home';
}

export function SignInButton() {
  const inFlight = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  // Restore focus to the action only if this attempt owned it and nothing else claimed it.
  useEffect(() => {
    const cancel = () => {
      restoreFocus.current = false;
    };
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (
        target !== buttonRef.current &&
        target !== document.body &&
        target !== document.documentElement
      ) {
        cancel();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!buttonRef.current?.contains(event.target as Node | null)) {
        cancel();
      }
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('blur', cancel);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('blur', cancel);
    };
  }, []);

  useEffect(() => {
    if (!failed || pending || !restoreFocus.current) {
      return;
    }
    restoreFocus.current = false;
    const button = buttonRef.current;
    const active = document.activeElement;
    const focusIsFree =
      !active ||
      active === document.body ||
      active === document.documentElement;
    if (
      button?.isConnected &&
      !button.disabled &&
      focusIsFree &&
      document.hasFocus()
    ) {
      button.focus();
    }
  }, [failed, pending]);

  async function signIn() {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    restoreFocus.current = document.activeElement === buttonRef.current;
    setPending(true);
    setFailed(false);
    try {
      const result = await authClient.signIn.social({
        provider: 'github',
        callbackURL: signInDestination(),
        errorCallbackURL: '/sign-in?error=signin',
      });
      if (!result.error) {
        return;
      } // the browser is navigating to GitHub
    } catch {
      // fall through to the retryable message
    }
    setFailed(true);
    setPending(false);
    inFlight.current = false;
  }

  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        className="h-auto min-h-11 w-full whitespace-normal py-2"
        disabled={pending}
        onClick={() => void signIn()}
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
