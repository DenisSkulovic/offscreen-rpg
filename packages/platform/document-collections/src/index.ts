// Public root: collection management, exact reads and edits, managed publication, adoption,
// the read-only Mastra filesystem view, grep and ranked search. Table declarations are on the
// `./db` subpath for migrations and foreign keys only.
// Collections, reads, searches, edits, adoption and managed editions are services; the
// module's one factory creates them.
export type {
  ListCollectionItem,
  ListCollectionsOptions,
  ListCollectionsResult,
  ListCollectionsScope,
} from './collections/catalogue.types.js';
export type {
  RestoreResult,
  RetireResult,
} from './collections/collection.types.js';
export type { EditResult } from './writing/editions/edit.types.js';
export type {
  ChangeIssue,
  ChangeRefusalReason,
} from './writing/editions/changes.types.js';
// Pure edition rules, for a consumer that checks a batch before it commits one.
export {
  MAX_BATCH_BYTES,
  MAX_BATCH_CHANGES,
} from './writing/editions/batch.rules.js';
export {
  pathSetCollision,
  pathViolation,
} from './writing/editions/path.rules.js';
export { createDocumentCollectionServices } from './document-collections.module.js';
export type { DocumentCollectionServices } from './document-collections.module.js';
export type {
  DocumentSummary,
  EditionRef,
  ExactAuthorize,
} from './versions/edition.types.js';
export type { VersionOfDocument } from './reading/editions/edition-reading.service.js';
export type { PathListing } from './reading/editions/edition-reading.service.js';
export type { EditionChange } from './reading/editions/edition-reading.service.js';
export type {
  DocumentHistoryResult,
  DocumentHistoryVersion,
} from './reading/editions/edition-reading.service.js';
export {
  decodePathCursor,
  encodePathCursor,
} from './reading/members/path-cursor.rules.js';
export { windowUtf16 } from './texts/range.rules.js';
export type { Actor, GrantRole } from './operations/operation.types.js';
export type { AdoptableEdition } from './collections/adoption/adoption.types.js';
export { prepareManagedEdition } from './writing/managed/managed-preparation.rules.js';
export type {
  ManagerContext,
  PreparedManagedEdition,
} from './writing/managed/managed.types.js';
export type { EditionFilesystemOptions } from './adapters/mastra-filesystem/edition-filesystem.tool.js';
export type { GrepEditionOptions } from './reading/grep/grep-options.mapper.js';
export type {
  BoundedMatchStop,
  GrepEditionResult,
} from './reading/grep/grep.types.js';
export type {
  ExtractedLines,
  GrepLineMatch,
  LineBounds,
} from './lines/lines.rules.js';
export type {
  BoundedMatcher,
  BoundedMatchOptions,
} from './reading/grep/bounded-matcher.state.js';
export type { BoundedMatchStopped } from './reading/grep/grep.errors.js';
export { matchText, readQuery } from './reading/search/query.rules.js';
export {
  MAX_WORKING_BODIES,
  rankingPrefix,
} from './reading/search/ranking-bounds.rules.js';
export type {
  MatchedLine,
  QueryReading,
  RankedWorkingBody,
  RankWorkingResult,
  SearchInput,
  SearchItem,
  SearchMode,
  SearchRequest,
  SearchResult,
  TextMatch,
  WorkingBody,
} from './reading/search/search.types.js';
