import type { WorkspaceFilesystem } from '@mastra/core/workspace';
import type { Db } from '@offscreen/db';
import { createTextStore } from '@offscreen/text-versioning/store';
import { EditionFilesystem } from './adapters/mastra-filesystem/edition-filesystem.tool.js';
import type { EditionFilesystemOptions } from './adapters/mastra-filesystem/edition-filesystem.tool.js';
import { AdoptionRepository } from './collections/adoption/adoption.repository.js';
import { AdoptionService } from './collections/adoption/adoption.service.js';
import { CatalogueRepository } from './collections/catalogue.repository.js';
import { CatalogueService } from './collections/catalogue.service.js';
import { CollectionRepository } from './collections/collection.repository.js';
import { CollectionService } from './collections/collection.service.js';
import { OwnCollectionErasureService } from './collections/own-collection-erasure.service.js';
import { EditionWriteRepository } from './writing/editions/edition-write.repository.js';
import { EditionWritingService } from './writing/editions/edition-writing.service.js';
import { EditionReadingService } from './reading/editions/edition-reading.service.js';
import { EditionFileService } from './reading/files/edition-file.service.js';
import { CollectionErasureRepository } from './erasure/collection-erasure.repository.js';
import { CollectionErasureService } from './erasure/collection-erasure.service.js';
import { SnapshotService } from './operations/snapshot.service.js';
import { GrepPageRepository } from './reading/grep/grep-page.repository.js';
import { GrepService } from './reading/grep/grep.service.js';
import { MatchWorkerClient } from './reading/grep/match-worker.client.js';
import { ManagedCollectionService } from './writing/managed/managed-collection.service.js';
import { ManagedCollectionRepository } from './writing/managed/managed.repository.js';
import { MemberReadingService } from './reading/members/member-reading.service.js';
import { ReadAccessRepository } from './reading/members/read-access.repository.js';
import { CollectionLockRepository } from './operations/collection-lock.repository.js';
import { OperationReceiptRepository } from './operations/operation-receipt.repository.js';
import { SearchRepository } from './reading/search/search.repository.js';
import { SearchService } from './reading/search/search.service.js';
import { DocumentTextService } from './texts/document-text.service.js';
import { SearchTextRepository } from './texts/search-text.repository.js';
import { DocumentVersionRepository } from './versions/document-version.repository.js';
import { EditionRepository } from './versions/edition.repository.js';

export interface DocumentCollectionServices extends SearchServices {
  readonly collections: CollectionService;
  readonly catalogue: CatalogueService;
  readonly writing: EditionWritingService;
  readonly managed: ManagedCollectionService;
  readonly adoption: AdoptionService;
  readonly erasure: CollectionErasureService;
  readonly ownCollections: OwnCollectionErasureService;
  readonly reading: EditionReadingService;
  readonly members: MemberReadingService;
  /** A read-only Mastra view of one edition, for the consumer whose authorization it runs. */
  readonly mountEdition: (
    db: Db,
    mount: EditionFilesystemOptions,
  ) => WorkspaceFilesystem;
}

interface SearchServices {
  readonly search: SearchService;
  readonly grep: GrepService;
}

/** The cap on grep workers is one per process, whoever creates the services. */
const matchWorkers = new MatchWorkerClient();

/**
 * Creates the services. None holds a database: an operation that opens a transaction takes it
 * first, every other one runs in the transaction its caller holds.
 */
export function createDocumentCollectionServices(): DocumentCollectionServices {
  const store = createTextStore();
  const editions = new EditionRepository();
  const versions = new DocumentVersionRepository();
  const locks = new CollectionLockRepository();
  const receipts = new OperationReceiptRepository();
  const texts = new DocumentTextService(
    new SearchTextRepository(),
    versions,
    store,
  );
  const writing = new EditionWritingService(
    locks,
    receipts,
    new EditionWriteRepository(),
    texts,
  );
  const reading = new EditionReadingService(editions, versions, texts);
  const files = new EditionFileService(editions, versions, texts);
  const erasure = new CollectionErasureService(
    locks,
    new CollectionErasureRepository(),
    store,
  );
  const snapshots = new SnapshotService();
  const { collections, ownCollections } = createCollectionServices(
    locks,
    receipts,
    erasure,
  );
  return {
    collections,
    catalogue: new CatalogueService(new CatalogueRepository()),
    writing,
    managed: new ManagedCollectionService(
      collections,
      new ManagedCollectionRepository(),
      writing,
    ),
    adoption: new AdoptionService(
      locks,
      editions,
      new AdoptionRepository(),
      texts,
      erasure,
    ),
    erasure,
    ownCollections,
    reading,
    members: new MemberReadingService(
      new ReadAccessRepository(),
      editions,
      versions,
      texts,
    ),
    ...createSearchServices(editions, texts, snapshots),
    mountEdition: (db, mount) =>
      new EditionFilesystem(db, snapshots, files, mount),
  };
}

/** The collections themselves, and the erasure of those that one account alone is in. */
function createCollectionServices(
  locks: CollectionLockRepository,
  receipts: OperationReceiptRepository,
  erasure: CollectionErasureService,
): Pick<DocumentCollectionServices, 'collections' | 'ownCollections'> {
  const rows = new CollectionRepository();
  return {
    collections: new CollectionService(rows, locks, receipts),
    ownCollections: new OwnCollectionErasureService(rows, locks, erasure),
  };
}

/** Ranked and exact search over one edition. */
function createSearchServices(
  editions: EditionRepository,
  texts: DocumentTextService,
  snapshots: SnapshotService,
): SearchServices {
  return {
    search: new SearchService(
      editions,
      new SearchRepository(),
      texts,
      snapshots,
    ),
    grep: new GrepService(
      editions,
      new GrepPageRepository(),
      texts,
      matchWorkers,
    ),
  };
}
