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
// The reads and searches are services; the module creates them.
export {
  createDocumentCollectionServices,
  createSnapshotReadServices,
} from './document-collections.module.js';
export type {
  DocumentCollectionServices,
  SnapshotReadServices,
} from './document-collections.module.js';
export type {
  DocumentSummary,
  EditionRef,
  ExactAuthorize,
} from './editions/edition.types.js';
export type { VersionOfDocument } from './editions/version-metadata.service.js';
export type { PathListing } from './editions/exact-read.service.js';
export type { EditionChange } from './editions/edition-change.service.js';
export type {
  DocumentHistoryResult,
  DocumentHistoryVersion,
} from './editions/history.service.js';
export {
  decodePathCursor,
  encodePathCursor,
} from './editions/path-cursor.rules.js';
export { windowUtf16 } from './editions/range.rules.js';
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
export type { EditionFilesystemOptions } from './adapters/mastra-filesystem/edition-filesystem.service.js';
export type { GrepEditionOptions } from './grep/grep-options.mapper.js';
export type { BoundedMatchStop, GrepEditionResult } from './grep/grep.types.js';
export type {
  ExtractedLines,
  GrepLineMatch,
  LineBounds,
} from './grep/lines.rules.js';
export type {
  BoundedMatcher,
  BoundedMatchOptions,
} from './grep/bounded-matcher.state.js';
export type { BoundedMatchStopped } from './grep/grep.errors.js';
export {
  MAX_WORKING_BODIES,
  rankingPrefix,
} from './search/ranking-bounds.rules.js';
export type {
  RankedWorkingBody,
  RankWorkingResult,
  SearchInput,
  SearchItem,
  SearchMode,
  SearchRequest,
  SearchResult,
  WorkingBody,
} from './search/search.types.js';
