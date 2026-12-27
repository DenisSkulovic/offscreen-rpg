import type { Tx } from '@offscreen/db';
import type { EditionRef } from '@offscreen/document-collections';
import { allowRead, chooseVersion } from '../reading/library-reading.rules.js';
import type { LibraryReadingService } from '../reading/library-reading.service.js';
import { chooseLibrary, refuse } from './library-tools.rules.js';
import type {
  LibraryDocumentReading,
  LibrarySearch,
  LibrarySnapshot,
  LibraryToolScope,
} from './library-tools.types.js';

const PAGE = 50;
const SEARCH_LIMIT = 20;

/** Answers the four tools of a Library, each call over one state of the Libraries of its scope. */
export class LibraryToolsService {
  constructor(
    private readonly documents: LibraryDocumentReading,
    private readonly search: LibrarySearch,
    private readonly reading: Pick<
      LibraryReadingService,
      'findDocument' | 'findEditionVersions'
    >,
    private readonly snapshot: LibrarySnapshot,
  ) {}

  /** The listing by path (LIB-20). */
  async listDocuments(
    scope: LibraryToolScope,
    input: {
      readonly library?: string | undefined;
      readonly prefix?: string | undefined;
      readonly cursor?: string | undefined;
    },
  ) {
    return await this.snapshot.inSnapshot(async (tx) => {
      const page = await this.documents.listDocumentsByPathAt(tx, {
        ref: this.requireLibrary(scope, input.library),
        limit: PAGE,
        authorize: allowRead,
        ...(input.prefix === undefined ? {} : { pathPrefix: input.prefix }),
        ...(input.cursor === undefined ? {} : { afterPath: input.cursor }),
      });
      if (page.kind !== 'ok') {
        return refuse('not-found');
      }
      return {
        entries: page.documents.map((d) => ({
          path: d.path,
          version: d.versionId,
        })),
        ...(page.nextAfterPath === undefined
          ? {}
          : { next: page.nextAfterPath }),
      };
    });
  }

  /** A document's text at the edition of the scope, or at an earlier version of it. */
  async readDocument(
    scope: LibraryToolScope,
    input: {
      readonly path: string;
      readonly library?: string | undefined;
      readonly version?: string | undefined;
    },
  ) {
    return await this.snapshot.inSnapshot(async (tx) => {
      const ref = this.requireLibrary(scope, input.library);
      const current = await this.requireDocument(tx, ref, input.path);
      const chosen =
        input.version === undefined
          ? undefined
          : (chooseVersion(
              await this.requireVersions(tx, ref, current.documentId),
              input.version,
            ) ?? refuse('not-found'));
      const read = await this.documents.readDocumentAt(tx, {
        ref:
          chosen === undefined
            ? ref
            : { collectionId: ref.collectionId, edition: chosen.fromEdition },
        documentId: current.documentId,
        versionId: chosen?.versionId ?? current.versionId,
        authorize: allowRead,
      });
      return read.kind === 'ok'
        ? { path: read.path, version: read.versionId, text: read.text }
        : refuse('not-found');
    });
  }

  async searchDocuments(
    scope: LibraryToolScope,
    input: { readonly query: string; readonly library?: string | undefined },
  ) {
    return await this.snapshot.inSnapshot(async (tx) => {
      const ref = this.requireLibrary(scope, input.library);
      const result = await this.search.searchDocumentsAt(tx, ref, {
        query: input.query,
        mode: 'content',
        limit: SEARCH_LIMIT,
      });
      if (result.kind !== 'ok') {
        return refuse(result.kind);
      }
      return {
        matches: result.items.map((item) => ({
          path: item.path,
          version: item.versionId,
          line: item.line,
          excerpt: item.excerpt ?? '',
        })),
        ...(result.incomplete === true ? { incomplete: true as const } : {}),
      };
    });
  }

  /** The versions of a document up to the edition of the scope, oldest first. */
  async readVersions(
    scope: LibraryToolScope,
    input: { readonly path: string; readonly library?: string | undefined },
  ) {
    return await this.snapshot.inSnapshot(async (tx) => {
      const ref = this.requireLibrary(scope, input.library);
      const current = await this.requireDocument(tx, ref, input.path);
      const versions = await this.requireVersions(tx, ref, current.documentId);
      return {
        versions: versions.map((v) => ({
          version: v.versionId,
          fromEdition: v.fromEdition,
          path: v.path,
          title: v.title,
        })),
      };
    });
  }

  private requireLibrary(
    scope: LibraryToolScope,
    library?: string,
  ): EditionRef {
    return chooseLibrary(scope, library) ?? refuse('unknown-library');
  }

  /** The document at an exact path as of the edition, or a refusal. */
  private async requireDocument(tx: Tx, ref: EditionRef, path: string) {
    return (
      (await this.reading.findDocument(tx, ref, path)) ?? refuse('not-found')
    );
  }

  private async requireVersions(tx: Tx, ref: EditionRef, documentId: string) {
    return (
      (await this.reading.findEditionVersions(tx, ref, documentId)) ??
      refuse('not-found')
    );
  }
}
