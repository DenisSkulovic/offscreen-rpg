'use client';

import { useEffect } from 'react';

/** One entry for each mounted warning, which leaves with its own component. */
const warnings = new Set<{ message: string }>();

/** Asks before the page is closed or reloaded; `null` while nothing would be lost (DS-56). */
export function useLeaveWarning(message: string | null) {
  useEffect(() => {
    if (message === null) {
      return;
    }
    const warning = { message };
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    warnings.add(warning);
    window.addEventListener('beforeunload', warn);
    return () => {
      warnings.delete(warning);
      window.removeEventListener('beforeunload', warn);
    };
  }, [message]);
}

/** For a link's `onNavigate`: the link is not followed when the answer is no (DS-56). */
export function askBeforeLeaving(event: Pick<Event, 'preventDefault'>) {
  const messages = new Set([...warnings].map(({ message }) => message));
  if (messages.size > 0 && !window.confirm([...messages].join('\n'))) {
    event.preventDefault();
  }
}
