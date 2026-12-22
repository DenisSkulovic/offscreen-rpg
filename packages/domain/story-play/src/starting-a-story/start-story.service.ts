import type { Tx } from '@offscreen/db';
import type { AttemptLaunchService } from '../admitting-an-attempt/attempt-launch.service.js';
import { startInputSchema, type StartInput } from '../schemas/shapes.js';
import type {
  FundedTransaction,
  SpendingService,
} from '../spending/spending.service.js';
import type { Actor, Refusal, Result } from '../story-play.types.js';
import type { OpeningStepService } from './opening-step.service.js';
import { repeatedStartRefusal } from './start-story.rules.js';
import type {
  CreatedStory,
  StoryCreationService,
} from './story-creation.service.js';

export interface StartedStory {
  readonly storyId: string;
  readonly stepId: string | null;
  /** True when this start was made before and the story it made then is the answer. */
  readonly replayed: boolean;
}

/** What the transaction leaves behind; a repeated start has no new attempt to launch. */
interface SavedStart extends StartedStory {
  readonly newAttemptId?: string;
}

/** Starts a story: creates it, opens its first step and sends the Storyteller to write it. */
export class StartStoryService {
  constructor(
    private readonly spending: SpendingService,
    private readonly stories: Pick<
      StoryCreationService,
      'findProfile' | 'create'
    >,
    private readonly openings: Pick<OpeningStepService, 'findEarlier' | 'open'>,
    private readonly launcher: Pick<AttemptLaunchService, 'launch'>,
  ) {}

  /** The story and its first step are saved together, in one transaction, or not at all (SP-15). */
  async start(actor: Actor, request: unknown): Promise<Result<StartedStory>> {
    const parsed = startInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_input' };
    }
    const input = parsed.data;

    const outcome = await this.spending.inTransaction(async (funding) => {
      const story = await this.createStory(funding.tx, actor, input);
      if ('refused' in story) {
        return story;
      }
      const { storyId, replayed } = story;
      return replayed
        ? await this.repeatEarlierStart(funding.tx, actor, input, storyId)
        : await this.openFirstStep(funding, actor, input, storyId);
    });
    if ('refused' in outcome) {
      return outcome;
    }

    const { newAttemptId, ...started } = outcome;
    if (newAttemptId !== undefined) {
      await this.launcher.launch(started.storyId, newAttemptId);
    }
    return started;
  }

  /** A profile the participant named must exist before anything is created (SP-12). */
  private async createStory(
    tx: Tx,
    actor: Actor,
    input: StartInput,
  ): Promise<CreatedStory | Refusal> {
    const profile = await this.stories.findProfile(tx, input.profile);
    if (profile === undefined) {
      return { refused: 'profile_unavailable' };
    }
    return await this.stories.create(tx, actor, { ...input, profile });
  }

  /** Answers with the step of the earlier start, or refuses if this one asks for something else (SP-16). */
  private async repeatEarlierStart(
    tx: Tx,
    actor: Actor,
    input: StartInput,
    storyId: string,
  ): Promise<Result<SavedStart>> {
    const earlier = await this.openings.findEarlier(tx, actor, storyId);
    const refusal = repeatedStartRefusal(input, earlier.setting);
    return refusal ?? { storyId, stepId: earlier.stepId, replayed: true };
  }

  private async openFirstStep(
    funding: FundedTransaction,
    actor: Actor,
    { mode, maximum, inspect }: StartInput,
    storyId: string,
  ): Promise<SavedStart> {
    const { stepId, attemptId } = await this.openings.open(funding, actor, {
      storyId,
      mode,
      inspect: inspect === true,
      maximum,
    });
    return { storyId, stepId, replayed: false, newAttemptId: attemptId };
  }
}
