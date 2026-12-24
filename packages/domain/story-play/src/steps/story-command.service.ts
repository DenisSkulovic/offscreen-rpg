import type { Tx } from '@offscreen/db';
import { StoryCreationRefused, type StoryServices } from '@offscreen/stories';
import { UNTITLED_STORY_TITLE } from '@offscreen/stories/schemas';
import type { ProfilePin, ProfilePinService } from '@offscreen/storyteller';
import {
  chooseInputSchema,
  retryInputSchema,
  startInputSchema,
  type StartInput,
} from '../schemas/shapes.schema.js';
import type {
  FundedTransaction,
  SpendingService,
} from '../spending/spending.service.js';
import type { StoryHostClient } from '../story/story-host.client.js';
import { Refused } from '../story/story-play.errors.js';
import type { Actor, Refusal, Result } from '../story/story-play.types.js';
import type {
  NextAttempt,
  StepAdmissionService,
} from './admission/step-admission.service.js';
import {
  abandonedCreationRefusal,
  declinedCreationRefusal,
  repeatedStartRefusal,
} from './story-command.rules.js';

export interface StartedStory {
  readonly storyId: string;
  readonly stepId: string | null;
  /** True when this start was made before and the story it made then is the answer. */
  readonly replayed: boolean;
}

export interface ChosenOption {
  readonly stepId: string;
  /** True when this choice was made before and the step it opened then is the answer. */
  readonly replayed: boolean;
}

/** What the transaction leaves behind; a repeated start has no new attempt to launch. */
interface SavedStart extends StartedStory {
  readonly newAttemptId?: string;
}

/** `replayed` when the same start created this story before. */
interface CreatedStory {
  readonly storyId: string;
  readonly replayed: boolean;
}

/**
 * A participant's paid commands: each parses, saves in one finance transaction and then sends the
 * Storyteller to write.
 */
export class StoryCommandService {
  constructor(
    private readonly spending: Pick<SpendingService, 'inTransaction'>,
    private readonly creation: Pick<
      StoryServices['creation'],
      'createInTransaction'
    >,
    private readonly profiles: Pick<ProfilePinService, 'findPin'>,
    private readonly steps: Pick<
      StepAdmissionService,
      'openFirst' | 'findEarlierStart' | 'continueFrom' | 'retry'
    >,
    private readonly host: Pick<StoryHostClient, 'launchAttempt'>,
  ) {}

  /** The story and its first step are saved together, in one transaction, or not at all (SP-15). */
  async start(actor: Actor, request: unknown): Promise<Result<StartedStory>> {
    const parsed = startInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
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
      await this.host.launchAttempt(started.storyId, newAttemptId);
    }
    return started;
  }

  async choose(actor: Actor, request: unknown): Promise<Result<ChosenOption>> {
    const parsed = chooseInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }
    const choice = parsed.data;

    const step = await this.spending.inTransaction(
      async (funding) => await this.steps.continueFrom(funding, actor, choice),
    );
    if ('refused' in step) {
      return step;
    }

    const { stepId, newAttemptId } = step;
    if (newAttemptId !== undefined) {
      await this.host.launchAttempt(choice.storyId, newAttemptId);
    }
    return { stepId, replayed: newAttemptId === undefined };
  }

  async retry(actor: Actor, request: unknown): Promise<Result<NextAttempt>> {
    const parsed = retryInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }
    const failed = parsed.data;

    const next = await this.spending.inTransaction(
      async (funding) => await this.steps.retry(funding, actor, failed),
    );
    if ('refused' in next) {
      return next;
    }

    if (!next.replayed) {
      await this.host.launchAttempt(failed.storyId, next.attemptId);
    }
    return next;
  }

  /** A profile the participant named must exist before anything is created (SP-12). */
  private async createStory(
    tx: Tx,
    actor: Actor,
    input: StartInput,
  ): Promise<CreatedStory | Refusal> {
    const profile = await this.findProfile(tx, input.profile);
    if (profile === undefined) {
      return { refused: 'profile_unavailable' };
    }
    return await this.create(tx, actor, { ...input, profile });
  }

  /** The exact profile revision the participant named, or none when it does not exist (SP-12). */
  private async findProfile(
    tx: Tx,
    profile: StartInput['profile'],
  ): Promise<ProfilePin | 'default' | undefined> {
    return profile === undefined
      ? 'default'
      : await this.profiles.findPin(tx, {
          profileId: profile.id,
          revision: profile.revision,
        });
  }

  /** The client key makes this repeatable: the same start again finds the story it made before (SP-16). */
  private async create(
    tx: Tx,
    actor: Actor,
    story: Omit<StartInput, 'profile'> & {
      readonly profile: ProfilePin | 'default';
    },
  ): Promise<CreatedStory | Refusal> {
    try {
      const creation = await this.creation.createInTransaction(tx, actor, {
        operationId: story.clientKey,
        title: UNTITLED_STORY_TITLE,
        profile: story.profile,
        direction: story.prompt,
        references: story.references ?? [],
        ...(story.storytellerPrompt !== undefined && {
          storytellerPrompt: story.storytellerPrompt,
        }),
      });
      return creation.kind === 'created'
        ? creation
        : declinedCreationRefusal(creation.kind);
    } catch (error) {
      if (error instanceof StoryCreationRefused) {
        throw new Refused(abandonedCreationRefusal(error));
      }
      throw error;
    }
  }

  /** Answers with the step of the earlier start, or refuses if this one asks for something else (SP-16). */
  private async repeatEarlierStart(
    tx: Tx,
    actor: Actor,
    input: StartInput,
    storyId: string,
  ): Promise<Result<SavedStart>> {
    const earlier = await this.steps.findEarlierStart(tx, actor, storyId);
    const refusal = repeatedStartRefusal(input, earlier.setting);
    return refusal ?? { storyId, stepId: earlier.stepId, replayed: true };
  }

  private async openFirstStep(
    funding: FundedTransaction,
    actor: Actor,
    { mode, maximum, inspect }: StartInput,
    storyId: string,
  ): Promise<SavedStart> {
    const { stepId, attemptId } = await this.steps.openFirst(funding, actor, {
      storyId,
      mode,
      inspect: inspect === true,
      maximum,
    });
    return { storyId, stepId, replayed: false, newAttemptId: attemptId };
  }
}
