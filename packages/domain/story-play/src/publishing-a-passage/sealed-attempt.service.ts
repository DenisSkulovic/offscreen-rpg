import { lockStoryRoot } from '@offscreen/stories';
import { scopeErased } from '@offscreen/text-versioning/store';
import type { StepRow } from '../publication/publish-proposal.js';
import type { SealedTexts } from '../publication/sealed-texts.js';
import { checkProposal } from '../schemas/proposal.js';
import type { AttemptOperationService } from '../spending/attempt-operation.service.js';
import type { FundedTransaction } from '../spending/spending.service.js';
import type { StoryAccessService } from '../story-access/story-access.service.js';
import type { AttemptRunRepository } from '../writing-a-passage/attempt-run.repository.js';
import type { ProposalDeliveryService } from './proposal-delivery.service.js';
import { PublicationCancelled } from './publish-passage.errors.js';
import {
  decideAfterClose,
  decideDelivery,
  settledOutcome,
  type PublishOutcome,
} from './publish-passage.rules.js';

/** How a sealed attempt stands once its publication has been tried. */
export interface EndedAttempt {
  readonly outcome: PublishOutcome;
  /** Absent when there is no such attempt. */
  readonly storyId?: string;
  /** This call published or fenced the attempt; a repeat only reads what an earlier one did (SP-224). */
  readonly endedAttempt: boolean;
}

/** Ends a sealed attempt inside a publication's transaction: its passage is delivered, or it is fenced. */
export class SealedAttemptService {
  constructor(
    private readonly attempts: Pick<
      AttemptRunRepository,
      'find' | 'readSealedTexts' | 'findStoryId' | 'lockWithStep' | 'markFenced'
    >,
    private readonly access: StoryAccessService,
    private readonly operations: AttemptOperationService,
    private readonly proposals: Pick<ProposalDeliveryService, 'deliver'>,
  ) {}

  /** None for an attempt that is not sealed; the locked row is checked again in the transaction. */
  async readTexts(attemptId: string): Promise<SealedTexts | undefined> {
    const row = await this.attempts.find(attemptId);
    if (row?.attempt.state !== 'sealed') {
      return undefined;
    }
    const checked = checkProposal(row.attempt.proposal);
    return checked.ok
      ? await this.attempts.readSealedTexts(row.step, checked.proposal)
      : undefined;
  }

  /** The story is locked before the attempt, and nothing is decided before both are (SP-80, SP-85). */
  async end(
    funding: FundedTransaction,
    attemptId: string,
    execution: string,
    texts: SealedTexts | undefined,
  ): Promise<EndedAttempt> {
    const { tx } = funding;
    const storyId = await this.attempts.findStoryId(tx, attemptId);
    if (storyId === undefined) {
      return { outcome: { state: 'refused' }, endedAttempt: false };
    }
    await lockStoryRoot(tx, storyId);
    const row = await this.attempts.lockWithStep(tx, attemptId);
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
    await this.attempts.markFenced(funding.tx, attempt.id);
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
    const passage = await this.proposals.deliver(tx, row, {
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
}
