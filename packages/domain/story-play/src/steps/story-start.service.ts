import type { Tx } from '@offscreen/db';
import { StoryCreationRefused, type StoryServices } from '@offscreen/stories';
import type { ProfilePin, ProfilePinService } from '@offscreen/storyteller';
import type { PreparedSetupService } from '../setup/prepared-setup.service.js';
import type { StartInput } from '../schemas/shapes.schema.js';
import type {
  FundedTransaction,
  SpendingService,
} from '../spending/spending.service.js';
import type { PreparedStarter } from '../story/starter.types.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import { Refused } from '../story/story-play.errors.js';
import type { Actor, Refusal, Result } from '../story/story-play.types.js';
import type { StepAdmissionService } from './admission/step-admission.service.js';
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

/** What the transaction leaves behind; only a paid start that made its story has an attempt. */
export interface SavedStart extends StartedStory {
  readonly newAttemptId?: string;
}

/** `replayed` when the same start created this story before. */
interface CreatedStory {
  readonly storyId: string;
  readonly replayed: boolean;
}

/** A start that names a starter, with what was found under that key. */
type StarterStart = StartInput & {
  readonly starter: string;
  readonly found: PreparedStarter | undefined;
};

/** Saves a start: the story and its first setup step, or its starter's setup, in one transaction. */
export class StoryStartService {
  constructor(
    private readonly spending: Pick<SpendingService, 'inTransaction'>,
    private readonly creation: Pick<
      StoryServices['creation'],
      'createInTransaction'
    >,
    private readonly profiles: Pick<ProfilePinService, 'findPin'>,
    private readonly steps: Pick<
      StepAdmissionService,
      'openFirst' | 'saveFirstSetup' | 'findEarlierStart'
    >,
    private readonly access: Pick<StoryAccessService, 'inCommandTransaction'>,
    private readonly prepared: Pick<PreparedSetupService, 'find' | 'publish'>,
  ) {}

  /** The story and its first step are saved together, in one transaction, or not at all (SP-15). */
  async save(actor: Actor, input: StartInput): Promise<Result<SavedStart>> {
    const { starter } = input;
    if (starter !== undefined) {
      return await this.saveWithStarter(actor, { ...input, starter });
    }
    return await this.spending.inTransaction(actor, async (funding) => {
      const story = await this.createStory(funding.tx, actor, input);
      if ('refused' in story) {
        return story;
      }
      const { storyId, replayed } = story;
      return replayed
        ? await this.repeatEarlierStart(funding.tx, actor, input, storyId)
        : await this.openFirstStep(funding, actor, input, storyId);
    });
  }

  /**
   * The story and its starter's setup are saved together, in one transaction, or not at all
   * (SP-444). Nothing is spent, so Usage is not locked, and nothing is launched (SP-445).
   */
  private async saveWithStarter(
    actor: Actor,
    input: StartInput & { readonly starter: string },
  ): Promise<Result<SavedStart>> {
    const start = { ...input, found: this.prepared.find(input.starter) };
    return await this.access.inCommandTransaction((tx) =>
      this.saveFromStarter(tx, actor, start),
    );
  }

  /** A start sent again is answered before the starter is asked for (SP-449). */
  private async saveFromStarter(
    tx: Tx,
    actor: Actor,
    start: StarterStart,
  ): Promise<Result<StartedStory>> {
    const story = await this.createStory(tx, actor, start, start.found?.text);
    if ('refused' in story) {
      return story;
    }
    const { storyId, replayed } = story;
    if (replayed) {
      return await this.repeatEarlierStart(tx, actor, start, storyId);
    }
    if (start.found === undefined) {
      throw new Refused({ refused: 'starter_unavailable' });
    }
    return await this.publishSetup(tx, actor, start, {
      storyId,
      starter: start.found,
    });
  }

  private async publishSetup(
    tx: Tx,
    actor: Actor,
    { mode, inspect, prompt }: StartInput,
    story: { readonly storyId: string; readonly starter: PreparedStarter },
  ): Promise<StartedStory> {
    const { storyId } = story;
    const step = await this.steps.saveFirstSetup(tx, {
      storyId,
      mode,
      inspect: inspect === true,
    });
    await this.prepared.publish(tx, actor, {
      ...story,
      stepId: step.stepId,
      prompt,
      capture: step.configuration,
      policy: step.openingPolicy,
    });
    return { storyId, stepId: step.stepId, replayed: false };
  }

  /** A profile the participant named must exist before anything is created (SP-12). */
  private async createStory(
    tx: Tx,
    actor: Actor,
    input: StartInput,
    preparedDirection?: string,
  ): Promise<CreatedStory | Refusal> {
    const profile = await this.findProfile(tx, input.profile);
    if (profile === undefined) {
      return { refused: 'profile_unavailable' };
    }
    return await this.create(
      tx,
      actor,
      { ...input, profile },
      preparedDirection,
    );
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
    preparedDirection?: string,
  ): Promise<CreatedStory | Refusal> {
    try {
      const creation = await this.creation.createInTransaction(tx, actor, {
        operationId: story.clientKey,
        profile: story.profile,
        direction: story.prompt,
        references: story.references ?? [],
        ...(story.storytellerPrompt !== undefined && {
          storytellerPrompt: story.storytellerPrompt,
        }),
        ...(story.starter !== undefined && { starter: story.starter }),
        ...(preparedDirection !== undefined && { preparedDirection }),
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
    { mode, inspect }: StartInput,
    storyId: string,
  ): Promise<SavedStart> {
    const { stepId, attemptId } = await this.steps.openFirst(funding, actor, {
      storyId,
      mode,
      inspect: inspect === true,
    });
    return { storyId, stepId, replayed: false, newAttemptId: attemptId };
  }
}
