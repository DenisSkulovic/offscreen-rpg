import type {
  EditionChange,
  EditionRef,
} from '@offscreen/document-collections';
import type {
  LibraryScope,
  LibraryVersion,
  PublishedChange,
  PublishedChanges,
} from './library.types.js';

const EXCERPT_UNITS = 200;

/** The Library a call names: the story's own, or a reference by collection id or alias; none is unknown. */
export function chooseLibrary(
  scope: LibraryScope,
  library?: string,
): EditionRef | undefined {
  if (library === undefined || library === scope.own.collectionId) {
    return scope.own;
  }
  return scope.references.find(
    (r) => r.collectionId === library || r.alias === library,
  );
}

/** The version a call asks for in a history, oldest first: the latest when it names none. */
export function chooseVersion<V extends { readonly versionId: string }>(
  versions: readonly V[],
  versionId?: string,
): V | undefined {
  return versionId === undefined
    ? versions.at(-1)
    : versions.find((v) => v.versionId === versionId);
}

/** Whether a version that began at or before the edition had not ended by it. */
export function isLiveAt(
  version: { readonly toEdition: number | null },
  edition: number,
): boolean {
  return version.toEdition === null || version.toEdition > edition;
}

/** The matching line (or the first line of a lead) of a document, bounded. */
export function cutExcerpt(text: string, line: number | null): string {
  const lines = text.split('\n');
  const chosen =
    line === null ? lines.find((l) => l.trim() !== '') : lines[line - 1];
  return (chosen ?? '').slice(0, EXCERPT_UNITS);
}

/** Each version at the first passage published with it, or at 0 before the first passage (SP-96). */
export function placeVersions(
  versions: readonly {
    readonly versionId: string;
    readonly fromEdition: number;
  }[],
  passages: readonly {
    readonly number: number;
    readonly edition: number | null;
  }[],
): LibraryVersion[] {
  return versions.map((v) => ({
    versionId: v.versionId,
    passage:
      passages.find((p) => (p.edition ?? 0) >= v.fromEdition)?.number ?? 0,
  }));
}

function toChangeKind(change: EditionChange): PublishedChange['kind'] {
  if (change.before === null) {
    return 'added';
  }
  return change.after === null ? 'removed' : 'replaced';
}

/** A page of an edition's changes, given one change past the page where more remain (SP-147). */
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
