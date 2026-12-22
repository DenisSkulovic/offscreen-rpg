import type { AttemptLaunchService } from '../admitting-an-attempt/attempt-launch.service.js';
import { chooseInputSchema } from '../schemas/shapes.js';
import type { SpendingService } from '../spending/spending.service.js';
import type { StoryAccessService } from '../story-access/story-access.service.js';
import type { Actor, Result } from '../story-play.types.js';
import type { ContinuationStepService } from './continuation-step.service.js';

export interface ChosenOption {
  readonly stepId: string;
  /** True when this choice was made before and the step it opened then is the answer. */
  readonly replayed: boolean;
}

/** Lets a participant choose what happens next, and sends the Storyteller to write it. */
export class ChooseOptionService {
  constructor(
    private readonly spending: SpendingService,
    private readonly access: Pick<StoryAccessService, 'lockForPlay'>,
    private readonly continuations: Pick<
      ContinuationStepService,
      'continueFrom'
    >,
    private readonly launcher: Pick<AttemptLaunchService, 'launch'>,
  ) {}

  async choose(actor: Actor, request: unknown): Promise<Result<ChosenOption>> {
    const parsed = chooseInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_input' };
    }
    const choice = parsed.data;

    const step = await this.spending.inTransaction(async (funding) => {
      await this.access.lockForPlay(funding.tx, actor, choice.storyId);
      return await this.continuations.continueFrom(funding, actor, choice);
    });
    if ('refused' in step) {
      return step;
    }

    const { stepId, newAttemptId } = step;
    if (newAttemptId !== undefined) {
      await this.launcher.launch(choice.storyId, newAttemptId);
    }
    return { stepId, replayed: newAttemptId === undefined };
  }
}
