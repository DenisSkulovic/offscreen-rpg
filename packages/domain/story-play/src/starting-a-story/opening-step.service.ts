import { randomUUID } from 'node:crypto';
import type { Tx } from '@offscreen/db';
import { createStoryTransactionServices } from '@offscreen/stories';
import type { AttemptAdmissionService } from '../admitting-an-attempt/attempt-admission.service.js';
import type { FundedTransaction } from '../spending/spending.service.js';
import type { StoryAccessService } from '../story-access/story-access.service.js';
import type {
  StorySetting,
  StorySettingRepository,
} from '../story-setting/story-setting.repository.js';
import type { Actor } from '../story-play.types.js';
import type { OpeningStepRepository } from './opening-step.repository.js';

const { captures } = createStoryTransactionServices();

/** The story a start opens, as the participant asked for it. */
export interface Opening extends StorySetting {
  readonly storyId: string;
  /** The most the participant agreed to spend on the step. */
  readonly maximum: string;
}

/** Gives a story its opening step, once: a repeated start finds the one that is there. */
export class OpeningStepService {
  constructor(
    private readonly access: StoryAccessService,
    private readonly settings: StorySettingRepository,
    private readonly steps: OpeningStepRepository,
    private readonly attempts: AttemptAdmissionService,
  ) {}

  /** What an earlier start gave the story; refused to a participant who may no longer play it (SP-99). */
  async findEarlier(tx: Tx, actor: Actor, storyId: string) {
    await this.access.lockForPlay(tx, actor, storyId);
    const setting = await this.settings.find(tx, storyId);
    const step = await this.steps.find(tx, storyId);
    return { setting, stepId: step?.id ?? null };
  }

  /** A refusal is thrown, so the story just created is rolled back with everything else. */
  async open(
    funding: FundedTransaction,
    actor: Actor,
    { storyId, mode, inspect, maximum }: Opening,
  ): Promise<{ readonly stepId: string; readonly attemptId: string }> {
    const { tx } = funding;
    const kind = 'opening';
    this.attempts.requireAdmissible({ kind, mode, maximum, inspect });

    await this.access.lockStory(tx, storyId);
    const configuration = await captures.readForAdmission(tx, storyId, 1);
    await this.settings.save(tx, storyId, { mode, inspect });
    const stepId = randomUUID();
    await this.steps.save(tx, { stepId, storyId, configuration });

    const attemptId = await this.attempts.admit(funding, actor, {
      storyId,
      stepId,
      number: 1,
      kind,
      mode,
    });
    return { stepId, attemptId };
  }
}
