import { eq } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import { storyAttempt, storyStep } from '../../db/tables/progression.table.js';

/** What publishing reads of an attempt: the sealed proposal and its step. */
export class PublicationRepository {
  constructor(private readonly db: Db) {}

  /** The attempt with its step, as committed. */
  async findSealed(attemptId: string) {
    const [row] = await this.db
      .select({ attempt: storyAttempt, step: storyStep })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(eq(storyAttempt.id, attemptId));
    return row;
  }
}
