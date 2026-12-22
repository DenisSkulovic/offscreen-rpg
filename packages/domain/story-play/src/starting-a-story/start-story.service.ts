import { randomUUID } from 'node:crypto';
import {
  createStoryInTransaction,
  lockStoryRoot,
  readCaptureForAdmission,
  StoryCreationRefused,
} from '@offscreen/stories';
import { UNTITLED_STORY_TITLE } from '@offscreen/stories/schemas';
import { readRevisionPin, type ProfilePin } from '@offscreen/storyteller';
import type { Tx } from '@offscreen/db';
import type { AttemptAdmissionService } from '../admitting-an-attempt/attempt-admission.service.js';
import type { AttemptLaunchService } from '../admitting-an-attempt/attempt-launch.service.js';
import { mayPlay } from '../commands/story.js';
import { refuse } from '../refusal.mapper.js';
import { startInputSchema, type StartInput } from '../schemas/shapes.js';
import type {
  FundedTransaction,
  SpendingService,
} from '../spending/spending.service.js';
import { Refused } from '../story-play.errors.js';
import type { Actor, Refusal, Result } from '../story-play.types.js';
import {
  abandonedCreationRefusal,
  declinedCreationRefusal,
  repeatedStartRefusal,
} from './start-story.rules.js';
import type { StoryOpeningRepository } from './story-opening.repository.js';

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
    private readonly openings: StoryOpeningRepository,
    private readonly attempts: AttemptAdmissionService,
    private readonly launcher: AttemptLaunchService,
  ) {}

  /** The story and its first step are saved together, in one transaction, or not at all (SP-15). */
  async start(actor: Actor, request: unknown): Promise<Result<StartedStory>> {
    const parsed = startInputSchema.safeParse(request);
    if (!parsed.success) {
      return refuse('invalid_input');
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

  /** The client key makes this repeatable: the same start again finds the story it made before (SP-16). */
  private async createStory(
    tx: Tx,
    actor: Actor,
    input: StartInput,
  ): Promise<Refusal | { storyId: string; replayed: boolean }> {
    const profile = await this.findChosenProfile(tx, input);
    if (profile === undefined) {
      return refuse('profile_unavailable');
    }
    try {
      const creation = await createStoryInTransaction(tx, actor, {
        operationId: input.clientKey,
        title: UNTITLED_STORY_TITLE,
        profile,
        direction: input.prompt,
        references: input.references ?? [],
        ...(input.storytellerPrompt !== undefined && {
          storytellerPrompt: input.storytellerPrompt,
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

  /** The exact profile revision the participant named, or `default` for Stories to resolve (SP-11, SP-12). */
  private async findChosenProfile(
    tx: Tx,
    { profile }: StartInput,
  ): Promise<ProfilePin | 'default' | undefined> {
    return profile === undefined
      ? 'default'
      : await readRevisionPin(tx, {
          profileId: profile.id,
          revision: profile.revision,
        });
  }

  /** Answers with the story and step of the earlier start, or refuses if this one asks for something else (SP-16, SP-99). */
  private async repeatEarlierStart(
    tx: Tx,
    actor: Actor,
    input: StartInput,
    storyId: string,
  ): Promise<Result<SavedStart>> {
    await lockStoryRoot(tx, storyId);
    if (!(await mayPlay(tx, actor, storyId))) {
      return refuse('not_found');
    }
    const setting = await this.openings.findSetting(tx, storyId);
    const refusal = repeatedStartRefusal(input, setting);
    if (refusal !== undefined) {
      return refusal;
    }
    const step = await this.openings.findOpeningStep(tx, storyId);
    return { storyId, stepId: step?.id ?? null, replayed: true };
  }

  /** A refusal here is thrown, so the story just created is rolled back with everything else. */
  private async openFirstStep(
    funding: FundedTransaction,
    actor: Actor,
    input: StartInput,
    storyId: string,
  ): Promise<SavedStart> {
    const { tx } = funding;
    const { mode, maximum } = input;
    const inspect = input.inspect === true;
    this.attempts.requireAdmissible({
      kind: 'opening',
      mode,
      maximum,
      inspect,
    });

    await lockStoryRoot(tx, storyId);
    const configuration = await readCaptureForAdmission(tx, storyId, 1);
    await this.openings.saveSetting(tx, { storyId, mode, inspect });
    const stepId = randomUUID();
    await this.openings.saveOpeningStep(tx, { stepId, storyId, configuration });

    const newAttemptId = await this.attempts.admit(funding, actor, {
      storyId,
      stepId,
      number: 1,
      kind: 'opening',
      mode,
    });
    return { storyId, stepId, replayed: false, newAttemptId };
  }
}
