import type { Tx } from '@offscreen/db';
import type { EditionRef } from '@offscreen/document-collections';
import type { StoryAccessService } from '../story/story-access.service.js';
import { refuse } from '../tools/tool-refusal.rules.js';
import {
  allowRead,
  chooseLibrary,
  chooseVersion,
  cutExcerpt,
} from './library.rules.js';
import type { LibraryService } from './library.service.js';
import type {
  LibraryReading,
  LibraryScope,
  LibrarySearch,
} from './library.types.js';

const PAGE = 50;
const SEARCH_LIMIT = 20;

/** The reads of a story's Libraries the Storyteller's tools ask for, as of the step's base. */
export class StorytellerLibraryService {
  constructor(
    private readonly reading: LibraryReading,
    private readonly search: LibrarySearch,
    private readonly library: Pick<
      LibraryService,
      'findDocument' | 'findEditionVersions'
    >,
    private readonly access: Pick<StoryAccessService, 'inSnapshot'>,
  ) {}

  /** The Storyteller's listing by path, spoiler documents included (SP-55). */
  async listDocuments(
    scope: LibraryScope,
    input: {
      readonly library?: string | undefined;
      readonly prefix?: string | undefined;
      readonly cursor?: string | undefined;
    },
  ) {
    return await this.access.inSnapshot(async (tx) => {
      const page = await this.reading.listDocumentsByPathAt(tx, {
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

  /** A document's text at the step's base, or at an earlier version of it. */
  async readDocument(
    scope: LibraryScope,
    input: {
      readonly path: string;
      readonly library?: string | undefined;
      readonly version?: string | undefined;
    },
  ) {
    return await this.access.inSnapshot(async (tx) => {
      const ref = this.requireLibrary(scope, input.library);
      const current = await this.requireDocument(tx, ref, input.path);
      const chosen =
        input.version === undefined
          ? undefined
          : (chooseVersion(
              await this.requireStorytellerVersions(
                tx,
                ref,
                current.documentId,
              ),
              input.version,
            ) ?? refuse('not-found'));
      const read = await this.reading.readDocumentAt(tx, {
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
    scope: LibraryScope,
    input: { readonly query: string; readonly library?: string | undefined },
  ) {
    return await this.access.inSnapshot(async (tx) => {
      const ref = this.requireLibrary(scope, input.library);
      const result = await this.search.searchDocumentsAt(tx, ref, {
        query: input.query,
        mode: 'content',
        limit: SEARCH_LIMIT,
      });
      if (result.kind !== 'ok') {
        return refuse(result.kind);
      }
      const matches = [];
      for (const item of result.items) {
        matches.push(await this.describeMatch(tx, ref, item));
      }
      return {
        matches,
        ...(result.incomplete === true ? { incomplete: true as const } : {}),
      };
    });
  }

  /** The versions of a document up to the step's base, oldest first. */
  async readVersions(
    scope: LibraryScope,
    input: { readonly path: string; readonly library?: string | undefined },
  ) {
    return await this.access.inSnapshot(async (tx) => {
      const ref = this.requireLibrary(scope, input.library);
      const current = await this.requireDocument(tx, ref, input.path);
      const versions = await this.requireStorytellerVersions(
        tx,
        ref,
        current.documentId,
      );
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

  private requireLibrary(scope: LibraryScope, library?: string): EditionRef {
    return chooseLibrary(scope, library) ?? refuse('unknown-library');
  }

  /** The document at an exact path as of the edition, or a refusal. */
  private async requireDocument(tx: Tx, ref: EditionRef, path: string) {
    return (
      (await this.library.findDocument(tx, ref, path)) ?? refuse('not-found')
    );
  }

  private async requireStorytellerVersions(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
  ) {
    return (
      (await this.library.findEditionVersions(tx, ref, documentId)) ??
      refuse('not-found')
    );
  }

  private async describeMatch(
    tx: Tx,
    ref: EditionRef,
    item: {
      readonly documentId: string;
      readonly versionId: string;
      readonly path: string;
      readonly line: number | null;
    },
  ) {
    const read = await this.reading.readDocumentAt(tx, {
      ref,
      documentId: item.documentId,
      versionId: item.versionId,
      authorize: allowRead,
    });
    return {
      path: item.path,
      version: item.versionId,
      line: item.line,
      excerpt: read.kind === 'ok' ? cutExcerpt(read.text, item.line) : '',
    };
  }
}
