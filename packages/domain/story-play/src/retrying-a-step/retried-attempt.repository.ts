import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyAttempt, storyStep } from '../db/tables/progression.js';

/** The attempts a retry is about: the one it names and the one that follows it. */
export class RetriedAttemptRepository {
  /** Only an attempt of this story is found. */
  async find(tx: Tx, storyId: string, attemptId: string) {
    const [found] = await tx
      .select({ attempt: storyAttempt, step: storyStep })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(
        and(eq(storyAttempt.id, attemptId), eq(storyStep.storyId, storyId)),
      );
    return found;
  }

  async findNumbered(
    tx: Tx,
    stepId: string,
    number: number,
  ): Promise<{ readonly id: string } | undefined> {
    const [attempt] = await tx
      .select({ id: storyAttempt.id })
      .from(storyAttempt)
      .where(
        and(eq(storyAttempt.stepId, stepId), eq(storyAttempt.number, number)),
      );
    return attempt;
  }
}
