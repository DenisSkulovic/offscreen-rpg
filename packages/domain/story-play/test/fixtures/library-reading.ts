// Fakes of the Library's documents and passages, for the specs of both Library services.
import type { LibraryService } from '../../src/library/library.service.js';
import type { LibraryReading } from '../../src/library/library.types.js';

/** A version of a document: what the edition it began at wrote. */
interface Version {
  readonly id: string;
  readonly path: string;
  readonly from: number;
  /** Null when the version is a removal; undefined when its text cannot be read. */
  readonly text?: string | null;
}

export const OWN = 'own-library';

export const LORE = 'lore-library';

export const STORY = 'story';

const gone = { kind: 'not_available' } as const;

export const settled = <T>(value: T) => Promise.resolve(value);

/** Two documents edited over three editions, a secret one, and one with no class. */
const LIBRARIES: Readonly<Record<string, readonly Version[]>> = {
  [OWN]: [
    { id: 'bell', path: 'notes/bell.md', from: 0, text: 'A bell.' },
    { id: 'bell', path: 'notes/bell.md', from: 2, text: '\nIt rings.\nTwice.' },
    { id: 'map', path: 'places/map.md', from: 1, text: 'The harbor.' },
    { id: 'map', path: 'places/map.md', from: 3, text: null },
    { id: 'secret', path: 'plan.md', from: 1, text: 'The twist.' },
    { id: 'unclassed', path: 'stray.md', from: 1, text: 'Unclassed.' },
    { id: 'torn', path: 'torn.md', from: 3 },
  ],
  [LORE]: [{ id: 'tides', path: 'tides.md', from: 0, text: 'Low at noon.' }],
};

const versionIdOf = ({ id, from }: Version) => `${id}@${String(from)}`;

/** The document's version live at the edition. */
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

/** Pages of `size` documents, so that every read has to follow them. */
const pageOf = (documents: readonly Version[], after: string | undefined) => {
  const left = documents.filter(
    ({ path }) => after === undefined || path > after,
  );
  const page = left.slice(0, 2);
  const last = page.at(-1);
  return {
    kind: 'ok' as const,
    documents: page.map(summaryOf),
    ...(left.length > page.length && last && { nextAfterPath: last.path }),
  };
};

export const reading: LibraryReading = {
  listDocumentsAt: (_tx, { ref, afterPath, maskedDocumentIds }) =>
    settled(
      ref.collectionId in LIBRARIES
        ? pageOf(
            liveAt(ref.collectionId, ref.edition).filter(
              ({ id }) => !new Set(maskedDocumentIds).has(id),
            ),
            afterPath,
          )
        : gone,
    ),
  listDocumentsByPathAt: (_tx, { ref, path, pathPrefix = '', afterPath }) =>
    settled(
      ref.collectionId in LIBRARIES
        ? pageOf(
            liveAt(ref.collectionId, ref.edition).filter(
              (d) =>
                d.path.startsWith(pathPrefix) &&
                (path === undefined || d.path === path),
            ),
            afterPath,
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
  readDocumentHistory: (_tx, ref, documentId, options) => {
    const { beforeEdition, maskedDocumentIds } = options;
    const all = (LIBRARIES[ref.collectionId] ?? []).filter(
      ({ id }) => id === documentId && !new Set(maskedDocumentIds).has(id),
    );
    const versions = all.filter(
      ({ from, text }) =>
        text !== null &&
        from <= ref.edition &&
        from < (beforeEdition ?? Infinity),
    );
    const newest = versions.at(-1);
    return settled(
      newest === undefined && beforeEdition === undefined
        ? gone
        : {
            kind: 'ok',
            versions: newest
              ? [
                  {
                    documentId,
                    versionId: versionIdOf(newest),
                    fromEdition: newest.from,
                    toEdition: all[all.indexOf(newest) + 1]?.from ?? null,
                    path: newest.path,
                    title: newest.id,
                  },
                ]
              : [],
            ...(newest &&
              versions.length > 1 && { nextBeforeEdition: newest.from }),
          },
    );
  },
  readEditionChanges: (_tx, { collectionId, edition }) =>
    settled(
      collectionId in LIBRARIES && edition > 0
        ? {
            kind: 'ok',
            changes: [
              {
                documentId: 'map',
                before: { versionId: 'map@1', path: 'places/map.md' },
                after: null,
              },
            ],
          }
        : gone,
    ),
};

const EDITIONS: Readonly<Record<number, number | null>> = { 1: 1, 2: 2, 3: 3 };

export const records: ConstructorParameters<typeof LibraryService>[1] = {
  findPassage: (_tx, storyId, number) => {
    const libraryEdition = EDITIONS[number];
    return settled(
      libraryEdition === undefined
        ? undefined
        : {
            storyId,
            number,
            title: 'A passage',
            textId: 'text',
            options: [],
            profileRevision: 1,
            libraryEdition,
            atHand: number === 3 ? ['torn.md'] : ['notes/bell.md', 'gone.md'],
            stepId: 'step',
            publishedAt: '2026-06-01T12:00:00Z',
          },
    );
  },
  listPassageEditions: () =>
    settled(
      Object.entries(EDITIONS).map(([number, edition]) => ({
        number: Number(number),
        edition,
      })),
    ),
};

export const classes: ConstructorParameters<typeof LibraryService>[2] = {
  listOrdinary: (_tx, _library, ids) =>
    settled(new Set(ids.filter((id) => id === 'bell' || id === 'map'))),
  listSpoilers: () => settled(['secret']),
};
