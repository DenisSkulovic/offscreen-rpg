import type { Db, Tx } from '@offscreen/db';
import { shownTitle } from './story-title.rules.js';
import type { StoryRepository } from './story.repository.js';

/** What other units read of a story and how they serialize on it. Decides no authority. */
export class StoryReadingService {
  constructor(
    private readonly stories: Pick<
      StoryRepository,
      'lock' | 'findTitle' | 'findLibraryId'
    >,
  ) {}

  /**
   * The story root `FOR NO KEY UPDATE` for a Story Play root holder (admission,
   * publication). It conflicts with every other root holder, but not with the
   * `FOR KEY SHARE` that foreign-key inserts into rows referencing the story take.
   * Absent when the story does not exist.
   */
  async lockRoot(tx: Tx, storyId: string) {
    const row = await this.stories.lock(tx, storyId, 'no key update');
    return row
      ? {
          managedCollectionId: row.managedCollectionId,
          currentConfigurationRevision: row.currentConfigurationRevision,
        }
      : undefined;
  }

  /** STY-6: the story's title, or `undefined` when no such story exists. */
  async readTitle(tx: Db | Tx, storyId: string): Promise<string | undefined> {
    const title = await this.stories.findTitle(tx, storyId);
    return title === undefined ? undefined : shownTitle(title);
  }

  /** STY-7: the id of the story's Library, or `undefined` when no such story exists. Takes no lock. */
  async readLibraryId(
    tx: Db | Tx,
    storyId: string,
  ): Promise<string | undefined> {
    return await this.stories.findLibraryId(tx, storyId);
  }
}
