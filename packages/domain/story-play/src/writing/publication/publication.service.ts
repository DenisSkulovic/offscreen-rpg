import {
  prepareManagedEdition,
  type DocumentCollectionServices,
} from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type {
  PreparedText,
  TextStoreService,
} from '@offscreen/text-versioning/store';
import { PublicationCancelled } from '../../attempts/attempt.errors.js';
import type { StepRow, PublishOutcome } from '../../attempts/attempt.types.js';
import type { AttemptService } from '../../attempts/attempt.service.js';
import type { LiveDocument } from '../../library/library.types.js';
import { checkProposal } from '../../schemas/proposal.rules.js';
import { PASSAGE_UNITS, type Proposal } from '../../schemas/proposal.schema.js';
import type { CallTally } from '../../story/attempt-end.types.js';
import type { StoryAccessService } from '../../story/story-access.service.js';
import { readText, storedTextId } from '../../story/stored-text.rules.js';
import { StoryErased } from '../../story/story-play.errors.js';
import { captureSchema } from '../../story/stored.schema.js';
import { toLibraryChanges, toManager } from './library-change.mapper.js';
import type { PublicationRepository } from './publication.repository.js';
import { pastSpoilerLimit } from './publication.rules.js';
import type {
  ProposalTexts,
  SubmissionCheckService,
} from './submission-check.service.js';

/** A published passage and its words. */
export interface PublishedPassage {
  readonly number: number;
  readonly title: string;
  readonly text: string;
}

/** A sealed proposal and its texts, the passage encoded so that no codec work runs under a lock. */
interface Sealed {
  readonly proposal: Proposal;
  readonly passage: PreparedText;
  readonly files: ProposalTexts['files'];
}

/** The publication of what was sealed (SP-63, SP-80 to SP-85). */
export class PublicationService {
  constructor(
    private readonly attempts: Pick<AttemptService, 'publishSealed'>,
    private readonly records: Pick<
      PublicationRepository,
      keyof PublicationRepository
    >,
    private readonly texts: Pick<
      TextStoreService,
      'prepareText' | 'putTexts' | 'readTexts' | 'isScopeErased'
    >,
    private readonly submission: Pick<
      SubmissionCheckService,
      'readProposalTexts' | 'readLibrary'
    >,
    private readonly managed: Pick<
      DocumentCollectionServices['managed'],
      'commitEdition'
    >,
    private readonly access: Pick<StoryAccessService, 'inTransaction'>,
  ) {}

  /**
   * Publishes what a sealed attempt submitted, once. The texts are read and encoded first, so
   * that this work holds no lock. `tally` counts the tool calls of the run that ends here.
   */
  async publish(
    attemptId: string,
    execution: string,
    tally?: Readonly<CallTally>,
  ): Promise<PublishOutcome> {
    let sealed: Sealed | undefined;
    try {
      sealed = await this.readSealedTexts(attemptId);
    } catch (error) {
      if (
        error instanceof PublicationCancelled ||
        error instanceof StoryErased
      ) {
        return { state: 'cancelled' };
      }
      throw error;
    }
    return await this.attempts.publishSealed(
      attemptId,
      execution,
      (tx, row, requireDeliverable) =>
        this.deliver(tx, row, { sealed, requireDeliverable }),
      tally,
    );
  }

  /** A published passage of the story, when it is there to read. */
  async readPublished(
    storyId: string,
    number: number,
  ): Promise<PublishedPassage | undefined> {
    return await this.access.inTransaction(async (tx) => {
      const row = await this.records.findPassage(tx, storyId, number);
      if (row === undefined) {
        return undefined;
      }
      const [stored] = await this.texts.readTexts(tx, storyId, [row.textId]);
      const text = readText(stored);
      return text === undefined
        ? undefined
        : { number: row.number, title: row.title, text };
    });
  }

  /** None for an attempt that is not sealed; its state is checked again on the locked row, and a sealed proposal no longer changes. */
  private async readSealedTexts(
    attemptId: string,
  ): Promise<Sealed | undefined> {
    const row = await this.records.findSealed(attemptId);
    if (row?.attempt.state !== 'sealed') {
      return undefined;
    }
    const checked = checkProposal(row.attempt.proposal);
    return checked.ok
      ? await this.encodeSealed(row.step, checked.proposal)
      : undefined;
  }

  private async encodeSealed(
    step: StepRow['step'],
    proposal: Proposal,
  ): Promise<Sealed> {
    const { passage, files } = await this.submission.readProposalTexts(
      step,
      proposal,
    );
    if (passage.length > PASSAGE_UNITS) {
      // SP-194 also binds a passage given as a workspace file; nothing is stored.
      throw new Error('the sealed passage exceeds the passage length limit');
    }
    return { proposal, passage: await this.texts.prepareText(passage), files };
  }

  /** The documents to the Library, then the passage; returns its number, one past its base. */
  private async deliver(
    tx: Tx,
    row: StepRow,
    {
      sealed,
      requireDeliverable,
    }: {
      readonly sealed: Sealed | undefined;
      readonly requireDeliverable: () => Promise<void>;
    },
  ): Promise<number> {
    const { step } = row;
    // Checked under the story lock: nothing is written for an erased story (SP-204).
    if (await this.texts.isScopeErased(tx, step.storyId)) {
      throw new PublicationCancelled();
    }
    await requireDeliverable();
    if (sealed === undefined) {
      throw new Error('the sealed proposal does not parse');
    }
    const { proposal } = sealed;
    const libraryEdition = await this.commitLibrary(tx, row, {
      proposal,
      files: sealed.files,
    });
    const number = step.base + 1;
    const { profile } = captureSchema.parse(step.capture);
    await this.records.savePassage(tx, {
      storyId: step.storyId,
      number,
      title: proposal.title ?? '',
      textId: storedTextId(
        step.storyId,
        await this.texts.putTexts(tx, step.storyId, [sealed.passage]),
      ),
      options: proposal.options,
      profileRevision: profile.revision,
      libraryEdition,
      atHand: proposal.atHand,
      stepId: step.id,
    });
    return number;
  }

  /**
   * Commits the proposal's Library edition and classes the documents it created; returns the
   * edition the passage is published with. A Library past its spoiler bound is refused (SP-96).
   */
  private async commitLibrary(
    tx: Tx,
    { step, attempt }: StepRow,
    { proposal, files }: { proposal: Proposal; files: ProposalTexts['files'] },
  ): Promise<number> {
    const { ref, live } = await this.submission.readLibrary(
      tx,
      step.storyId,
      attempt.actorId,
    );
    const held = await this.records.countSpoilers(tx, ref.collectionId);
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
    if (committed.kind !== 'committed' && committed.kind !== 'no-op') {
      throw new Error(`Library edition not committed: ${committed.kind}`);
    }
    if (committed.kind === 'no-op') {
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
      await this.records.saveDocumentClasses(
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
