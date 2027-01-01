import type { Tx } from '@offscreen/db';
import type { DocumentCollectionServices } from '@offscreen/document-collections';
import type { AttemptService } from '../attempts/attempt.service.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import type { StoryHostClient } from '../story/story-host.client.js';
import type { StoryContent } from './story-erasure.types.js';

/**
 * SP-130, SP-131: one finance transaction under the story lock erases every content of the story
 * and ends its attempts. When it cannot commit, nothing is erased and the caller repeats it.
 */
export class StoryErasureService {
  constructor(
    private readonly access: Pick<StoryAccessService, 'lockStory'>,
    private readonly attempts: Pick<AttemptService, 'failAllOfStory'>,
    private readonly host: Pick<StoryHostClient, 'announce'>,
    private readonly contents: readonly StoryContent[],
    private readonly libraries: Pick<
      DocumentCollectionServices['erasure'],
      'eraseContent'
    >,
  ) {}

  async erase(storyId: string): Promise<void> {
    await this.attempts.failAllOfStory(
      storyId,
      async (tx) => await this.eraseContent(tx, storyId),
    );
    await this.host.announce(storyId);
  }

  /**
   * Answers whether the story exists. The order of the contents, with the Library last, is the
   * order of their locks: a publication too takes the story's lock before its Library's.
   */
  private async eraseContent(tx: Tx, storyId: string): Promise<boolean> {
    const story = await this.access.lockStory(tx, storyId);
    if (story === undefined) {
      return false;
    }
    for (const content of this.contents) {
      await content.eraseScope(tx, storyId);
    }
    // SP-479: nothing of the story is erased while something else holds a part of its Library.
    const library = await this.libraries.eraseContent(tx, story.libraryId);
    if (library.kind !== 'erased') {
      throw new Error('the story was not erased: its Library is in use');
    }
    return true;
  }
}
