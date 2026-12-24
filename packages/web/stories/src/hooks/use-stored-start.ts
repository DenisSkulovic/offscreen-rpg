'use client';

import { useSyncExternalStore } from 'react';
import {
  parseStoredStart,
  readRawStart,
  subscribeToStartRecord,
} from '../start-record';
import type { StoredStart } from '../start.types';

/** This session's unresolved start, as it is written and removed. */
export function useStoredStart(ownerTag: string): StoredStart {
  const raw = useSyncExternalStore(
    subscribeToStartRecord,
    () => readRawStart(ownerTag),
    () => null,
  );
  return parseStoredStart(raw);
}
