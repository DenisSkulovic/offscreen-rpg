import type { Tx } from '@offscreen/db';
import type { EditionRef } from '@offscreen/document-collections';
import { allowRead } from '../reading/library-reading.rules.js';
import type { LibraryReadingService } from '../reading/library-reading.service.js';
import {
  beforeEditionOf,
  chooseLibrary,
  fitAnswer,
  refuse,
} from './library-tools.rules.js';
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
      'findDocument' | 'readVersion' | 'readBegunVersion' | 'listVersions'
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
      const listed = page.documents.map((d) => ({ path: d.path }));
      return fitAnswer(listed, (entries) => {
        const last = entries.at(-1);
        const more =
          entries.length < listed.length || page.nextAfterPath !== undefined;
        return { entries, ...(more && last && { next: last.path }) };
      });
    });
  }

  /** A document's text at the edition of the scope, or as of the version that began at an edition. */
  async readDocument(
    scope: LibraryToolScope,
    input: {
      readonly path: string;
      readonly library?: string | undefined;
      readonly fromEdition?: number | undefined;
    },
  ) {
    return await this.snapshot.inSnapshot(async (tx) => {
      const ref = this.requireLibrary(scope, input.library);
      const { documentId } = await this.requireDocument(tx, ref, input.path);
      const read =
        (input.fromEdition === undefined
          ? await this.reading.readVersion(tx, ref, documentId)
          : await this.reading.readBegunVersion(
              tx,
              ref,
              documentId,
              input.fromEdition,
            )) ?? refuse('not-found');
      return { path: read.path, text: read.text };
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
      const found = result.items.map((item) => ({
        path: item.path,
        line: item.line,
        excerpt: item.excerpt ?? '',
      }));
      return fitAnswer(found, (matches) => ({
        matches,
        ...(result.incomplete === true || matches.length < found.length
          ? { incomplete: true as const }
          : {}),
      }));
    });
  }

  /** A page of a document's versions up to the edition of the scope, newest first (LIB-22). */
  async readVersions(
    scope: LibraryToolScope,
    input: {
      readonly path: string;
      readonly library?: string | undefined;
      readonly cursor?: string | undefined;
    },
  ) {
    return await this.snapshot.inSnapshot(async (tx) => {
      const ref = this.requireLibrary(scope, input.library);
      const beforeEdition = beforeEditionOf(input.cursor);
      const current = await this.requireDocument(tx, ref, input.path);
      const page =
        (await this.reading.listVersions(tx, ref, current.documentId, {
          beforeEdition,
          limit: PAGE,
        })) ?? refuse('not-found');
      const listed = page.versions.map((v) => ({
        fromEdition: v.fromEdition,
        path: v.path,
        title: v.title,
      }));
      return fitAnswer(listed, (versions) => {
        const last = versions.at(-1);
        const more =
          versions.length < listed.length ||
          page.nextBeforeEdition !== undefined;
        return {
          versions,
          ...(more && last && { next: String(last.fromEdition) }),
        };
      });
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
}
