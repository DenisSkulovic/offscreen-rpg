import {
  listCollections,
  previewDocument,
  previewDocuments,
} from '@offscreen/document-collections';

export const COLLECTION_OPERATIONS = Symbol('COLLECTION_OPERATIONS');
export const COLLECTION_OPERATION_DEFAULTS = {
  listCollections,
  previewDocuments,
  previewDocument,
};
export type CollectionOperations = typeof COLLECTION_OPERATION_DEFAULTS;
