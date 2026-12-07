import {
  readArchiveDocument,
  readArchiveDocuments,
  readDocumentHistory,
} from '@offscreen/story-play';

export const ARCHIVE_OPERATIONS = Symbol('ARCHIVE_OPERATIONS');
export const ARCHIVE_OPERATION_DEFAULTS = {
  readArchiveDocuments,
  readArchiveDocument,
  readDocumentHistory,
};
export type ArchiveOperations = typeof ARCHIVE_OPERATION_DEFAULTS;
