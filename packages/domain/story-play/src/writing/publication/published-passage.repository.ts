import { and, desc, eq, lt } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyPassage, storyStep } from '../../db/tables/progression.table.js';
import { storySetup } from '../../db/tables/setup.table.js';

/** A published passage's row: the id of its text, not the words. */
export interface PassageRecord {
  readonly number: number;
  readonly title: string;
  readonly textId: string;
  /** The stored look, null when the passage is neutral. */
  readonly scene?: unknown;
}

/** The rows a publication writes, passages and setups, and the passage read back. */
export class PublishedPassageRepository {
  constructor(private readonly clock: () => Date) {}

  /** The passage, and its number on the step that wrote it. */
  async savePassage(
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

  async saveSetup(
    tx: Tx,
    setup: Pick<
      typeof storySetup.$inferInsert,
      'storyId' | 'number' | 'libraryEdition' | 'atHand'
    >,
  ): Promise<void> {
    await tx
      .insert(storySetup)
      .values({ ...setup, publishedAt: this.clock().toISOString() });
  }

  async findPassage(
    tx: Tx,
    storyId: string,
    number: number,
  ): Promise<PassageRecord | undefined> {
    const [row] = await tx
      .select()
      .from(storyPassage)
      .where(
        and(eq(storyPassage.storyId, storyId), eq(storyPassage.number, number)),
      );
    return row;
  }

  /** The newest passages of a story below a number. */
  async findPassagesBefore(
    tx: Tx,
    storyId: string,
    before: number,
    limit: number,
  ): Promise<PassageRecord[]> {
    return await tx
      .select({
        number: storyPassage.number,
        title: storyPassage.title,
        textId: storyPassage.textId,
      })
      .from(storyPassage)
      .where(
        and(eq(storyPassage.storyId, storyId), lt(storyPassage.number, before)),
      )
      .orderBy(desc(storyPassage.number))
      .limit(limit);
  }
}
