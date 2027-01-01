import type { Tx } from '@offscreen/db';
import type { ErasureRepository } from './erasure.repository.js';

/** The end of a story's words. */
export class StoryErasureService {
  constructor(
    private readonly words: Pick<
      ErasureRepository,
      'markErased' | 'emptyRevisions' | 'renameReferences'
    >,
  ) {}

  /**
   * STY-49, STY-88: erases every word of one story in the caller's transaction. It asks no right,
   * and cannot be undone.
   */
  async eraseScope(tx: Tx, storyId: string): Promise<void> {
    // First, under the story's lock: the revisions are read after every change before it.
    await this.words.markErased(tx, storyId);
    await this.words.emptyRevisions(tx, storyId);
    await this.words.renameReferences(tx, storyId);
  }
}
