import type { Db, Tx } from '@offscreen/db';
import {
  AuthorityDenied,
  type MembershipService,
  type StoryReadingService,
  type StoryServices,
} from '@offscreen/stories';
import { Refused } from './story-play.errors.js';
import type { Actor } from './story-play.types.js';

type Capability = 'read' | 'play';

/** Who may read and play a story. A missing story and a person who may not see it answer alike (SP-99). */
export class StoryAccessService {
  constructor(
    private readonly db: Db,
    private readonly stories: Pick<
      StoryReadingService,
      'lockRoot' | 'readTitle' | 'readLibraryId' | 'listForMember'
    >,
    private readonly members: Pick<MembershipService, 'readCurrent'>,
    private readonly captures: Pick<
      StoryServices['captures'],
      'readForAdmission'
    >,
    private readonly receipts: Pick<StoryServices['receipts'], 'readCreation'>,
  ) {}

  async inTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return await this.db.transaction(work);
  }

  /** One REPEATABLE READ snapshot, so every read of the work sees one committed state. */
  async inSnapshot<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return await this.db.transaction(work, {
      isolationLevel: 'repeatable read',
    });
  }

  /** Serializes on the story until the transaction ends; none when it does not exist. */
  async lockStory(tx: Tx, storyId: string) {
    return await this.stories.lockRoot(tx, storyId);
  }

  async mayRead(tx: Tx, actor: Actor, storyId: string): Promise<boolean> {
    return await this.hasCapability(tx, actor, storyId, 'read');
  }

  /** Playing needs read access too. */
  async mayPlay(tx: Tx, actor: Actor, storyId: string): Promise<boolean> {
    return (
      (await this.hasCapability(tx, actor, storyId, 'read')) &&
      (await this.hasCapability(tx, actor, storyId, 'play'))
    );
  }

  /** Locks the story first, so that the answer holds until the transaction ends (SP-33). */
  async lockForPlay(tx: Tx, actor: Actor, storyId: string): Promise<void> {
    const story = await this.lockStory(tx, storyId);
    if (story === undefined || !(await this.mayPlay(tx, actor, storyId))) {
      throw new Refused({ refused: 'not_found' });
    }
  }

  async readTitle(tx: Db | Tx, storyId: string): Promise<string | undefined> {
    return await this.stories.readTitle(tx, storyId);
  }

  async readLibraryId(
    tx: Db | Tx,
    storyId: string,
  ): Promise<string | undefined> {
    return await this.stories.readLibraryId(tx, storyId);
  }

  async listForMember(
    tx: Db | Tx,
    actor: Actor,
    input: Parameters<StoryReadingService['listForMember']>[2],
  ) {
    return await this.stories.listForMember(tx, actor, input);
  }

  /** The story's captured configuration, of the revision asked for or else the current one. */
  async readConfiguration(tx: Tx, storyId: string, revision?: number) {
    return await this.captures.readForAdmission(tx, storyId, revision);
  }

  /** What an earlier start under this client key created. */
  async readCreation(tx: Tx, actor: Actor, clientKey: string) {
    return await this.receipts.readCreation(tx, actor, clientKey);
  }

  private async hasCapability(
    tx: Tx,
    { userId }: Actor,
    storyId: string,
    capability: Capability,
  ): Promise<boolean> {
    try {
      await this.members.readCurrent(tx, { storyId, userId, capability });
      return true;
    } catch (error) {
      if (error instanceof AuthorityDenied) {
        return false;
      }
      throw error;
    }
  }
}
