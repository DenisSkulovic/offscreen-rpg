import type { Db } from '@offscreen/db';
import type { DocumentCollectionServices } from '@offscreen/document-collections';

export const COLLECTION_OPERATIONS = Symbol('COLLECTION_OPERATIONS');

type Members = DocumentCollectionServices['members'];
type Collections = DocumentCollectionServices['collections'];

/** A package operation as the controller calls it, with the database already given. */
type OnDatabase<F> = F extends (db: Db, ...rest: infer R) => infer O
  ? (...rest: R) => O
  : never;

export interface CollectionOperations {
  readonly listCollections: OnDatabase<Collections['list']>;
  readonly previewDocuments: OnDatabase<Members['previewDocuments']>;
  readonly previewDocument: OnDatabase<Members['previewDocument']>;
}

/** The catalogue and the previews of one database, as the controller calls them. */
export function createCollectionOperations(
  {
    collections,
    members,
  }: Pick<DocumentCollectionServices, 'collections' | 'members'>,
  db: Db,
): CollectionOperations {
  return {
    listCollections: collections.list.bind(collections, db),
    previewDocuments: members.previewDocuments.bind(members, db),
    previewDocument: members.previewDocument.bind(members, db),
  };
}
