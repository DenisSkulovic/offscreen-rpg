import type { Tx } from '@offscreen/db';
import type { EditionRef } from '@offscreen/document-collections';
import { missingEdition } from '../reading/library-reading.rules.js';
import type { LibraryReadingService } from '../reading/library-reading.service.js';
import type { LiveDocument } from '../reading/library-reading.types.js';
import { judgeChanges, prepareEdition } from './library-change.rules.js';
import type {
  LibraryCheck,
  LibraryCommit,
  LibraryManaged,
  LibraryReplacement,
  ManagedLibrary,
  ProposedCommit,
} from './library-change.types.js';

/** LIB-58: nobody's and nowhere; only the digest of an edition that is never saved would hold them. */
const NO_MANAGER = { scopeId: 'none', actorId: 'none' };
const NO_EDITION = {
  collectionId: '00000000-0000-0000-0000-000000000000',
  operationId: '00000000-0000-0000-0000-000000000000',
  baseEdition: 0,
};

/** Checks proposed changes of a Library and saves them, in the caller's transaction. */
export class LibraryChangeService {
  constructor(
    private readonly reading: Pick<LibraryReadingService, 'listLive'>,
    private readonly managed: LibraryManaged,
  ) {}

  /** What is wrong with the changes, over the Library at its current edition; writes nothing. */
  async check(
    tx: Tx,
    library: ManagedLibrary,
    { operationId, changes, expected }: ProposedCommit,
  ): Promise<LibraryCheck> {
    const { ref, live } = await this.readCurrent(tx, library);
    const found = judgeChanges(
      library.manager,
      {
        collectionId: ref.collectionId,
        operationId,
        baseEdition: ref.edition,
      },
      { changes, expected },
      live,
    );
    return { ref, live, ...found };
  }

  /** LIB-58: what `check` would find in a replacement, over a Library without documents. */
  checkReplacement(
    documents: LibraryReplacement['replaceWith'],
  ): Pick<LibraryCheck, 'problems' | 'editionProblems'> {
    return judgeChanges(
      NO_MANAGER,
      NO_EDITION,
      { changes: { replaceWith: documents }, expected: [] },
      new Map(),
    );
  }

  /** Saves the changes as one edition; answers the current one when they change nothing. */
  async commit(
    tx: Tx,
    library: ManagedLibrary,
    { operationId, changes }: LibraryCommit,
  ): Promise<number> {
    const { ref, live } = await this.readCurrent(tx, library);
    const prepared = prepareEdition(
      library.manager,
      {
        collectionId: ref.collectionId,
        operationId,
        baseEdition: ref.edition,
      },
      changes,
      live,
    );
    if (prepared.kind !== 'ok') {
      throw new Error(
        `Library edition refused: ${JSON.stringify(prepared.issues)}`,
      );
    }
    const committed = await this.managed.commitEdition(
      tx,
      library.manager,
      prepared.prepared,
    );
    if (committed.kind !== 'committed' && committed.kind !== 'no_op') {
      throw new Error(`Library edition not committed: ${committed.kind}`);
    }
    return committed.kind === 'no_op' ? ref.edition : committed.edition;
  }

  /** The Library as it stands: its current edition and the documents live in it. */
  private async readCurrent(
    tx: Tx,
    { libraryId, manager }: ManagedLibrary,
  ): Promise<{
    readonly ref: EditionRef;
    readonly live: ReadonlyMap<string, LiveDocument>;
  }> {
    const current = await this.managed.readCurrentEdition(
      tx,
      manager,
      libraryId,
    );
    if (current.kind !== 'ok') {
      throw missingEdition();
    }
    const ref = { collectionId: libraryId, edition: current.edition };
    return { ref, live: await this.reading.listLive(tx, ref) };
  }
}
