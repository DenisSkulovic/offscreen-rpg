import { lockStoryRoot } from '@offscreen/stories';
import { scopeErased } from '@offscreen/text-versioning/store';
import type { CallTally } from '../attempt-end.types.js';
import type { StepRow } from '../publication/publish-proposal.js';
import type { SealedTexts } from '../publication/sealed-texts.js';
import { checkProposal } from '../schemas/proposal.js';
import type { AttemptOperationService } from '../spending/attempt-operation.service.js';
import type { FundedTransaction } from '../spending/spending.service.js';
import type { StoryAccessService } from '../story-access/story-access.service.js';
import { StoryErased } from '../text.js';
import type { AttemptReportService } from '../writing-a-passage/attempt-report.service.js';
import type { PublicationRepository } from './publication.repository.js';
import { PublicationCancelled } from './publish-passage.errors.js';
import {
  decideAfterClose,
  decideDelivery,
  describeUncommitted,
  settledOutcome,
  type PublishOutcome,
} from './publish-passage.rules.js';

/** A publication that committed. */
interface Publication {
  readonly outcome: PublishOutcome;
  /** Absent when there is no such attempt. */
  readonly storyId?: string;
  /** This call published or fenced the attempt; a repeat only reads what an earlier one did (SP-224). */
  readonly endedAttempt: boolean;
}

/** Publishes the passage a sealed attempt submitted, once (SP-80 to SP-85). */
export class PublishPassageService {
  constructor(
    private readonly operations: AttemptOperationService,
    private readonly publications: Pick<
      PublicationRepository,
      | 'find'
      | 'readTexts'
      | 'findStoryId'
      | 'lock'
      | 'markFenced'
      | 'savePassage'
    >,
    private readonly access: StoryAccessService,
    private readonly reports: Pick<
      AttemptReportService,
      'announce' | 'reportEnd'
    >,
  ) {}

  /** `tally` counts the tool calls of the run that ends here, for the report (SP-227). */
  async publish(
    attemptId: string,
    execution: string,
    tally?: Readonly<CallTally>,
  ): Promise<PublishOutcome> {
    const publication = await this.commitPublication(attemptId, execution);
    if (publication === 'cancelled') {
      return { state: 'cancelled' };
    }
    await this.tell(attemptId, publication, tally);
    return publication.outcome;
  }

  /** The proposal's texts are read and encoded first, so that this work holds no lock. */
  private async commitPublication(
    attemptId: string,
    execution: string,
  ): Promise<Publication | 'cancelled'> {
    try {
      const texts = await this.readSealedTexts(attemptId);
      return await this.operations.inTransaction(
        (funding) =>
          this.endSealedAttempt(funding, attemptId, execution, texts),
        describeUncommitted,
      );
    } catch (error) {
      if (
        error instanceof PublicationCancelled ||
        error instanceof StoryErased
      ) {
        return 'cancelled';
      }
      throw error;
    }
  }

  /** None for an attempt that is not sealed; the locked row is checked again in the transaction. */
  private async readSealedTexts(
    attemptId: string,
  ): Promise<SealedTexts | undefined> {
    const row = await this.publications.find(attemptId);
    if (row?.attempt.state !== 'sealed') {
      return undefined;
    }
    const checked = checkProposal(row.attempt.proposal);
    return checked.ok
      ? await this.publications.readTexts(row.step, checked.proposal)
      : undefined;
  }

  private async endSealedAttempt(
    funding: FundedTransaction,
    attemptId: string,
    execution: string,
    texts: SealedTexts | undefined,
  ): Promise<Publication> {
    const { tx } = funding;
    const storyId = await this.publications.findStoryId(tx, attemptId);
    if (storyId === undefined) {
      return { outcome: { state: 'refused' }, endedAttempt: false };
    }
    await lockStoryRoot(tx, storyId);
    const row = await this.publications.lock(tx, attemptId);
    if (row === undefined) {
      return { outcome: { state: 'refused' }, storyId, endedAttempt: false };
    }

    const settled = settledOutcome(row.attempt, row.step, execution);
    if (settled !== undefined) {
      return { outcome: settled, storyId, endedAttempt: false };
    }
    const actor = { userId: row.attempt.actorId };
    if (!(await this.access.mayPlay(tx, actor, storyId))) {
      await this.fence(funding, row, execution);
      return { outcome: { state: 'fenced' }, storyId, endedAttempt: true };
    }
    const passage = await this.deliver(funding, row, execution, texts);
    const outcome = { state: 'published', passage } as const;
    return { outcome, storyId, endedAttempt: true };
  }

  /** The participant may no longer play: nothing is published and the money is closed as failed (SP-85). */
  private async fence(
    funding: FundedTransaction,
    { attempt }: StepRow,
    execution: string,
  ): Promise<void> {
    await this.publications.markFenced(funding.tx, attempt.id);
    const closed = await this.operations.close(funding, {
      operationId: attempt.operationId,
      execution,
      outcome: 'failed',
    });
    if (closed !== 'closed') {
      throw new Error(`fenced close refused: ${closed}`);
    }
  }

  /** Saves the passage and closes the money as delivered, both or neither (SP-80). */
  private async deliver(
    funding: FundedTransaction,
    row: StepRow,
    execution: string,
    texts: SealedTexts | undefined,
  ): Promise<number> {
    const { tx } = funding;
    const { operationId, proposal } = row.attempt;
    // Checked under the story lock: nothing is written for an erased story (SP-204).
    if (await scopeErased(tx, row.step.storyId)) {
      throw new PublicationCancelled();
    }
    const ready = await this.operations.readDeliverability(
      funding,
      operationId,
    );
    if (decideDelivery(ready) === 'cancel') {
      throw new PublicationCancelled();
    }
    const checked = checkProposal(proposal);
    if (!checked.ok || texts === undefined) {
      throw new Error('the sealed proposal does not parse');
    }
    const passage = await this.publications.savePassage(tx, row, {
      proposal: checked.proposal,
      texts,
    });
    const closed = await this.operations.close(funding, {
      operationId,
      execution,
      outcome: 'delivered',
    });
    if (decideAfterClose(closed) === 'cancel') {
      throw new PublicationCancelled();
    }
    return passage;
  }

  /** A published or fenced step changes what the readers see (SP-180); its end is reported once (SP-224). */
  private async tell(
    attemptId: string,
    { outcome, storyId, endedAttempt }: Publication,
    tally: Readonly<CallTally> | undefined,
  ): Promise<void> {
    const { state } = outcome;
    if (
      storyId !== undefined &&
      (state === 'published' || state === 'fenced')
    ) {
      await this.reports.announce(storyId);
    }
    if (endedAttempt) {
      await this.reports.reportEnd(
        attemptId,
        state === 'fenced'
          ? { outcome: 'failed', reason: 'cancelled', tally }
          : { outcome: 'published', tally },
      );
    }
  }
}
