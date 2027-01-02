import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  story,
  storyConfiguration,
  storyConfigurationReference,
} from '../db/stories.table.js';

/**
 * STY-85: one story as an erasure leaves it. The database allows its revisions no other change, and
 * its references to go, only once the story is marked (STY-89).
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

  /**
   * STY-97: the database lets a reference go only once its story is marked (STY-89). Returns the
   * collections that the removed references named, each once.
   */
  async deleteReferences(tx: Tx, storyId: string): Promise<string[]> {
    const removed = await tx
      .delete(storyConfigurationReference)
      .where(eq(storyConfigurationReference.storyId, storyId))
      .returning({ collectionId: storyConfigurationReference.collectionId });
    return [...new Set(removed.map((reference) => reference.collectionId))];
  }
}
