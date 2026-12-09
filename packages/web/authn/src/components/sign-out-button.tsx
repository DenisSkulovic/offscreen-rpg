'use client';
import { Button } from '@offscreen/design-system';
import { useEffect, useRef, useState } from 'react';
import { authClient } from '../auth-client';

/** Signs out only after the server has revoked the session, then leaves the page. */
export function SignOutButton() {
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

  async function signOut() {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    restoreFocus.current = document.activeElement === buttonRef.current;
    setPending(true);
    setFailed(false);
    try {
      const result = await authClient.signOut();
      if (!result.error) {
        window.location.assign('/sign-in');
        return;
      }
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
        variant="outline"
        className="h-auto min-h-11 w-full whitespace-normal py-2 border-input"
        disabled={pending}
        onClick={() => void signOut()}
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
