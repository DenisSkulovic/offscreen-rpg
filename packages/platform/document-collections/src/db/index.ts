/*
 * Document Collections schema (LIB E1 §3 relations; derived search text and indexed-edition
 * pins per STOR-INV-1 §7.1). A version's body is a stored text of the text store, scoped to
 * its collection. Every foreign key is RESTRICT, except a search chunk, which cascades from
 * its derived search text. Only the erasure of a whole collection deletes (DC-162). Domain transitions
 * (last owner, version CAS, path-set validity, interval closing) belong to the owning
 * operations under the root `FOR UPDATE` lock; the constraints here only fix shape, bounds
 * and state. Managed access classes and copy provenance are held and have no columns yet.
 */

export {
  COLLECTION_MODES,
  GRANT_ROLES,
  OPERATION_ACTIONS,
  OPERATION_RESULT_KINDS,
  collectionGrant,
  collectionOperation,
  documentCollection,
} from './collection.table.js';
export { collectionDocument, collectionEdition } from './edition.table.js';
export { collectionAdoption } from './adoption.table.js';
export {
  INDEXED_EDITION_MODES,
  collectionIndexedEdition,
  collectionSearchChunk,
  collectionSearchText,
} from './search.table.js';
export { collectionDocumentVersion } from './version.table.js';
