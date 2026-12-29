import type { LibraryVersion } from './library.types.js';

/**
 * SP-372: whether a version is still there beside the current setup. One that ended by the setup's
 * edition was left of an earlier setup.
 */
export function isShown(
  { toEdition }: { readonly toEdition: number | null },
  setupEdition: number | undefined,
): boolean {
  return (
    setupEdition === undefined || toEdition === null || toEdition > setupEdition
  );
}

/**
 * Each version at the first passage published with it, or at 0 before the first passage (SP-307)
 * and when the current setup had it (SP-372).
 */
export function placeVersions(
  versions: readonly {
    readonly versionId: string;
    readonly fromEdition: number;
  }[],
  passages: readonly {
    readonly number: number;
    readonly edition: number | null;
  }[],
  setupEdition?: number,
): LibraryVersion[] {
  return versions.map((v) => ({
    versionId: v.versionId,
    passage:
      setupEdition !== undefined && v.fromEdition <= setupEdition
        ? 0
        : (passages.find((p) => (p.edition ?? 0) >= v.fromEdition)?.number ??
          0),
  }));
}
