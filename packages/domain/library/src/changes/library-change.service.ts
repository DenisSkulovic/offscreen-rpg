import type { Tx } from '@offscreen/db';
import type { LibraryReadingService } from '../reading/library-reading.service.js';
import type {
  LibraryCheck,
  LibraryCommit,
  LibraryManaged,
  ManagedLibrary,
  ProposedCommit,
} from './library-change.types.js';

/** Checks proposed changes of a Library and saves them, in the caller's transaction. */
export class LibraryChangeService {
  constructor(
    private readonly reading: Pick<LibraryReadingService, 'listLive'>,
    private readonly managed: LibraryManaged,
  ) {}

  check(
    tx: Tx,
    library: ManagedLibrary,
    _proposed: ProposedCommit,
  ): Promise<LibraryCheck> {
    return this.notBuilt(tx, library);
  }

  commit(
    tx: Tx,
    library: ManagedLibrary,
    _commit: LibraryCommit,
  ): Promise<number> {
    return this.notBuilt(tx, library);
  }

  private async notBuilt(tx: Tx, library: ManagedLibrary): Promise<never> {
    const { libraryId, manager } = library;
    await this.managed.readCurrentEdition(tx, manager, libraryId);
    await this.reading.listLive(tx, { collectionId: libraryId, edition: 0 });
    throw new Error('not built');
  }
}
