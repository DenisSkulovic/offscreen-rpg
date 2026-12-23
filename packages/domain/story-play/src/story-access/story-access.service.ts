import type { Tx } from '@offscreen/db';
import {
  AuthorityDenied,
  type ParticipantService,
  type StoryReadingService,
} from '@offscreen/stories';
import { Refused } from '../story-play.errors.js';
import type { Actor } from '../story-play.types.js';

type Capability = 'read' | 'play';

/** Who may read and play a story. A missing story and a person who may not see it answer alike (SP-99). */
export class StoryAccessService {
  constructor(
    private readonly stories: Pick<StoryReadingService, 'lockRoot'>,
    private readonly participants: Pick<ParticipantService, 'readCurrent'>,
  ) {}

  /** Serializes on the story until the transaction ends; none when it does not exist. */
  async lockStory(tx: Tx, storyId: string) {
    return await this.stories.lockRoot(tx, storyId);
  }

  /** Playing needs read access too. */
  async mayPlay(tx: Tx, actor: Actor, storyId: string): Promise<boolean> {
    return (
      (await this.hasCapability(tx, actor, storyId, 'read')) &&
      (await this.hasCapability(tx, actor, storyId, 'play'))
    );
  }

  async mayRead(tx: Tx, actor: Actor, storyId: string): Promise<boolean> {
    return await this.hasCapability(tx, actor, storyId, 'read');
  }

  /** Locks the story first, so that the answer holds until the transaction ends (SP-33). */
  async lockForPlay(tx: Tx, actor: Actor, storyId: string): Promise<void> {
    const story = await this.lockStory(tx, storyId);
    if (story === undefined || !(await this.mayPlay(tx, actor, storyId))) {
      throw new Refused({ refused: 'not_found' });
    }
  }

  private async hasCapability(
    tx: Tx,
    { userId }: Actor,
    storyId: string,
    capability: Capability,
  ): Promise<boolean> {
    try {
      await this.participants.readCurrent(tx, { storyId, userId, capability });
      return true;
    } catch (error) {
      if (error instanceof AuthorityDenied) {
        return false;
      }
      throw error;
    }
  }
}
