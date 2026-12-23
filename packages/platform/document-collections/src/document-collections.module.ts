import type { WorkspaceFilesystem } from '@mastra/core/workspace';
import type { Db } from '@offscreen/db';
import { EditionFileRepository } from './adapters/mastra-filesystem/edition-file.repository.js';
import {
  EditionFilesystem,
  type EditionFilesystemOptions,
} from './adapters/mastra-filesystem/edition-filesystem.service.js';
import { EditionTreeService } from './adapters/mastra-filesystem/edition-tree.service.js';
import { BodyReadService } from './bodies/body-read.service.js';
import { BodyRepository } from './bodies/body.repository.js';
import { DocumentListingService } from './editions/document-listing.service.js';
import { DocumentTextService } from './editions/document-text.service.js';
import { DocumentVersionRepository } from './editions/document-version.repository.js';
import { EditionChangeRepository } from './editions/edition-change.repository.js';
import { EditionChangeService } from './editions/edition-change.service.js';
import { EditionDocumentRepository } from './editions/edition-document.repository.js';
import { EditionRepository } from './editions/edition.repository.js';
import { ExactReadService } from './editions/exact-read.service.js';
import { DocumentHistoryService } from './editions/history.service.js';
import { OrdinaryDocumentService } from './editions/ordinary-document.service.js';
import { OrdinaryEditionService } from './editions/ordinary-edition.service.js';
import { PreviewService } from './editions/preview.service.js';
import { ReadAccessRepository } from './editions/read-access.repository.js';
import { ReadAccessService } from './editions/read-access.service.js';
import { VersionMetadataService } from './editions/version-metadata.service.js';
import { BoundedMatchService } from './grep/bounded-match.service.js';
import { GrepPageRepository } from './grep/grep-page.repository.js';
import { GrepPageService } from './grep/grep-page.service.js';
import { GrepScanService } from './grep/grep-scan.service.js';
import { GrepService } from './grep/grep.service.js';
import { MatchPermitService } from './grep/match-permit.service.js';
import { SearchIndexRepository } from './indexing/search-index.repository.js';
import { SearchIndexService } from './indexing/search-index.service.js';
import { IndexedSearchService } from './search/indexed-search.service.js';
import { OnDemandSearchService } from './search/on-demand-search.service.js';
import { SearchRepository } from './search/search.repository.js';
import { SearchService } from './search/search.service.js';
import { SnapshotSearchService } from './search/snapshot-search.service.js';
import { WorkingRankingService } from './search/working-ranking.service.js';

/** The cap on grep workers is one per process, whoever creates the services. */
const matchPermits = new MatchPermitService();

/** The body reader and the index writer the package's writes use, in their transactions. */
export function createIndexingServices() {
  const bodies = new BodyReadService(new BodyRepository());
  const searchIndex = new SearchIndexService(
    new SearchIndexRepository(),
    bodies,
  );
  return { bodies, searchIndex };
}

/** For the writes that are not services yet; each runs in its caller's transaction. */
export const { bodies: bodyReader, searchIndex } = createIndexingServices();

/** The reads that run in a transaction the caller holds, or need no database at all. */
export function createSnapshotReadServices() {
  const { bodies } = createIndexingServices();
  const editions = new EditionRepository();
  const documents = new EditionDocumentRepository();
  const versions = new DocumentVersionRepository();
  const searches = new SearchRepository();
  const workingRanking = new WorkingRankingService(searches);
  const snapshotSearch = new SnapshotSearchService(
    editions,
    searches,
    new IndexedSearchService(searches),
    new OnDemandSearchService(searches, bodies, workingRanking),
  );
  return {
    exactReads: new ExactReadService(
      editions,
      new DocumentListingService(documents),
      new DocumentTextService(documents, bodies),
    ),
    versionMetadata: new VersionMetadataService(documents),
    editionChanges: new EditionChangeService(
      editions,
      new EditionChangeRepository(),
    ),
    history: new DocumentHistoryService(editions, versions),
    snapshotSearch,
    workingRanking,
    grep: new GrepService(
      editions,
      new GrepPageService(new GrepPageRepository(), bodies),
      new GrepScanService(),
    ),
    matchers: new BoundedMatchService(matchPermits),
  };
}

/** Creates every read and search service over one database, once per process. */
export function createDocumentCollectionServices(db: Db) {
  const snapshot = createSnapshotReadServices();
  const { bodies } = createIndexingServices();
  const editions = new EditionRepository();
  const documents = new EditionDocumentRepository();
  const access = new ReadAccessService(db, new ReadAccessRepository());
  const ordinaryDocuments = new OrdinaryDocumentService(
    access,
    editions,
    new DocumentListingService(documents),
    new DocumentTextService(documents, bodies),
  );
  const tree = new EditionTreeService(
    new EditionFileRepository(),
    editions,
    bodies,
  );
  return {
    ...snapshot,
    documents: ordinaryDocuments,
    editions: new OrdinaryEditionService(
      access,
      editions,
      new DocumentVersionRepository(),
    ),
    previews: new PreviewService(ordinaryDocuments),
    search: new SearchService(db, snapshot.snapshotSearch),
    /** A read-only Mastra view of one edition, for the consumer whose authorization it runs. */
    mountEdition: (mount: EditionFilesystemOptions): WorkspaceFilesystem =>
      new EditionFilesystem(db, editions, tree, mount),
  };
}

export type SnapshotReadServices = ReturnType<
  typeof createSnapshotReadServices
>;
export type DocumentCollectionServices = ReturnType<
  typeof createDocumentCollectionServices
>;
