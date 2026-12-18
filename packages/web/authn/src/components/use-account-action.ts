'use client';
import { type RefObject, useEffect, useRef, useState } from 'react';

/**
 * One sign-in or sign-out attempt at a time. `run` resolves true when the browser is leaving the
 * page and false when the attempt failed and may be retried.
 */
export function useAccountAction(run: () => Promise<boolean>) {
  const inFlightRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const claimFocus = useFocusReturn(buttonRef, failed && !pending);

  async function attempt() {
    if (inFlightRef.current) {
      return;
    }
    inFlightRef.current = true;
    claimFocus();
    setPending(true);
    setFailed(false);
    const leaving = await run().catch(() => false);
    if (leaving) {
      return;
    }
    setFailed(true);
    setPending(false);
    inFlightRef.current = false;
  }

  return {
    buttonRef,
    pending,
    failed,
    start: () => {
      // `attempt` settles every outcome itself; nothing is left to handle here.
      attempt().catch(() => undefined);
    },
  };
}

/**
 * After a failed attempt (`returning`), focus goes back to the button, but only if the attempt
 * began with focus on it (`claim`) and nothing else has claimed focus since.
 */
function useFocusReturn(
  buttonRef: RefObject<HTMLButtonElement | null>,
  returning: boolean,
): () => void {
  const ownedRef = useRef(false);

  useEffect(() => {
    const release = () => {
      ownedRef.current = false;
    };
    const onFocusIn = (event: FocusEvent) => {
      if (event.target !== buttonRef.current && !isFree(event.target)) {
        release();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!(
        event.target instanceof Node &&
        buttonRef.current?.contains(event.target)
      )) {
        release();
      }
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('blur', release);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('blur', release);
    };
  }, [buttonRef]);

  useEffect(() => {
    if (!returning || !ownedRef.current) {
      return;
    }
    ownedRef.current = false;
    const button = buttonRef.current;
    if (
      button?.isConnected &&
      !button.disabled &&
      isFree(document.activeElement) &&
      document.hasFocus()
    ) {
      button.focus();
    }
  }, [returning, buttonRef]);

  return () => {
    ownedRef.current = document.activeElement === buttonRef.current;
  };
}

/** Focus is on nothing in particular. */
function isFree(target: EventTarget | null): boolean {
  return (
    target === null ||
    target === document.body ||
    target === document.documentElement
  );
}
