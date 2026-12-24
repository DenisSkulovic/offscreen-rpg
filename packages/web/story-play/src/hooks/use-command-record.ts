'use client';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  clearCommandRecord,
  parseCommandRecord,
  readRawCommandRecord,
  subscribeCommandRecord,
} from '../command-record';
import { isResolved } from '../command-resolution';
import type { StoryView } from '@offscreen/story-play/schemas';

/** The tab's record under this key; cleared once the view shows it resolved. */
export function useCommandRecord(key: string, view: StoryView | undefined) {
  const raw = useSyncExternalStore(
    subscribeCommandRecord,
    () => readRawCommandRecord(key),
    () => null,
  );
  const stored = useMemo(() => parseCommandRecord(raw), [raw]);
  const record = typeof stored === 'string' ? null : stored;

  const resolvedNow = record && view ? isResolved(view, record) : false;
  useEffect(() => {
    if (resolvedNow) {
      clearCommandRecord(key);
    }
  }, [resolvedNow, key]);

  return {
    record,
    unreadable: stored === 'unreadable',
    /** A record is kept, readable or not. */
    kept: stored !== 'absent',
  };
}
