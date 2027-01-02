import type { EditionChange } from '@offscreen/document-collections';
import type {
  PublishedChange,
  PublishedChanges,
} from './library-reading.types.js';

/** Every code that the tools refuse a read with (LIB-26). It loads nothing of Agents (LIB-29). */
export const LIBRARY_REFUSAL_CODES = [
  'not-found',
  'not_available',
  'unknown-library',
  'invalid_query',
  'invalid_cursor',
] as const;
export type LibraryRefusalCode = (typeof LIBRARY_REFUSAL_CODES)[number];

/** The version a read asks for in a history, newest first: the newest when it names none. */
export function chooseVersion<V extends { readonly versionId: string }>(
  versions: readonly V[],
  versionId?: string,
): V | undefined {
  return versionId === undefined
    ? versions[0]
    : versions.find((v) => v.versionId === versionId);
}

/** Whether a version that began at or before the edition had not ended by it. */
export function isLiveAt(
  version: { readonly toEdition: number | null },
  edition: number,
): boolean {
  return version.toEdition === null || version.toEdition > edition;
}

function toChangeKind(change: EditionChange): PublishedChange['kind'] {
  if (change.before === null) {
    return 'added';
  }
  return change.after === null ? 'removed' : 'replaced';
}

/** A page of an edition's changes, given one change past the page where more remain (LIB-13). */
export function toPublishedChanges(
  changes: readonly EditionChange[],
  size: number,
): PublishedChanges {
  const page = changes.slice(0, size);
  const items = page.map((c) => ({
    documentId: c.documentId,
    kind: toChangeKind(c),
    before: c.before?.path ?? null,
    after: c.after?.path ?? null,
  }));
  const last = page.at(-1);
  return changes.length > size && last !== undefined
    ? { items, next: last.documentId }
    : { items };
}

/** Document Collections' authorization of a read the caller has already authorized. */
export const allowRead = (): Promise<void> => Promise.resolve();

/** The error of an edition that has to be there and is not (LIB-8, LIB-31). */
export function missingEdition(): Error {
  return new Error('the story Library edition is missing');
}
