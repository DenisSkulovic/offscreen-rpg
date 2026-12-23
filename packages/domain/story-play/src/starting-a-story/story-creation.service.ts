import type { Tx } from '@offscreen/db';
import {
  StoryCreationRefused,
  type StoryCreationService as Stories,
} from '@offscreen/stories';
import { UNTITLED_STORY_TITLE } from '@offscreen/stories/schemas';
import type {
  CapturedRevisionService,
  ProfilePin,
} from '@offscreen/storyteller';
import type { StartInput } from '../schemas/shapes.js';
import { Refused } from '../story-play.errors.js';
import type { Actor, Refusal } from '../story-play.types.js';
import {
  abandonedCreationRefusal,
  declinedCreationRefusal,
} from './start-story.rules.js';

/** What a story is created from; `default` leaves the choice of a profile to Stories (SP-11). */
export type NewStory = Pick<
  StartInput,
  'clientKey' | 'prompt' | 'references' | 'storytellerPrompt'
> & { readonly profile: ProfilePin | 'default' };

/** `replayed` when the same start created this story before. */
export interface CreatedStory {
  readonly storyId: string;
  readonly replayed: boolean;
}

/** Creates stories through Stories, whose refusals it answers in Story Play's words (SP-12, SP-39). */
export class StoryCreationService {
  constructor(
    private readonly revisions: Pick<CapturedRevisionService, 'findPin'>,
    private readonly stories: Pick<Stories, 'createInTransaction'>,
  ) {}

  /** The exact profile revision the participant named, or none when it does not exist (SP-12). */
  async findProfile(
    tx: Tx,
    profile: StartInput['profile'],
  ): Promise<ProfilePin | 'default' | undefined> {
    return profile === undefined
      ? 'default'
      : await this.revisions.findPin(tx, {
          profileId: profile.id,
          revision: profile.revision,
        });
  }

  /** The client key makes this repeatable: the same start again finds the story it made before (SP-16). */
  async create(
    tx: Tx,
    actor: Actor,
    story: NewStory,
  ): Promise<CreatedStory | Refusal> {
    try {
      const creation = await this.stories.createInTransaction(tx, actor, {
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
}
