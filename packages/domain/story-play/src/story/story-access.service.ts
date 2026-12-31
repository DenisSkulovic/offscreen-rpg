import type { Db, Tx } from '@offscreen/db';
import {
  AuthorityDenied,
  toStoryScope,
  type MembershipService,
  type StoryReadingService,
  type StoryServices,
} from '@offscreen/stories';
import type { ManagedLibrary } from '@offscreen/library';
import { Refused, StoryPlayOutcomeUnknown } from './story-play.errors.js';
import type { Actor, Mode, Refusal, SetupPrompts } from './story-play.types.js';
import type {
  StorySetting,
  StorySettingRepository,
} from './story-setting.repository.js';

type Capability = 'read' | 'play';

/** Who may read and play a story. A missing story and a person who may not see it answer alike (SP-99). */
export class StoryAccessService {
  constructor(
    private readonly db: Db,
    private readonly stories: Pick<
      StoryReadingService,
      'lockRoot' | 'readTitle' | 'readLibraryId' | 'listForMember'
    >,
    private readonly members: Pick<MembershipService, 'requireCurrent'>,
    private readonly captures: Pick<
      StoryServices['captures'],
      'readForAdmission'
    >,
    private readonly receipts: Pick<StoryServices['receipts'], 'readCreation'>,
    private readonly settings: Pick<
      StorySettingRepository,
      'findSetting' | 'readMode'
    >,
  ) {}

  async inTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return await this.db.transaction(work);
  }

  /**
   * For a command that touches no Usage, so it takes no lock of Usage: all of the work or none, a
   * thrown refusal is the answer, and a lost answer to the commit is an unknown outcome (SP-271).
   */
  async inCommandTransaction<T>(
    work: (tx: Tx) => Promise<T>,
  ): Promise<T | Refusal> {
    const progress = { finished: false };
    try {
      return await this.db.transaction(async (tx) => {
        const value = await work(tx);
        progress.finished = true;
        return value;
      });
    } catch (error) {
      if (error instanceof Refused) {
        return error.refusal;
      }
      if (progress.finished) {
        throw new StoryPlayOutcomeUnknown();
      }
      throw error;
    }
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

  /** What the start recorded (SP-120, SP-140); none for a story that was not started. */
  async findSetting(
    tx: Tx,
    storyId: string,
  ): Promise<StorySetting | undefined> {
    return await this.settings.findSetting(tx, storyId);
  }

  async readMode(tx: Tx, storyId: string): Promise<Mode> {
    return await this.settings.readMode(tx, storyId);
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

  /** The story's Library and whom it is changed as; a story that is not there is an error. */
  async readStoryLibrary(
    tx: Db | Tx,
    storyId: string,
    actorId: string,
  ): Promise<ManagedLibrary> {
    const libraryId = await this.readLibraryId(tx, storyId);
    if (libraryId === undefined) {
      throw new Error('story not found');
    }
    return { libraryId, manager: { scopeId: toStoryScope(storyId), actorId } };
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

  /** The Story Prompts that decide whether a decision is open about this setup (SP-366). */
  async readSetupPrompts(
    tx: Tx,
    storyId: string,
    setup:
      | {
          readonly writtenRevision: number;
          readonly keptForRevision: number | null;
        }
      | undefined,
  ): Promise<SetupPrompts> {
    const current = await this.readPrompt(tx, storyId);
    if (setup === undefined) {
      return { current };
    }
    const { writtenRevision, keptForRevision } = setup;
    const written = await this.readPrompt(tx, storyId, writtenRevision);
    return keptForRevision === null
      ? { current, written }
      : {
          current,
          written,
          kept: await this.readPrompt(tx, storyId, keptForRevision),
        };
  }

  /** What an earlier start under this client key created. */
  async readCreation(tx: Tx, actor: Actor, clientKey: string) {
    return await this.receipts.readCreation(tx, actor, clientKey);
  }

  private async readPrompt(tx: Tx, storyId: string, revision?: number) {
    const { configurationRevision, direction } = await this.readConfiguration(
      tx,
      storyId,
      revision,
    );
    return { revision: configurationRevision, prompt: direction };
  }

  private async hasCapability(
    tx: Tx,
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
