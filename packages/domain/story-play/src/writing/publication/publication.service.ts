import type { Tx } from '@offscreen/db';
import type { LibraryChangeService } from '@offscreen/library';
import type { PreparedText } from '@offscreen/text-versioning/store';
import type { StepRow, PublishOutcome } from '../../attempts/attempt.types.js';
import type { AttemptService } from '../../attempts/attempt.service.js';
import { paragraphsOf } from '../../schemas/paragraphs.rules.js';
import {
  readSealedProposal,
  readSealedSetup,
} from '../../schemas/proposal.rules.js';
import {
  PASSAGE_UNITS,
  type Proposal,
  type SetupProposal,
  type Submission,
} from '../../schemas/proposal.schema.js';
import type { CallTally } from '../../story/attempt-end.types.js';
import type { StoryAccessService } from '../../story/story-access.service.js';
import { StoryErased } from '../../story/story-play.errors.js';
import { toLibraryChanges } from './proposal-change.mapper.js';
import type { PublicationRepository } from './publication.repository.js';
import type { PublishedPassageService } from './published-passage.service.js';
import type {
  ProposalTexts,
  SubmissionCheckService,
} from './submission-check.service.js';

/** A sealed proposal and its texts, the passage encoded so that no codec work runs under a lock. */
type Sealed = { readonly files: ProposalTexts['files'] } & (
  | {
      readonly proposal: Proposal;
      readonly passage: PreparedText;
      readonly paragraphs: number;
    }
  | { readonly proposal: SetupProposal; readonly passage?: undefined }
);

/** The publication of what was sealed (SP-80 to SP-85). */
export class PublicationService {
  constructor(
    private readonly attempts: Pick<AttemptService, 'publishSealed'>,
    private readonly records: Pick<
      PublicationRepository,
      keyof PublicationRepository
    >,
    private readonly submission: Pick<
      SubmissionCheckService,
      'readProposalTexts'
    >,
    private readonly changes: Pick<LibraryChangeService, 'commit'>,
    private readonly access: Pick<StoryAccessService, 'readStoryLibrary'>,
    private readonly passages: Pick<
      PublishedPassageService,
      'prepare' | 'refuseErased' | 'savePassage' | 'saveSetup'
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

  /** None for an attempt that is not sealed; its state is checked again on the locked row, and a sealed proposal no longer changes. */
  private async readSealedTexts(
    attemptId: string,
  ): Promise<Sealed | undefined> {
    const row = await this.records.findSealed(attemptId);
    if (row?.attempt.state !== 'sealed') {
      return undefined;
    }
    const read =
      row.step.kind === 'setup' ? readSealedSetup : readSealedProposal;
    const proposal: Submission | undefined = read(row.attempt.proposal);
    return proposal && (await this.encodeSealed(row.step, proposal));
  }

  private async encodeSealed(
    step: StepRow['step'],
    proposal: Submission,
  ): Promise<Sealed> {
    const { passage, files } = await this.submission.readProposalTexts(
      step,
      proposal,
    );
    if (!('passage' in proposal)) {
      return { proposal, files };
    }
    if (passage.length > PASSAGE_UNITS) {
      // SP-193 also binds a passage given as a workspace file; nothing is stored.
      throw new Error('the sealed passage exceeds the passage length limit');
    }
    return {
      proposal,
      passage: await this.passages.prepare(passage),
      paragraphs: paragraphsOf(passage).length,
      files,
    };
  }

  /**
   * The documents to the Library, then the passage or the setup; returns its number: a passage's is
   * one past its base, a setup's that of its step.
   */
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
    await this.passages.refuseErased(tx, step.storyId);
    await requireDeliverable();
    if (sealed === undefined) {
      throw new Error('the sealed proposal does not parse');
    }
    const libraryEdition = await this.changes.commit(
      tx,
      await this.access.readStoryLibrary(tx, step.storyId, row.attempt.actorId),
      {
        operationId: row.attempt.id,
        changes: toLibraryChanges(sealed.proposal, sealed.files),
      },
    );
    return sealed.passage === undefined
      ? await this.passages.saveSetup(tx, step, {
          atHand: sealed.proposal.atHand,
          libraryEdition,
        })
      : await this.passages.savePassage(tx, step, {
          ...sealed,
          libraryEdition,
        });
  }
}
