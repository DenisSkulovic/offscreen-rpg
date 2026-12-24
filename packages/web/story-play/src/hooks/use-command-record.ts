'use client';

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
import { resolvedBy } from '../command-resolution';
import type { StorySnapshot } from '../queries';

/** The tab's record of this story's command; cleared once a read shows it resolved. */
export function useCommandRecord(
  ownerTag: string,
  storyId: string,
  story: StorySnapshot | undefined,
): StoredCommand {
  const key = commandRecordKey(ownerTag, storyId);
  const raw = useSyncExternalStore(
    subscribeCommandRecord,
    () => readRawCommandRecord(key),
    () => null,
  );
  const stored = parseCommandRecord(raw);

  const hasOutcome = typeof stored === 'object' && resolvedBy(story, stored);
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
