import type { Tx } from '@offscreen/db';
import type { LibraryChangeService } from '@offscreen/library';
import type {
  PreparedText,
  TextStoreService,
} from '@offscreen/text-versioning/store';
import { PublicationCancelled } from '../../attempts/attempt.errors.js';
import type { StepRow, PublishOutcome } from '../../attempts/attempt.types.js';
import type { AttemptService } from '../../attempts/attempt.service.js';
import { readSealedProposal } from '../../schemas/proposal.rules.js';
import { PASSAGE_UNITS, type Proposal } from '../../schemas/proposal.schema.js';
import type { CallTally } from '../../story/attempt-end.types.js';
import type { StoryAccessService } from '../../story/story-access.service.js';
import { storedTextId } from '../../story/stored-text.rules.js';
import { StoryErased } from '../../story/story-play.errors.js';
import { captureSchema } from '../../story/stored.schema.js';
import { toLibraryChanges } from './proposal-change.mapper.js';
import type { PublicationRepository } from './publication.repository.js';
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

/** The publication of what was sealed (SP-80 to SP-85). */
export class PublicationService {
  constructor(
    private readonly attempts: Pick<AttemptService, 'publishSealed'>,
    private readonly records: Pick<
      PublicationRepository,
      keyof PublicationRepository
    >,
    private readonly texts: Pick<
      TextStoreService,
      'prepareText' | 'putText' | 'readText' | 'isScopeErased'
    >,
    private readonly submission: Pick<
      SubmissionCheckService,
      'readProposalTexts'
    >,
    private readonly changes: Pick<LibraryChangeService, 'commit'>,
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'readStoryLibrary'
    >,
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
      // An erased story's texts cannot be read; the locked row decides how the attempt stands.
      if (!(error instanceof StoryErased)) {
        throw error;
      }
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
      const text = await this.texts.readText(tx, storyId, row.textId);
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
    const proposal = readSealedProposal(row.attempt.proposal);
    return proposal && (await this.encodeSealed(row.step, proposal));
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
      // SP-193 also binds a passage given as a workspace file; nothing is stored.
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
    if (step.kind === 'setup') {
      throw new Error('publishing a setup is not built');
    }
    // Checked under the story lock: nothing is written for an erased story (SP-204).
    if (await this.texts.isScopeErased(tx, step.storyId)) {
      throw new PublicationCancelled();
    }
    await requireDeliverable();
    if (sealed === undefined) {
      throw new Error('the sealed proposal does not parse');
    }
    const { proposal } = sealed;
    const libraryEdition = await this.changes.commit(
      tx,
      await this.access.readStoryLibrary(tx, step.storyId, row.attempt.actorId),
      {
        operationId: row.attempt.id,
        changes: toLibraryChanges(proposal, sealed.files),
      },
    );
    const number = step.base + 1;
    const { profile } = captureSchema.parse(step.capture);
    await this.records.savePassage(tx, {
      storyId: step.storyId,
      number,
      title: proposal.title ?? '',
      textId: storedTextId(
        step.storyId,
        await this.texts.putText(tx, step.storyId, sealed.passage),
      ),
      options: proposal.options,
      profileRevision: profile.revision,
      libraryEdition,
      atHand: proposal.atHand,
      stepId: step.id,
    });
    return number;
  }
}
