import type { DocumentCollectionServices } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { ErasureRepository } from './erasure.repository.js';

type Adoptions = Pick<
  DocumentCollectionServices['adoption'],
  'giveBackAdoptions'
>;

/** The end of a story's words, and of its hold on what it took in. */
export class StoryErasureService {
  constructor(
    private readonly words: Pick<
      ErasureRepository,
      'markErased' | 'emptyRevisions' | 'deleteReferences'
    >,
    private readonly adoptions: Adoptions,
  ) {}

  /**
   * STY-49, STY-88: erases every word of one story in the caller's transaction. It asks no right,
   * and cannot be undone.
   */
  async eraseScope(tx: Tx, storyId: string): Promise<void> {
    // STY-98: a savepoint, so that a caller that catches a refusal and commits keeps nothing of it.
    await tx.transaction((savepoint) => this.eraseWithin(savepoint, storyId));
  }

  private async eraseWithin(tx: Tx, storyId: string): Promise<void> {
    // First, under the story's lock: the revisions are read after every change before it.
    await this.words.markErased(tx, storyId);
    await this.words.emptyRevisions(tx, storyId);
    // Before the giving back: an erased collection cannot lose an edition that a reference names.
    const collections = await this.words.deleteReferences(tx, storyId);
    await this.giveBackAll(tx, storyId, collections);
  }

  /** STY-97 to STY-99: one call gives back a bounded number, in the order of the collections. */
  private async giveBackAll(
    tx: Tx,
    storyId: string,
    collections: readonly string[],
  ): Promise<void> {
    let more = true;
    while (more) {
      const given = await this.adoptions.giveBackAdoptions(tx, storyId);
      if (given.kind !== 'given_back') {
        // The refusal does not say which one: at most the references of a story (STY-68).
        throw new Error(
          `the story was not erased: a collection it referred to is still in use: ${collections.join(', ')}`,
        );
      }
      more = given.more;
    }
  }
}
