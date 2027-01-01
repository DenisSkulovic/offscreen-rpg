import type { Tx } from '@offscreen/db';
import type {
  DocumentHistoryVersion,
  EditionRef,
} from '@offscreen/document-collections';
import {
  allowRead,
  chooseVersion,
  isLiveAt,
  missingEdition,
  toPublishedChanges,
} from './library-reading.rules.js';
import type {
  LibraryDocumentPage,
  LibraryDocumentText,
  LibraryReading,
  LiveDocument,
  PublishedChanges,
} from './library-reading.types.js';

const PAGE = 50;

/** Reads a Library as it stood at an edition, in the caller's transaction. */
export class LibraryReadingService {
  constructor(private readonly reading: LibraryReading) {}

  /** A page of the edition's documents, by path, after the document the cursor names. */
  async listPage(
    tx: Tx,
    ref: EditionRef,
    cursor?: string,
  ): Promise<LibraryDocumentPage> {
    const afterPath =
      cursor === undefined
        ? undefined
        : await this.findListedPath(tx, ref, cursor);
    if (cursor !== undefined && afterPath === undefined) {
      return { kind: 'invalid_cursor' };
    }
    const page = await this.reading.listDocumentsAt(tx, {
      ref,
      ...(afterPath === undefined ? {} : { afterPath }),
      limit: PAGE,
      authorize: allowRead,
    });
    if (page.kind !== 'ok') {
      return { kind: 'not_available' };
    }
    const documents = page.documents.map((d) => ({
      documentId: d.documentId,
      path: d.path,
      versionId: d.versionId,
    }));
    const last = documents.at(-1);
    return page.nextAfterPath === undefined || last === undefined
      ? { kind: 'ok', documents }
      : { kind: 'ok', documents, next: last.documentId };
  }

  /** The live documents of the edition, by path. */
  async listLive(tx: Tx, ref: EditionRef): Promise<Map<string, LiveDocument>> {
    const live = new Map<string, LiveDocument>();
    let afterPath: string | undefined;
    do {
      const page = await this.reading.listDocumentsAt(tx, {
        ref,
        ...(afterPath === undefined ? {} : { afterPath }),
        authorize: allowRead,
      });
      if (page.kind !== 'ok') {
        throw missingEdition();
      }
      for (const d of page.documents) {
        const { documentId, versionId, digest } = d;
        live.set(d.path, { documentId, versionId, digest });
      }
      afterPath = page.nextAfterPath;
    } while (afterPath !== undefined);
    return live;
  }

  /** The document at an exact path as of the edition, if there is one. */
  async findDocument(tx: Tx, ref: EditionRef, path: string) {
    const page = await this.reading.listDocumentsByPathAt(tx, {
      ref,
      path,
      limit: 1,
      authorize: allowRead,
    });
    return page.kind === 'ok' ? page.documents[0] : undefined;
  }

  /** A page of a document's versions up to the edition, newest first; none where it is not there. */
  async listVersions(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
    page: {
      readonly beforeEdition?: number | undefined;
      readonly limit?: number;
    } = {},
  ) {
    const read = await this.reading.readDocumentHistory(tx, ref, documentId, {
      authorize: allowRead,
      ...page,
    });
    return read.kind === 'ok' ? read : undefined;
  }

  /** The versions of a document up to the edition, oldest first: one history query per page. */
  async findEditionVersions(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
  ): Promise<DocumentHistoryVersion[] | undefined> {
    const newestFirst: DocumentHistoryVersion[] = [];
    let beforeEdition: number | undefined;
    do {
      const page = await this.listVersions(tx, ref, documentId, {
        beforeEdition,
      });
      if (page === undefined) {
        return undefined;
      }
      newestFirst.push(...page.versions);
      beforeEdition = page.nextBeforeEdition;
    } while (beforeEdition !== undefined);
    return newestFirst.reverse();
  }

  /** A document's newest version by the edition, or an earlier one that is named; else none. */
  async readVersion(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
    versionId?: string,
  ): Promise<LibraryDocumentText | undefined> {
    const chosen = await this.findVersion(tx, ref, documentId, versionId);
    return chosen === undefined
      ? undefined
      : await this.readChosen(tx, ref, documentId, chosen);
  }

  /** The version that began at an edition up to that of the read; else none. */
  async readBegunVersion(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
    edition: number,
  ): Promise<LibraryDocumentText | undefined> {
    const page = await this.listVersions(tx, ref, documentId, {
      beforeEdition: edition + 1,
      limit: 1,
    });
    const newest = page?.versions[0];
    return newest?.fromEdition === edition
      ? await this.readChosen(tx, ref, documentId, newest)
      : undefined;
  }

  /** The text of one version, read at the edition it began at. */
  private async readChosen(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
    chosen: DocumentHistoryVersion,
  ): Promise<LibraryDocumentText | undefined> {
    const read = await this.reading.readDocumentAt(tx, {
      ref: { collectionId: ref.collectionId, edition: chosen.fromEdition },
      documentId,
      versionId: chosen.versionId,
      authorize: allowRead,
    });
    return read.kind === 'ok'
      ? {
          documentId,
          path: read.path,
          versionId: chosen.versionId,
          text: read.text,
        }
      : undefined;
  }

  /** The text at a path as of the edition: undefined without a document there, null when unreadable. */
  async readText(
    tx: Tx,
    ref: EditionRef,
    path: string,
  ): Promise<string | null | undefined> {
    const found = await this.findDocument(tx, ref, path);
    if (found === undefined) {
      return undefined;
    }
    const read = await this.reading.readDocumentAt(tx, {
      ref,
      documentId: found.documentId,
      versionId: found.versionId,
      authorize: allowRead,
    });
    return read.kind === 'ok' ? read.text : null;
  }

  /**
   * The documents one edition changed (LIB-13). Paths and ids only: bodies are never part of this
   * read. Undefined when the edition does not exist.
   */
  async readChanges(
    tx: Tx,
    ref: EditionRef,
    cursor?: string,
  ): Promise<PublishedChanges | undefined> {
    const read = await this.reading.readEditionChanges(tx, ref, {
      afterDocumentId: cursor,
      limit: PAGE + 1,
    });
    if (read.kind !== 'ok') {
      return undefined;
    }
    return toPublishedChanges(read.changes, PAGE);
  }

  /** The version a read asks for: the newest is asked for alone, a named one is walked to. */
  private async findVersion(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
    versionId?: string,
  ): Promise<DocumentHistoryVersion | undefined> {
    let beforeEdition: number | undefined;
    do {
      const page = await this.listVersions(tx, ref, documentId, {
        beforeEdition,
        ...(versionId === undefined ? { limit: 1 } : {}),
      });
      const chosen = chooseVersion(page?.versions ?? [], versionId);
      if (chosen !== undefined) {
        return chosen;
      }
      beforeEdition = page?.nextBeforeEdition;
    } while (beforeEdition !== undefined);
    return undefined;
  }

  /** Where the document stands in the list; none for any id the list does not show (LIB-6). */
  private async findListedPath(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
  ): Promise<string | undefined> {
    const read = await this.listVersions(tx, ref, documentId, { limit: 1 });
    const newest = read?.versions[0];
    return newest !== undefined && isLiveAt(newest, ref.edition)
      ? newest.path
      : undefined;
  }
}
