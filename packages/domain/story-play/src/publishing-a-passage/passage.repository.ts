import { eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyPassage, storyStep } from '../db/tables/progression.js';

/** The published passages of a story. */
export class PassageRepository {
  constructor(private readonly clock: () => Date) {}

  /** The passage, and its number on the step that wrote it. */
  async save(
    tx: Tx,
    passage: Omit<typeof storyPassage.$inferInsert, 'publishedAt'>,
  ): Promise<void> {
    await tx
      .insert(storyPassage)
      .values({ ...passage, publishedAt: this.clock().toISOString() });
    await tx
      .update(storyStep)
      .set({ publishedPassage: passage.number })
      .where(eq(storyStep.id, passage.stepId));
  }
}
