import type { Db, Tx } from '@offscreen/db';
import { AuthorityDenied, type MembershipService } from '@offscreen/stories';
import type { AccountClosures } from './account-closures.types.js';
import type { Actor } from './story-play.types.js';

type Capability = 'read' | 'play';

/** What a person holds in a story now: a current membership and, to play, an open account. */
export class ParticipantService {
  constructor(
    private readonly members: Pick<MembershipService, 'requireCurrent'>,
    private readonly closures: AccountClosures,
  ) {}

  async mayRead(tx: Db | Tx, actor: Actor, storyId: string): Promise<boolean> {
    return await this.holds(tx, actor, storyId, 'read');
  }

  /** Playing needs read access too, and an account that is not closed (SP-465). */
  async mayPlay(tx: Tx, actor: Actor, storyId: string): Promise<boolean> {
    return (
      (await this.holds(tx, actor, storyId, 'read')) &&
      (await this.holds(tx, actor, storyId, 'play')) &&
      !(await this.closures.isClosed(tx, actor.userId))
    );
  }

  private async holds(
    tx: Db | Tx,
    { userId }: Actor,
    storyId: string,
    capability: Capability,
  ): Promise<boolean> {
    try {
      await this.members.requireCurrent(tx, { storyId, userId, capability });
      return true;
    } catch (error) {
      if (error instanceof AuthorityDenied) {
        return false;
      }
      throw error;
    }
  }
}
