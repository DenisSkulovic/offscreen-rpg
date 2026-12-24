import type { WorkspaceFilesystem } from '@mastra/core/workspace';
import type { Db } from '@offscreen/db';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  EditionFilesystem,
  type EditionFilesystemOptions,
} from './adapters/mastra-filesystem/edition-filesystem.tool.js';
import { AdoptionRepository } from './collections/adoption/adoption.repository.js';
import { AdoptionService } from './collections/adoption/adoption.service.js';
import { CollectionRepository } from './collections/collection.repository.js';
import { CollectionService } from './collections/collection.service.js';
import { EditionWriteRepository } from './writing/editions/edition-write.repository.js';
import { EditionWritingService } from './writing/editions/edition-writing.service.js';
import { EditionReadingService } from './reading/editions/edition-reading.service.js';
import { EditionFileService } from './reading/files/edition-file.service.js';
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

/** The cap on grep workers is one per process, whoever creates the services. */
const matchWorkers = new MatchWorkerClient();

/** Ranked and exact search over one edition. */
function createSearchServices(
  editions: EditionRepository,
  texts: DocumentTextService,
  snapshots: SnapshotService,
) {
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

/**
 * Creates the services. None holds a database: an operation that opens a transaction takes it
 * first, every other one runs in the transaction its caller holds.
 */
export function createDocumentCollectionServices() {
  const editions = new EditionRepository();
  const versions = new DocumentVersionRepository();
  const locks = new CollectionLockRepository();
  const receipts = new OperationReceiptRepository();
  const texts = new DocumentTextService(
    new SearchTextRepository(),
    versions,
    createTextStore(),
  );
  const collections = new CollectionService(
    new CollectionRepository(),
    locks,
    receipts,
  );
  const writing = new EditionWritingService(
    locks,
    receipts,
    new EditionWriteRepository(),
    texts,
  );
  const reading = new EditionReadingService(editions, versions, texts);
  const files = new EditionFileService(editions, versions, texts);
  const snapshots = new SnapshotService();
  return {
    collections,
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
    ),
    reading,
    members: new MemberReadingService(
      new ReadAccessRepository(),
      editions,
      versions,
      texts,
    ),
    ...createSearchServices(editions, texts, snapshots),
    texts,
    /** A read-only Mastra view of one edition, for the consumer whose authorization it runs. */
    mountEdition: (
      db: Db,
      mount: EditionFilesystemOptions,
    ): WorkspaceFilesystem =>
      new EditionFilesystem(db, snapshots, files, mount),
  };
}

export type DocumentCollectionServices = ReturnType<
  typeof createDocumentCollectionServices
>;
