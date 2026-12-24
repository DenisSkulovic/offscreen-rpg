'use client';

import type { StoryView } from '@offscreen/story-play/schemas';
import { useEffect, useSyncExternalStore } from 'react';
import {
  clearCommandRecord,
  commandRecordKey,
  forgetOtherSessions,
  parseCommandRecord,
  readRawCommandRecord,
  type StoredCommand,
  subscribeCommandRecord,
} from '../command-record';
import { isResolved } from '../command-resolution';

/** The tab's record of this story's command; cleared once the view shows it resolved. */
export function useCommandRecord(
  ownerTag: string,
  storyId: string,
  view: StoryView | undefined,
): StoredCommand {
  const key = commandRecordKey(ownerTag, storyId);
  const raw = useSyncExternalStore(
    subscribeCommandRecord,
    () => readRawCommandRecord(key),
    () => null,
  );
  const stored = parseCommandRecord(raw);

  const hasOutcome =
    typeof stored === 'object' &&
    view !== undefined &&
    isResolved(view, stored);
  useEffect(() => {
    if (hasOutcome) {
      clearCommandRecord(key);
    }
  }, [hasOutcome, key]);

  useEffect(() => {
    forgetOtherSessions(ownerTag);
  }, [ownerTag]);

  return stored;
}
