import type { Db } from '@offscreen/db';
import type {
  EditionReadingService,
  ExactListInput,
  HistoryOptions,
  PathListing,
  VersionOfDocument,
} from '../../src/reading/editions/edition-reading.service.js';
import { DOCUMENT, ref } from './document-rows.js';

type DocumentInput = Parameters<EditionReadingService['readDocumentAt']>[1];

const input = { ref, authorize: () => Promise.resolve() };

/** Each read of edition 2 in a transaction of its own, with an authorization that admits. */
export function makeEditionReads(
  editionReadingService: EditionReadingService,
  db: Db,
) {
  return {
    readDocument: (options: Partial<DocumentInput> = {}) =>
      db.transaction((tx) =>
        editionReadingService.readDocumentAt(tx, {
          ...input,
          documentId: DOCUMENT,
          ...options,
        }),
      ),
    listDocuments: (options: Partial<ExactListInput> = {}) =>
      db.transaction((tx) =>
        editionReadingService.listDocumentsAt(tx, { ...input, ...options }),
      ),
    listByPath: (options: Partial<PathListing> = {}) =>
      db.transaction((tx) =>
        editionReadingService.listDocumentsByPathAt(tx, {
          ...input,
          ...options,
        }),
      ),
    readHistory: (options: Partial<HistoryOptions> = {}, id = DOCUMENT) =>
      db.transaction((tx) =>
        editionReadingService.readDocumentHistory(tx, ref, id, {
          authorize: input.authorize,
          ...options,
        }),
      ),
    readChanges: (
      page: { limit: number; afterDocumentId?: string },
      edition = 2,
    ) =>
      db.transaction((tx) =>
        editionReadingService.readEditionChanges(tx, { ...ref, edition }, page),
      ),
    readMetadata: (pairs: readonly VersionOfDocument[]) =>
      db.transaction((tx) =>
        editionReadingService.readVersionMetadata(tx, ref, pairs),
      ),
  };
}
