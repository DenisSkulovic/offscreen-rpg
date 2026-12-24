'use client';

import { useEffect } from 'react';

/** The browser asks for confirmation before the page is closed or reloaded with unsaved text (STW-52). */
export function useLeaveWarning(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
    };
  }, [unsaved]);
}
