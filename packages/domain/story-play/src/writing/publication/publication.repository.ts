import { and, eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import {
  storyAttempt,
  storyPassage,
  storyStep,
} from '../../db/tables/progression.table.js';
import { storySetup } from '../../db/tables/setup.table.js';

/** A published passage's row: the id of its text, not the words. */
export interface PassageRecord {
  readonly number: number;
  readonly title: string;
  readonly textId: string;
}

/** What publishing reads and writes: the sealed attempt, passages and setups. */
export class PublicationRepository {
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date,
  ) {}

  /** The attempt with its step, as committed. */
  async findSealed(attemptId: string) {
    const [row] = await this.db
      .select({ attempt: storyAttempt, step: storyStep })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(eq(storyAttempt.id, attemptId));
    return row;
  }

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
}
