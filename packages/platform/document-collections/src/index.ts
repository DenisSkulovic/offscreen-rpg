// Public root: collection management, exact reads and edits, managed publication, adoption,
// the read-only Mastra filesystem view, grep and ranked search. Table declarations are on the
// `./db` subpath for migrations and foreign keys only.
export { createCollection } from './collections/create-collection.js';
export { listCollections } from './collections/list-collections.js';
export type {
  ListCollectionItem,
  ListCollectionsOptions,
  ListCollectionsResult,
  ListCollectionsScope,
} from './collections/list-collections.js';
export { revokeGrant, setGrantRole } from './collections/grants.js';
export {
  restoreCollection,
  retireCollection,
} from './collections/lifecycle.js';
export type { RestoreResult, RetireResult } from './collections/lifecycle.js';
export { applyBatch, editDocument } from './documents/edit.js';
export type { EditResult } from './documents/edit.js';
// Pure edition rules, for a consumer that checks a batch before it commits one.
export { MAX_BATCH_BYTES, MAX_BATCH_CHANGES } from './documents/changes.js';
export { pathSetCollision, pathViolation } from './documents/path.js';
export {
  getCurrentEdition,
  listDocumentHistory,
  listDocuments,
  readDocument,
} from './editions/read.js';
export type {
  DocumentSummary,
  EditionRef,
  VersionOfDocument,
} from './editions/read.js';
export { previewDocument, previewDocuments } from './editions/preview.js';
export { decodePathCursor, encodePathCursor } from './editions/path-cursor.js';
export { windowUtf16 } from './editions/range.js';
export {
  listDocumentsAt,
  readDocumentAt,
  readVersionMetadata,
} from './editions/read.js';
export { listDocumentsByPathAt } from './editions/list-by-path.js';
export type { PathListing } from './editions/list-by-path.js';
export { readEditionChanges } from './editions/changes.js';
export type { EditionChange } from './editions/changes.js';
export type { ExactAuthorize } from './editions/read.js';
export type { Actor, GrantRole } from './operations.js';
export {
  adoptCurrentEdition,
  requireAdoptableEdition,
} from './adoption/require-adoptable-edition.js';
export type { AdoptableEdition } from './adoption/require-adoptable-edition.js';
export {
  commitManagedEdition,
  createManagedCollection,
  getManagedEdition,
  prepareManagedEdition,
} from './managed/managed.js';
export type {
  ManagerContext,
  PreparedManagedEdition,
} from './managed/managed.js';
export { editionFilesystem } from './adapters/mastra-filesystem/edition-filesystem.js';
export type { EditionFilesystemOptions } from './adapters/mastra-filesystem/edition-filesystem.js';
export { grepEdition } from './search/grep.js';
export type { GrepEditionOptions } from './search/grep.js';
export type { GrepEditionResult } from './search/grep-scan.js';
export type {
  ExtractedLines,
  GrepLineMatch,
  LineBounds,
} from './search/lines.js';
export {
  MAX_WORKING_BODIES,
  rankingPrefix,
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
