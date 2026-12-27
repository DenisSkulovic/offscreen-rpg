import type { Tx } from '@offscreen/db';
import type {
  DocumentHistoryVersion,
  DocumentSummary,
  EditionRef,
} from '@offscreen/document-collections';
import type {
  LibraryDocumentPage,
  LibraryDocumentText,
  LibraryReading,
  LiveDocument,
  PublishedChanges,
} from './library-reading.types.js';

const notBuilt = () => Promise.reject(new Error('not built'));

export class LibraryReadingService {
  constructor(readonly reading: LibraryReading) {}

  listPage(
    _tx: Tx,
    _ref: EditionRef,
    _cursor?: string,
  ): Promise<LibraryDocumentPage> {
    return notBuilt();
  }

  listLive(_tx: Tx, _ref: EditionRef): Promise<Map<string, LiveDocument>> {
    return notBuilt();
  }

  findDocument(
    _tx: Tx,
    _ref: EditionRef,
    _path: string,
  ): Promise<DocumentSummary | undefined> {
    return notBuilt();
  }

  findEditionVersions(
    _tx: Tx,
    _ref: EditionRef,
    _documentId: string,
  ): Promise<DocumentHistoryVersion[] | undefined> {
    return notBuilt();
  }

  readVersion(
    _tx: Tx,
    _ref: EditionRef,
    _documentId: string,
    _versionId?: string,
  ): Promise<LibraryDocumentText | undefined> {
    return notBuilt();
  }

  readText(
    _tx: Tx,
    _ref: EditionRef,
    _path: string,
  ): Promise<string | null | undefined> {
    return notBuilt();
  }

  readChanges(
    _tx: Tx,
    _ref: EditionRef,
    _cursor?: string,
  ): Promise<PublishedChanges | undefined> {
    return notBuilt();
  }
}
