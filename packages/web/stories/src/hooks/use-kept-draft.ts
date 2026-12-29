'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { EMPTY_DRAFT } from '../start-request';
import type { StartDraft } from '../start.types';
import { keepDraft, readTypedText } from '../typed-text';
import { flushTypedText } from '../typed-text-store';

const subscribeToNothing = () => () => undefined;

/** What the form holds, kept in the tab for this account and found there again (STW-99, STW-100). */
export function useKeptDraft(accountTag: string) {
  // Not on the server, nor as React takes its markup over: only the tab knows what it holds.
  const isInBrowser = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const [found, setFound] = useState<StartDraft | null>(null);
  const [changed, setChanged] = useState<StartDraft | null>(null);
  // Set while rendering, which React allows for a component's own state: it is read once.
  if (isInBrowser && found === null) {
    setFound({ ...EMPTY_DRAFT, ...readTypedText(accountTag) });
  }
  const draft = changed ?? found ?? EMPTY_DRAFT;

  useEffect(() => {
    if (changed !== null) {
      keepDraft(accountTag, changed);
    }
  }, [accountTag, changed]);

  useEffect(() => {
    const flushWhenHidden = () => {
      if (document.visibilityState === 'hidden') {
        flushTypedText();
      }
    };
    window.addEventListener('pagehide', flushTypedText);
    document.addEventListener('visibilitychange', flushWhenHidden);
    return () => {
      window.removeEventListener('pagehide', flushTypedText);
      document.removeEventListener('visibilitychange', flushWhenHidden);
      flushTypedText();
    };
  }, []);

  return {
    draft,
    change: (patch: Partial<StartDraft>) => {
      setChanged((held) => ({ ...(held ?? draft), ...patch }));
    },
  };
}
