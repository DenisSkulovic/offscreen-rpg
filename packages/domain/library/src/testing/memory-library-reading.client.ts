import type { LibraryReading } from '../reading/library-reading.types.js';

/** A version of a document: what the edition it began at wrote. */
interface Version {
  readonly id: string;
  readonly path: string;
  readonly from: number;
  /** Null when the version is a removal; undefined when its text cannot be read. */
  readonly text?: string | null;
  /** The document's id where the test names none. */
  readonly title?: string;
  /** `<id>@<from>` where the test names none. */
  readonly versionId?: string;
  /** `digest of <version id>` where the test names none. */
  readonly digest?: string;
}

/** The versions of each Library's documents, by collection id, in the order they were saved. */
type Libraries = Readonly<Record<string, readonly Version[]>>;

type Asked<Method extends keyof LibraryReading> = Parameters<
  LibraryReading[Method]
>;

type Answered<Method extends keyof LibraryReading> = ReturnType<
  LibraryReading[Method]
>;

/** How many documents a page holds where the caller asks no number. */
const UNASKED_PAGE = 2;

const gone = { kind: 'not_available' } as const;

/** The reads of an edition as Document Collections answers them, over documents held in memory. */
export class MemoryLibraryReading implements LibraryReading {
  constructor(
    private readonly libraries: Libraries,
    private readonly pageAtMost = Infinity,
  ) {}

  listDocumentsAt(
    ...[, request]: Asked<'listDocumentsAt'>
  ): Answered<'listDocumentsAt'> {
    const { ref, afterPath, limit } = request;
    return Promise.resolve(
      ref.collectionId in this.libraries
        ? this.pageOf(
            this.liveAt(ref.collectionId, ref.edition),
            afterPath,
            limit,
          )
        : gone,
    );
  }

  listDocumentsByPathAt(
    ...[, request]: Asked<'listDocumentsByPathAt'>
  ): Answered<'listDocumentsByPathAt'> {
    const { ref, path, pathPrefix = '', afterPath, limit } = request;
    if (!(ref.collectionId in this.libraries)) {
      return Promise.resolve(gone);
    }
    const named = this.liveAt(ref.collectionId, ref.edition).filter(
      (d) =>
        d.path.startsWith(pathPrefix) &&
        (path === undefined || d.path === path),
    );
    return Promise.resolve(this.pageOf(named, afterPath, limit));
  }

  readDocumentAt(
    ...[, request]: Asked<'readDocumentAt'>
  ): Answered<'readDocumentAt'> {
    const { ref, documentId, versionId } = request;
    const found = this.liveAt(ref.collectionId, ref.edition).find(
      (d) => d.id === documentId && this.versionIdOf(d) === versionId,
    );
    return Promise.resolve(
      typeof found?.text === 'string'
        ? {
            kind: 'ok' as const,
            ...this.summaryOf(found),
            text: found.text,
            utf16Length: found.text.length,
          }
        : gone,
    );
  }

  /** Newest first, one version a page where the caller asks no number. */
  readDocumentHistory(
    ...[, ref, documentId, options]: Asked<'readDocumentHistory'>
  ): Answered<'readDocumentHistory'> {
    const { beforeEdition, limit = 1 } = options;
    const all = (this.libraries[ref.collectionId] ?? []).filter(
      ({ id }) => id === documentId,
    );
    const versions = all.filter(
      ({ from, text }) =>
        text !== null &&
        from <= ref.edition &&
        from < (beforeEdition ?? Infinity),
    );
    if (versions.length === 0) {
      return Promise.resolve(
        beforeEdition === undefined
          ? gone
          : { kind: 'ok' as const, versions: [] },
      );
    }
    const page = versions.slice(-Math.min(limit, this.pageAtMost)).reverse();
    const oldest = page.at(-1);
    return Promise.resolve({
      kind: 'ok' as const,
      versions: page.map((version) => ({
        documentId,
        versionId: this.versionIdOf(version),
        fromEdition: version.from,
        toEdition: all[all.indexOf(version) + 1]?.from ?? null,
        path: version.path,
        title: version.title ?? version.id,
      })),
      ...(versions.length > page.length &&
        oldest && { nextBeforeEdition: oldest.from }),
    });
  }

  readEditionChanges(
    ...[, ref, { afterDocumentId = '', limit }]: Asked<'readEditionChanges'>
  ): Answered<'readEditionChanges'> {
    return Promise.resolve(
      ref.collectionId in this.libraries && ref.edition > 0
        ? {
            kind: 'ok' as const,
            changes: this.changesOf(ref.collectionId, ref.edition)
              .filter(({ documentId }) => documentId > afterDocumentId)
              .slice(0, limit),
          }
        : gone,
    );
  }

  /** Each document's version live at the edition, by path. */
  private liveAt(library: string, edition: number): Version[] {
    const live = new Map<string, Version>();
    for (const version of this.libraries[library] ?? []) {
      if (version.from <= edition) {
        live.set(version.id, version);
      }
    }
    return [...live.values()]
      .filter(({ text }) => text !== null)
      .sort((a, b) => (a.path < b.path ? -1 : 1));
  }

  private changesOf(library: string, edition: number) {
    return (this.libraries[library] ?? [])
      .filter(({ from }) => from === edition)
      .map((version) => {
        const before = this.liveAt(library, edition - 1).find(
          ({ id }) => id === version.id,
        );
        return {
          documentId: version.id,
          before: before ? this.sideOf(before) : null,
          after: version.text === null ? null : this.sideOf(version),
        };
      })
      .sort((a, b) => (a.documentId < b.documentId ? -1 : 1));
  }

  private pageOf(
    documents: readonly Version[],
    after: string | undefined,
    limit = UNASKED_PAGE,
  ) {
    const left = documents.filter(
      ({ path }) => after === undefined || path > after,
    );
    const page = left.slice(0, Math.min(limit, this.pageAtMost));
    const last = page.at(-1);
    return {
      kind: 'ok' as const,
      documents: page.map((version) => this.summaryOf(version)),
      ...(left.length > page.length && last && { nextAfterPath: last.path }),
    };
  }

  private summaryOf(version: Version) {
    return {
      documentId: version.id,
      ...this.sideOf(version),
      mediaType: 'text/markdown' as const,
      labels: [],
      utf8Bytes: 1,
    };
  }

  private sideOf(version: Version) {
    const versionId = this.versionIdOf(version);
    return {
      versionId,
      path: version.path,
      title: version.title ?? version.id,
      digest: version.digest ?? `digest of ${versionId}`,
    };
  }

  private versionIdOf({ id, from, versionId }: Version) {
    return versionId ?? `${id}@${String(from)}`;
  }
}
