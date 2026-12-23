import { randomUUID } from 'node:crypto';
import type { ConfigurationCaptureService } from '@offscreen/stories';
import type { AttemptAdmissionService } from '../admitting-an-attempt/attempt-admission.service.js';
import type { ChooseInput } from '../schemas/shapes.js';
import type { FundedTransaction } from '../spending/spending.service.js';
import { Refused } from '../story-play.errors.js';
import type { Actor } from '../story-play.types.js';
import type { StorySettingRepository } from '../story-setting/story-setting.repository.js';
import type { ChoiceRepository } from './choice.repository.js';
import { choiceRefusal, findRepeatedStep } from './choose-option.rules.js';

/** The step a choice led to; it has a new attempt only when this call opened it. */
export interface ContinuationStep {
  readonly stepId: string;
  readonly newAttemptId?: string;
}

/** Continues a story from an option of its latest passage, once (SP-21 to SP-23). */
export class ContinuationStepService {
  constructor(
    private readonly choices: Pick<
      ChoiceRepository,
      'find' | 'findLatestPassage' | 'save'
    >,
    private readonly settings: Pick<StorySettingRepository, 'readMode'>,
    private readonly attempts: Pick<
      AttemptAdmissionService,
      'requireAdmissible' | 'admit'
    >,
    private readonly captures: Pick<
      ConfigurationCaptureService,
      'readForAdmission'
    >,
  ) {}

  /** The same choice again finds its step before anything else is asked of it (SP-22). */
  async continueFrom(
    funding: FundedTransaction,
    actor: Actor,
    choice: ChooseInput,
  ): Promise<ContinuationStep> {
    const { tx } = funding;
    const { storyId, passage } = choice;
    const made = await this.choices.find(tx, storyId, passage);
    const repeatedStepId = findRepeatedStep(choice, made);
    if (repeatedStepId !== undefined) {
      return { stepId: repeatedStepId };
    }

    const latest = await this.choices.findLatestPassage(tx, storyId);
    const refusal = choiceRefusal(choice, latest, made);
    if (refusal !== undefined) {
      throw new Refused(refusal);
    }
    return await this.openStep(funding, actor, choice);
  }

  private async openStep(
    funding: FundedTransaction,
    actor: Actor,
    { storyId, passage, option, maximum }: ChooseInput,
  ): Promise<ContinuationStep> {
    const { tx } = funding;
    const kind = 'continuation';
    const mode = await this.settings.readMode(tx, storyId);
    this.attempts.requireAdmissible({ kind, mode, maximum });

    const configuration = await this.captures.readForAdmission(tx, storyId);
    const stepId = randomUUID();
    const choice = { storyId, passage, option, actorId: actor.userId, stepId };
    await this.choices.save(tx, choice, configuration);

    const newAttemptId = await this.attempts.admit(funding, actor, {
      storyId,
      stepId,
      number: 1,
      kind,
      mode,
    });
    return { stepId, newAttemptId };
  }
}
