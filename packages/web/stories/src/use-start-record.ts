'use client';
import { useMemo, useSyncExternalStore } from 'react';
import {
  parseStoredStart,
  readRawStart,
  subscribeToStartRecord,
} from './start-record';
import type { StartRecord, StoredStart } from './start.types';

export function useStoredStart(ownerTag: string): StoredStart {
  const raw = useSyncExternalStore(
    subscribeToStartRecord,
    () => readRawStart(ownerTag),
    () => null,
  );
  return useMemo(() => parseStoredStart(raw), [raw]);
}

export function useStartRecord(ownerTag: string): StartRecord | null {
  const stored = useStoredStart(ownerTag);
  return typeof stored === 'string' ? null : stored;
}
