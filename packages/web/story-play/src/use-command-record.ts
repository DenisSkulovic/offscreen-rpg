'use client';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  clearPointer,
  parseStored,
  readRaw,
  subscribe,
} from './command-record';
import { isResolved } from './command-resolution';
import type { StoryView } from '@offscreen/story-play/schemas';

/** The tab's record under this key; cleared once the view shows it resolved. */
export function useCommandRecord(key: string, view: StoryView | undefined) {
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(key),
    () => null,
  );
  const stored = useMemo(() => parseStored(raw), [raw]);
  const pointer = typeof stored === 'string' ? null : stored;

  const resolvedNow = pointer && view ? isResolved(view, pointer) : false;
  useEffect(() => {
    if (resolvedNow) {
      clearPointer(key);
    }
  }, [resolvedNow, key]);

  return {
    pointer,
    unreadable: stored === 'unreadable',
    /** A record is kept, readable or not. */
    kept: stored !== 'absent',
  };
}
