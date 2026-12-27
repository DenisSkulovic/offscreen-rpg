// A fake of Document Collections' reads of an edition, over documents held in memory.
import type { LibraryReading } from '../../src/reading/library-reading.types.js';

/** A version of a document: what the edition it began at wrote. */
interface Version {
  readonly id: string;
  readonly path: string;
  readonly from: number;
  /** Null when the version is a removal; undefined when its text cannot be read. */
  readonly text?: string | null;
}

export const OWN = 'own-library';

const MANY = 'many-documents';

const gone = { kind: 'not_available' } as const;

const settled = <T>(value: T) => Promise.resolve(value);

const numbered = Array.from({ length: 51 }, (_, n) => ({
  id: `d${String(100 + n)}`,
  path: `notes/${String(100 + n)}.md`,
  from: 1,
  text: 'A note.',
}));

/** `OWN` changes over three editions; `MANY` holds one document more than a page. */
const LIBRARIES: Readonly<Record<string, readonly Version[]>> = {
  [OWN]: [
    { id: 'bell', path: 'notes/bell.md', from: 0, text: 'A bell.' },
    { id: 'bell', path: 'notes/bell.md', from: 2, text: 'It rings.' },
    { id: 'map', path: 'places/map.md', from: 1, text: 'The harbor.' },
    { id: 'map', path: 'places/map.md', from: 3, text: null },
    { id: 'plan', path: 'plan.md', from: 1, text: 'The twist.' },
    { id: 'torn', path: 'torn.md', from: 3 },
  ],
  [MANY]: numbered,
  other: [{ id: 'tides', path: 'tides.md', from: 0, text: 'Low at noon.' }],
};

export const MANY_EDITION = { collectionId: MANY, edition: 1 };

export const own = (edition: number) => ({ collectionId: OWN, edition });

const versionIdOf = ({ id, from }: Version) => `${id}@${String(from)}`;

const liveAt = (library: string, edition: number) => {
  const live = new Map<string, Version>();
  for (const version of LIBRARIES[library] ?? []) {
    if (version.from <= edition) {
      live.set(version.id, version);
    }
  }
  return [...live.values()]
    .filter(({ text }) => text !== null)
    .sort((a, b) => (a.path < b.path ? -1 : 1));
};

const summaryOf = (version: Version) => ({
  documentId: version.id,
  versionId: versionIdOf(version),
  path: version.path,
  title: version.id,
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 1,
  digest: `digest of ${versionIdOf(version)}`,
});

const pageOf = (
  documents: readonly Version[],
  after: string | undefined,
  limit: number,
) => {
  const left = documents.filter(
    ({ path }) => after === undefined || path > after,
  );
  const page = left.slice(0, limit);
  const last = page.at(-1);
  return {
    kind: 'ok' as const,
    documents: page.map(summaryOf),
    ...(left.length > page.length && last && { nextAfterPath: last.path }),
  };
};

const changesOf = (library: string, edition: number) =>
  (LIBRARIES[library] ?? [])
    .filter(({ from }) => from === edition)
    .map((version) => {
      const before = liveAt(library, edition - 1).find(
        ({ id }) => id === version.id,
      );
      const side = (of: Version) => ({
        versionId: versionIdOf(of),
        path: of.path,
        title: of.id,
        digest: `digest of ${versionIdOf(of)}`,
      });
      return {
        documentId: version.id,
        before: before ? side(before) : null,
        after: version.text === null ? null : side(version),
      };
    })
    .sort((a, b) => (a.documentId < b.documentId ? -1 : 1));

export const reading: LibraryReading = {
  // Two documents a page where none is asked for, so that a read of all has to follow them.
  listDocumentsAt: (_tx, { ref, afterPath, limit = 2 }) =>
    settled(
      ref.collectionId in LIBRARIES
        ? pageOf(liveAt(ref.collectionId, ref.edition), afterPath, limit)
        : gone,
    ),
  listDocumentsByPathAt: (
    _tx,
    { ref, path, pathPrefix = '', afterPath, limit = 2 },
  ) =>
    settled(
      ref.collectionId in LIBRARIES
        ? pageOf(
            liveAt(ref.collectionId, ref.edition).filter(
              (d) =>
                d.path.startsWith(pathPrefix) &&
                (path === undefined || d.path === path),
            ),
            afterPath,
            limit,
          )
        : gone,
    ),
  readDocumentAt: (_tx, { ref, documentId, versionId }) => {
    const found = liveAt(ref.collectionId, ref.edition).find(
      (d) => d.id === documentId && versionIdOf(d) === versionId,
    );
    return settled(
      typeof found?.text === 'string'
        ? {
            kind: 'ok',
            ...summaryOf(found),
            text: found.text,
            utf16Length: found.text.length,
          }
        : gone,
    );
  },
  // Newest first, one version a page.
  readDocumentHistory: (_tx, ref, documentId, { beforeEdition }) => {
    const all = (LIBRARIES[ref.collectionId] ?? []).filter(
      ({ id }) => id === documentId,
    );
    const versions = all.filter(
      ({ from, text }) =>
        text !== null &&
        from <= ref.edition &&
        from < (beforeEdition ?? Infinity),
    );
    const newest = versions.at(-1);
    if (newest === undefined) {
      return settled(gone);
    }
    return settled({
      kind: 'ok',
      versions: [
        {
          documentId,
          versionId: versionIdOf(newest),
          fromEdition: newest.from,
          toEdition: all[all.indexOf(newest) + 1]?.from ?? null,
          path: newest.path,
          title: newest.id,
        },
      ],
      ...(versions.length > 1 && { nextBeforeEdition: newest.from }),
    });
  },
  readEditionChanges: (_tx, ref, { afterDocumentId = '', limit }) =>
    settled(
      ref.collectionId in LIBRARIES && ref.edition > 0
        ? {
            kind: 'ok',
            changes: changesOf(ref.collectionId, ref.edition)
              .filter(({ documentId }) => documentId > afterDocumentId)
              .slice(0, limit),
          }
        : gone,
    ),
};
