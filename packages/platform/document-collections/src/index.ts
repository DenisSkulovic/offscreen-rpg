// Public root. Trusted composition operations (adoption, managed publication, provider)
// are added by later WVW-01 tasks.
export {
  chunkBounds,
  chunkTexts,
  CHUNK_MAX_CP,
  prepareBody,
} from './bodies.js';
export type { ChunkBound, PreparedBody } from './bodies.js';
export { createCollection } from './collections/create-collection.js';
export { listCollections } from './collections/list-collections.js';
export type {
  ListCollectionItem,
  ListCollectionsOptions,
  ListCollectionsResult,
  ListCollectionsScope,
} from './collections/list-collections.js';
export { revokeGrant, setGrantRole } from './collections/grants.js';
export { applyBatch, editDocument } from './documents/edit.js';
export type { EditResult } from './documents/edit.js';
// Pure edition rules, for a consumer that checks a batch before it commits one.
export { MAX_BATCH_BYTES, MAX_BATCH_CHANGES } from './documents/changes.js';
export { pathSetCollision } from './documents/path.js';
export {
  getCurrentEdition,
  listDocumentHistory,
  listDocuments,
  readDocument,
} from './editions/read.js';
export type { DocumentSummary, EditionRef } from './editions/read.js';
export { previewDocument, previewDocuments } from './editions/preview.js';
export { decodePathCursor, encodePathCursor } from './editions/path-cursor.js';
export { MAX_WINDOW_UNITS, windowUtf16 } from './editions/range.js';
export { listDocumentsAt, readDocumentAt } from './editions/read.js';
export type { ExactAuthorize } from './editions/read.js';
export type { Actor, GrantRole } from './operations.js';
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
export {
  GrepIncompleteError,
  grepEdition,
} from './adapters/mastra-filesystem/grep.js';
export type {
  GrepEditionOptions,
  GrepEditionResult,
  GrepLimits,
  IncompleteReason,
} from './adapters/mastra-filesystem/grep.js';
export { extractLines } from './search/lines.js';
export type {
  ExtractedLines,
  GrepLineMatch,
  LineBounds,
} from './search/lines.js';
export {
  localizeLine,
  MAX_WORKING_BODIES,
  MAX_WORKING_TOTAL_BYTES,
  rankWorkingBodies,
  searchDocuments,
  searchDocumentsAt,
} from './search/search.js';
export type {
  RankedWorkingBody,
  RankWorkingResult,
  SearchInput,
  SearchItem,
  SearchMode,
  SearchRequest,
  SearchResult,
  WorkingBody,
} from './search/search.js';
export { documentHistory } from './search/history.js';
export type {
  DocumentHistoryResult,
  DocumentHistoryVersion,
} from './search/history.js';
export { boundedMatch } from './search/bounded-match.js';
export type {
  BoundedMatcher,
  BoundedMatchOptions,
  BoundedMatchStop,
  BoundedMatchStopped,
} from './search/bounded-match.js';
