// Public root. Trusted composition operations (adoption, managed publication, provider)
// are added by later WVW-01 tasks.
export { chunkBounds, CHUNK_MAX_CP, prepareBody } from './bodies.js';
export type { ChunkBound, PreparedBody } from './bodies.js';
export { createCollection } from './collections/create-collection.js';
export { revokeGrant, setGrantRole } from './collections/grants.js';
export { applyBatch, editDocument } from './documents/edit.js';
export type { EditResult } from './documents/edit.js';
export {
  getCurrentEdition,
  listDocumentHistory,
  listDocuments,
  readDocument,
} from './editions/read.js';
export type { DocumentSummary, EditionRef } from './editions/read.js';
export type { Actor, Db, GrantRole } from './operations.js';
export { requireAdoptableEdition } from './adoption/require-adoptable-edition.js';
export type { AdoptableEdition } from './adoption/require-adoptable-edition.js';
export {
  commitManagedEdition,
  createManagedCollection,
  prepareManagedEdition,
} from './managed/managed.js';
export type {
  ManagerContext,
  PreparedManagedEdition,
} from './managed/managed.js';
export { editionFilesystem } from './adapters/mastra-filesystem/edition-filesystem.js';
export type { EditionFilesystemOptions } from './adapters/mastra-filesystem/edition-filesystem.js';
export type { Tx } from './operations.js';
