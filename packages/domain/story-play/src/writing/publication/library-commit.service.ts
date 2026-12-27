import {
  prepareManagedEdition,
  type DocumentCollectionServices,
} from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { StepRow } from '../../attempts/attempt.types.js';
import {
  toEditionChanges,
  toManager,
} from '../../library/library-change.mapper.js';
import type { LibraryChanges } from '../../library/library.types.js';
import type { SubmissionCheckService } from './submission-check.service.js';

/** The Library edition a publication commits (SP-81). */
export class LibraryCommitService {
  constructor(
    private readonly submission: Pick<SubmissionCheckService, 'readLibrary'>,
    private readonly managed: Pick<
      DocumentCollectionServices['managed'],
      'commitEdition'
    >,
  ) {}

  /**
   * Commits the edition the changes make; returns the edition the passage is published with,
   * which is the Library's own when nothing changes (SP-296).
   */
  async commit(
    tx: Tx,
    { step, attempt }: StepRow,
    changes: LibraryChanges,
  ): Promise<number> {
    const { ref, live } = await this.submission.readLibrary(
      tx,
      step.storyId,
      attempt.actorId,
    );
    const manager = toManager(step.storyId, attempt.actorId);
    const prepared = prepareManagedEdition(manager, {
      collectionId: ref.collectionId,
      operationId: attempt.id,
      baseEdition: ref.edition,
      changes: toEditionChanges(changes, live),
    });
    if (prepared.kind !== 'ok') {
      throw new Error(
        `proposal edition refused: ${prepared.issues.join('; ')}`,
      );
    }
    const committed = await this.managed.commitEdition(
      tx,
      manager,
      prepared.prepared,
    );
    if (committed.kind !== 'committed' && committed.kind !== 'no_op') {
      throw new Error(`Library edition not committed: ${committed.kind}`);
    }
    return committed.kind === 'no_op' ? ref.edition : committed.edition;
  }
}
