'use client';

import { useEffect } from 'react';

/** The changes in doubt on the page: a limit and a freeze can be so at once. */
let inDoubt = 0;

/** Whether a link may leave the page: asks first while a change is in doubt (ADW-23). */
export const mayLeave = () =>
  inDoubt === 0 ||
  window.confirm(
    'A change is not confirmed yet. Leaving this page drops its retry. Leave anyway?',
  );

/** Leaving the page asks for confirmation while a change is sending or unconfirmed. */
export function useLeaveWarning(locked: boolean) {
  useEffect(() => {
    if (!locked) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    inDoubt += 1;
    window.addEventListener('beforeunload', warn);
    return () => {
      inDoubt -= 1;
      window.removeEventListener('beforeunload', warn);
    };
  }, [locked]);
}
