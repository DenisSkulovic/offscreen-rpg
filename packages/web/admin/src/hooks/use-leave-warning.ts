'use client';

import { useEffect } from 'react';

/** Leaving the page asks for confirmation while a change is sending or unconfirmed. */
export function useLeaveWarning(locked: boolean) {
  useEffect(() => {
    if (!locked) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
    };
  }, [locked]);
}
