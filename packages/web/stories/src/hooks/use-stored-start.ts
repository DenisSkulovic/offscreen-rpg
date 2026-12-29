'use client';

import { useSyncExternalStore } from 'react';
import {
  parseStoredStart,
  readRawStart,
  subscribeToStartRecord,
} from '../start-record';
import type { StoredStart } from '../start.types';

/** This account's unresolved start, as it is written and removed. */
export function useStoredStart(accountTag: string): StoredStart {
  const raw = useSyncExternalStore(
    subscribeToStartRecord,
    () => readRawStart(accountTag),
    () => null,
  );
  return parseStoredStart(raw);
}
