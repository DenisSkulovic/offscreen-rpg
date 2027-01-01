import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  story,
  storyConfiguration,
  storyConfigurationReference,
} from '../db/stories.table.js';

/**
 * STY-85: the words of one story as an erasure leaves them. The database allows a revision and a
 * reference no other change, and only once the story is marked (STY-89).
 */
export class ErasureRepository {
  /**
   * Marks the story as erased and blanks its title. It locks the row, so a change of the story
   * comes before or after; a story that is marked already is left alone.
   */
  async markErased(tx: Tx, storyId: string): Promise<void> {
    await tx
      .update(story)
      // A title has at least one character, and a blank one reads as the fallback (STY-6).
      .set({ title: ' ', erasedAt: sql`now()` })
      .where(and(eq(story.id, storyId), isNull(story.erasedAt)));
  }

  async emptyRevisions(tx: Tx, storyId: string): Promise<void> {
    await tx
      .update(storyConfiguration)
      // The empty direction as a direction is stored: a JSON string.
      .set({ direction: '""', storytellerPrompt: null })
      .where(eq(storyConfiguration.storyId, storyId));
  }

  /** No title gives a name with two hyphens in a row, so no other reference holds this one. */
  async renameReferences(tx: Tx, storyId: string): Promise<void> {
    await tx
      .update(storyConfigurationReference)
      .set({
        alias: sql`'erased--' || ${storyConfigurationReference.collectionId}`,
      })
      .where(eq(storyConfigurationReference.storyId, storyId));
  }
}
