import type { Tx } from '@offscreen/db';
import type { StoryServices } from '@offscreen/stories';
import type { LibraryService } from '../library/library.service.js';
import type {
  BeginStoryInput,
  ChangePromptInput,
  KeepSetupInput,
  RequestSetupInput,
} from '../schemas/shapes.schema.js';
import type { FundedTransaction } from '../spending/spending.service.js';
import type {
  AdmittedStep,
  StepAdmissionService,
} from '../steps/admission/step-admission.service.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import { Refused } from '../story/story-play.errors.js';
import type { Actor } from '../story/story-play.types.js';
import { nextStepProblems } from '../writing/publication/next-input.rules.js';
import type { SetupRepository } from './setup.repository.js';
import {
  decideAnotherSetup,
  decideFirstPassage,
  decideKeep,
  decidePromptChange,
  isDecisionOpen,
} from './setup.rules.js';

type CurrentSetup = NonNullable<
  Awaited<ReturnType<SetupRepository['findCurrent']>>
>;

/**
 * What a participant may do before the story begins, each decided under the story's lock inside
 * the caller's transaction (SP-382). A refusal is thrown, so nothing of the command is kept.
 */
export class StorySetupService {
  constructor(
    private readonly access: Pick<
      StoryAccessService,
      'lockForPlay' | 'readConfiguration' | 'readMode'
    >,
    private readonly admission: Pick<
      StepAdmissionService,
      'findOpeningStep' | 'openSetup' | 'openAfterSetup' | 'readPolicy'
    >,
    private readonly records: Pick<SetupRepository, keyof SetupRepository>,
    private readonly configurations: Pick<
      StoryServices['configurations'],
      'changeDirection'
    >,
    private readonly library: Pick<LibraryService, 'readAtHandWithin'>,
  ) {}

  async openAnother(
    funding: FundedTransaction,
    actor: Actor,
    { storyId, stepId, maximum }: RequestSetupInput,
  ): Promise<AdmittedStep> {
    const { tx } = funding;
    await this.access.lockForPlay(tx, actor, storyId);
    const named = await this.records.findStepNumber(tx, storyId, stepId);
    const decision = decideAnotherSetup({
      named,
      successor:
        named === undefined
          ? undefined
          : await this.records.findStepId(tx, storyId, named + 1),
      begun: await this.hasBegun(tx, storyId),
      beingWritten: await this.records.isBeingWritten(tx, storyId),
    });
    if (decision.kind === 'refused') {
      throw new Refused({ refused: decision.refused });
    }
    if (decision.kind === 'repeated') {
      return { stepId: decision.stepId };
    }
    const opened = await this.admission.openSetup(funding, actor, {
      storyId,
      maximum,
    });
    return { stepId: opened.stepId, newAttemptId: opened.attemptId };
  }

  /** The text that is current already is answered with its revision (SP-369). */
  async changePrompt(
    tx: Tx,
    actor: Actor,
    { storyId, revision, prompt }: ChangePromptInput,
  ): Promise<{ readonly revision: number }> {
    await this.access.lockForPlay(tx, actor, storyId);
    const current = await this.access.readConfiguration(tx, storyId);
    const decision = decidePromptChange({
      same: current.direction === prompt,
      named: revision,
      current: current.configurationRevision,
      begun: await this.hasBegun(tx, storyId),
      beingWritten: await this.records.isBeingWritten(tx, storyId),
    });
    if (decision.kind === 'refused') {
      throw new Refused({ refused: decision.refused });
    }
    return decision.kind === 'repeated'
      ? { revision: current.configurationRevision }
      : await this.savePrompt(tx, { storyId, revision, prompt });
  }

  /** Keeping closes an open decision, starts nothing and costs nothing (SP-367). */
  async keep(
    tx: Tx,
    actor: Actor,
    { storyId, setup, revision }: KeepSetupInput,
  ): Promise<{ readonly setup: number }> {
    await this.access.lockForPlay(tx, actor, storyId);
    const latest = await this.records.findCurrent(tx, storyId);
    const current = await this.access.readConfiguration(tx, storyId);
    const decision = decideKeep({
      setup,
      revision,
      keptFor: await this.records.findKeptRevision(tx, storyId, setup),
      latest: latest?.number,
      current: current.configurationRevision,
      begun: await this.hasBegun(tx, storyId),
      beingWritten: await this.records.isBeingWritten(tx, storyId),
      decisionOpen: await this.readDecisionOpen(tx, storyId, latest),
    });
    if (decision.kind === 'refused') {
      throw new Refused({ refused: decision.refused });
    }
    if (decision.kind === 'keep') {
      await this.requireFit(tx, storyId);
      await this.records.saveKeptRevision(tx, storyId, setup, revision);
    }
    return { setup };
  }

  async openFirstPassage(
    funding: FundedTransaction,
    actor: Actor,
    { storyId, setup, maximum }: BeginStoryInput,
  ): Promise<AdmittedStep> {
    const { tx } = funding;
    await this.access.lockForPlay(tx, actor, storyId);
    const latest = await this.records.findCurrent(tx, storyId);
    const opening = await this.admission.findOpeningStep(tx, storyId);
    const decision = decideFirstPassage({
      opening: opening?.id,
      setup,
      latest: latest?.number,
      beingWritten: await this.records.isBeingWritten(tx, storyId),
      decisionOpen: await this.readDecisionOpen(tx, storyId, latest),
    });
    if (decision.kind === 'refused') {
      throw new Refused({ refused: decision.refused });
    }
    if (decision.kind === 'repeated') {
      return { stepId: decision.stepId };
    }
    const opened = await this.admission.openAfterSetup(funding, actor, {
      storyId,
      maximum,
    });
    return { stepId: opened.stepId, newAttemptId: opened.attemptId };
  }

  private async hasBegun(tx: Tx, storyId: string): Promise<boolean> {
    return (await this.admission.findOpeningStep(tx, storyId)) !== undefined;
  }

  /** SP-366: nothing is stored for it; without a current setup there is nothing to decide. */
  private async readDecisionOpen(
    tx: Tx,
    storyId: string,
    setup: CurrentSetup | undefined,
  ): Promise<boolean> {
    if (setup === undefined) {
      return false;
    }
    const { writtenRevision, keptForRevision } = setup;
    return isDecisionOpen({
      current: await this.readPrompt(tx, storyId),
      written: await this.readPrompt(tx, storyId, writtenRevision),
      kept:
        keptForRevision === null
          ? undefined
          : await this.readPrompt(tx, storyId, keptForRevision),
    });
  }

  /** The Story Prompt of the revision asked for, or else the current one. */
  private async readPrompt(
    tx: Tx,
    storyId: string,
    revision?: number,
  ): Promise<string> {
    const { direction } = await this.access.readConfiguration(
      tx,
      storyId,
      revision,
    );
    return direction;
  }

  /** Stories saves it; only what a creation would refuse is left for it to refuse (STY-76). */
  private async savePrompt(
    tx: Tx,
    { storyId, revision, prompt }: ChangePromptInput,
  ): Promise<{ readonly revision: number }> {
    const saved = await this.configurations.changeDirection(tx, {
      storyId,
      expectedRevision: revision,
      direction: prompt,
    });
    if (saved.kind !== 'saved') {
      throw new Refused({
        refused:
          saved.kind === 'invalid-input' ? 'invalid_request' : 'out_of_date',
      });
    }
    return { revision: saved.configurationRevision };
  }

  /** SP-381: the first passage could still be given the documents at hand with the new prompt. */
  private async requireFit(tx: Tx, storyId: string): Promise<void> {
    const mode = await this.access.readMode(tx, storyId);
    const problems = nextStepProblems(
      {
        capture: await this.access.readConfiguration(tx, storyId),
        policy: this.admission.readPolicy('opening', mode),
        atHand: await this.library.readAtHandWithin(tx, storyId, 0),
      },
      [],
      undefined,
    );
    if (problems.length > 0) {
      throw new Refused({ refused: 'setup_too_large' });
    }
  }
}
