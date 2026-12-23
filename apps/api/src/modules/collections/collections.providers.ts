import type { DocumentCollectionServices } from '@offscreen/document-collections';

export const COLLECTION_OPERATIONS = Symbol('COLLECTION_OPERATIONS');

type Previews = DocumentCollectionServices['previews'];
type Catalogue = DocumentCollectionServices['catalogue'];

export interface CollectionOperations {
  readonly listCollections: Catalogue['list'];
  readonly previewDocuments: Previews['previewDocuments'];
  readonly previewDocument: Previews['previewDocument'];
}

/** The catalogue and the previews of one database, as the controller calls them. */
export function createCollectionOperations({
  catalogue,
  previews,
}: Pick<
  DocumentCollectionServices,
  'catalogue' | 'previews'
>): CollectionOperations {
  return {
    listCollections: catalogue.list.bind(catalogue),
    previewDocuments: previews.previewDocuments.bind(previews),
    previewDocument: previews.previewDocument.bind(previews),
  };
}
