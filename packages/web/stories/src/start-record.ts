import { startInputSchema } from '@offscreen/story-play/schemas';
import type { StartRecord, StartRequest, StoredStart } from './start.types';
import { forgetUsedText } from './typed-text';
import { START_RECORDS } from './typed-text-store';

/* `sessionStorage` is the store, so a reload sees the same unresolved start. */
const listeners = new Set<() => void>();
export function subscribeToStartRecord(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const emit = () => {
  listeners.forEach((listener) => {
    listener();
  });
};

/** The record belongs to the session incarnation that wrote it. */
const recordKey = (ownerTag: string) => `${START_RECORDS}${ownerTag}`;

/** `undefined`: storage could not be read, which says nothing about what it holds. */
export function readRawStart(ownerTag: string): string | null | undefined {
  try {
    return window.sessionStorage.getItem(recordKey(ownerTag));
  } catch {
    return undefined;
  }
}

export function parseStoredStart(raw: string | null | undefined): StoredStart {
  if (raw === null) {
    return 'absent';
  }
  try {
    return startInputSchema.parse(JSON.parse(raw ?? ''));
  } catch {
    return 'unreadable';
  }
}

export const storedStart = (ownerTag: string): StoredStart =>
  parseStoredStart(readRawStart(ownerTag));

/** Only once the start resolved: it was refused before admission or the server answered for it. */
export function clearStartRecord(ownerTag: string, clientKey: string) {
  const stored = storedStart(ownerTag);
  if (typeof stored === 'string' || stored.clientKey !== clientKey) {
    return;
  }
  try {
    window.sessionStorage.removeItem(recordKey(ownerTag));
  } catch {
    return;
  }
  emit();
}

/** The story was started: its record goes, and the text that started it (STW-102). */
export function resolveAccepted(ownerTag: string, clientKey: string) {
  const stored = storedStart(ownerTag);
  if (typeof stored !== 'string' && stored.clientKey === clientKey) {
    forgetUsedText(stored.prompt);
  }
  clearStartRecord(ownerTag, clientKey);
}

/** Written before the request; `false` when the tab cannot keep it. */
function writeRecord(ownerTag: string, record: StartRecord) {
  try {
    window.sessionStorage.setItem(recordKey(ownerTag), JSON.stringify(record));
  } catch {
    return false;
  }
  emit();
  return true;
}

/** A new start gets a client key and is recorded before it is sent; one sent again is the record. */
export function recordToSend(
  ownerTag: string,
  sent: StartRequest | StartRecord,
): StartRecord | null {
  if ('clientKey' in sent) {
    return sent;
  }
  const record = { clientKey: crypto.randomUUID(), ...sent };
  return writeRecord(ownerTag, record) ? record : null;
}
