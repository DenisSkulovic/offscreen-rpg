import {
  prepareManagedEdition,
  type DocumentCollectionServices,
} from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { StepRow } from '../../attempts/attempt.types.js';
import type { DocumentClassRepository } from '../../library/document-class.repository.js';
import type { LiveDocument } from '../../library/library.types.js';
import type { Proposal } from '../../schemas/proposal.schema.js';
import { toLibraryChanges, toManager } from './library-change.mapper.js';
import { pastSpoilerLimit } from './publication.rules.js';
import type {
  ProposalTexts,
  SubmissionCheckService,
} from './submission-check.service.js';

/** The Library edition a publication commits, and the classes of what it created (SP-63). */
export class LibraryCommitService {
  constructor(
    private readonly submission: Pick<SubmissionCheckService, 'readLibrary'>,
    private readonly classes: Pick<
      DocumentClassRepository,
      'countSpoilers' | 'saveDocumentClasses'
    >,
    private readonly managed: Pick<
      DocumentCollectionServices['managed'],
      'commitEdition'
    >,
  ) {}

  /**
   * Commits the proposal's Library edition and classes the documents it created; returns the
   * edition the passage is published with. A Library past its spoiler bound is refused (SP-330).
   */
  async commit(
    tx: Tx,
    { step, attempt }: StepRow,
    { proposal, files }: { proposal: Proposal; files: ProposalTexts['files'] },
  ): Promise<number> {
    const { ref, live } = await this.submission.readLibrary(
      tx,
      step.storyId,
      attempt.actorId,
    );
    const held = await this.classes.countSpoilers(tx, ref.collectionId);
    if (pastSpoilerLimit(held, proposal, live)) {
      throw new Error('invalid proposal: spoiler-limit');
    }
    const manager = toManager(step.storyId, attempt.actorId);
    const prepared = prepareManagedEdition(manager, {
      collectionId: ref.collectionId,
      operationId: attempt.id,
      baseEdition: ref.edition,
      changes: toLibraryChanges(proposal, live, files),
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
    if (committed.kind === 'no_op') {
      return ref.edition;
    }
    await this.saveCreatedClasses(tx, ref.collectionId, {
      proposal,
      live,
      changed: committed.changed,
    });
    return committed.edition;
  }

  private async saveCreatedClasses(
    tx: Tx,
    libraryId: string,
    {
      proposal,
      live,
      changed,
    }: {
      readonly proposal: Proposal;
      readonly live: ReadonlyMap<string, LiveDocument>;
      readonly changed: readonly { documentId: string; path: string }[];
    },
  ): Promise<void> {
    const spoiler = new Map(proposal.publish.map((p) => [p.path, p.spoiler]));
    const known = new Set([...live.values()].map((l) => l.documentId));
    const created = changed.filter((c) => !known.has(c.documentId));
    if (created.length > 0) {
      await this.classes.saveDocumentClasses(
        tx,
        created.map((c) => ({
          libraryId,
          documentId: c.documentId,
          class:
            spoiler.get(c.path) === false ? 'ordinary' : 'spoiler_sensitive',
        })),
      );
    }
  }
}
