import type { EditionRef } from '@offscreen/document-collections';
import type { LibraryScope, LibraryVersion } from './library.types.js';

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

/** Each version at the first passage published with it, or at 0 before the first passage (SP-307). */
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
