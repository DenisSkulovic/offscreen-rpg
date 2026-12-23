import {
  listCollections,
  type DocumentCollectionServices,
} from '@offscreen/document-collections';

export const COLLECTION_OPERATIONS = Symbol('COLLECTION_OPERATIONS');

type Previews = DocumentCollectionServices['previews'];

export interface CollectionOperations {
  readonly listCollections: typeof listCollections;
  readonly previewDocuments: Previews['previewDocuments'];
  readonly previewDocument: Previews['previewDocument'];
}

/** The catalogue and the previews of one database, as the controller calls them. */
export function createCollectionOperations(
  previews: Previews,
): CollectionOperations {
  return {
    listCollections,
    previewDocuments: previews.previewDocuments.bind(previews),
    previewDocument: previews.previewDocument.bind(previews),
  };
}
