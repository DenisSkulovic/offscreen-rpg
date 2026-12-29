/*
 * The one entry in `sessionStorage` that holds what was typed on New Story, under the account tag
 * of its writer (STW-99). It knows no more of the entry than that tag, so that what every page
 * needs of it stays small.
 */
const KEY = 'offscreen.typed';
/** Begins the key of every record of a start (`start-record.ts`). */
export const START_RECORDS = 'offscreen.start.';
/** How long after the last change the entry is written. */
const WRITE_DELAY_MS = 500;

export type TypedEntry = Readonly<Record<string, unknown>> & {
  writer: string;
};

/** What is not yet written; `'remove'` takes the entry away. */
let pending: TypedEntry | 'remove' | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Writes what is pending now. A tab that cannot keep it goes on without (STW-103). */
export function flushTypedText() {
  clearTimeout(timer);
  if (pending === null) {
    return;
  }
  try {
    if (pending === 'remove') {
      window.sessionStorage.removeItem(KEY);
    } else {
      window.sessionStorage.setItem(KEY, JSON.stringify(pending));
    }
  } catch {
    return;
  }
  pending = null;
}

/** Written a moment after the last change, so that typing never waits for storage. */
export function keepTypedText(entry: TypedEntry | 'remove') {
  pending = entry;
  clearTimeout(timer);
  timer = setTimeout(flushTypedText, WRITE_DELAY_MS);
}

/** Writes what is pending first: a form may come before the one it replaces has left. */
export function readRawTypedText(): string | null {
  flushTypedText();
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Whether the entry is that of this account; one that names no writer is nobody's. */
function isTypedBy(raw: string | null, accountTag: string): boolean {
  try {
    const entry: unknown = JSON.parse(raw ?? '');
    return (
      typeof entry === 'object' &&
      entry !== null &&
      'writer' in entry &&
      entry.writer === accountTag
    );
  } catch {
    return false;
  }
}

export function removeTypedText() {
  clearTimeout(timer);
  pending = null;
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // A tab that refuses storage holds no entry.
  }
}

/** Removes every record of a start but the one under `kept`. */
function removeStartRecords(kept?: string) {
  try {
    Object.keys(window.sessionStorage)
      .filter((key) => key.startsWith(START_RECORDS) && key !== kept)
      .forEach((key) => {
        window.sessionStorage.removeItem(key);
      });
  } catch {
    // A tab that refuses storage holds no record.
  }
}

/**
 * For a sign-out on purpose: the next person at this computer finds nothing, neither the entry
 * nor a record of a start (STW-102).
 */
export function forgetTypedText() {
  removeTypedText();
  removeStartRecords();
}

/** Removes what any other account left in this tab, its records of starts too (STW-101). */
export function removeOfOtherAccounts(accountTag: string) {
  if (!isTypedBy(readRawTypedText(), accountTag)) {
    removeTypedText();
  }
  removeStartRecords(`${START_RECORDS}${accountTag}`);
}

/** Says that the text is kept, never what it is (STW-105). */
export function describeKeptText(accountTag: string): string | null {
  const raw = readRawTypedText();
  // One still pending could not be written, so the tab does not keep what was last typed.
  return pending === null && isTypedBy(raw, accountTag)
    ? 'What you wrote is kept in this tab for your account.'
    : null;
}
