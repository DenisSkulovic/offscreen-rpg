import { eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type { FailureReason } from '../schemas/shapes.js';
import { storyAttempt, storyStep } from '../db/tables/progression.js';

/** The record of an attempt while it runs: found, locked, marked running and marked failed. */
export class AttemptRunRepository {
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date,
  ) {}

  /** The attempt with its step, as committed. */
  async find(attemptId: string) {
    const [row] = await this.db
      .select({ attempt: storyAttempt, step: storyStep })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(eq(storyAttempt.id, attemptId));
    return row;
  }

  /** The configuration the step was admitted on. */
  async findConfigurationRevision(stepId: string): Promise<number | undefined> {
    const [step] = await this.db
      .select({ revision: storyStep.configurationRevision })
      .from(storyStep)
      .where(eq(storyStep.id, stepId));
    return step?.revision;
  }

  async findStoryId(tx: Tx, attemptId: string): Promise<string | undefined> {
    const [row] = await tx
      .select({ storyId: storyAttempt.storyId })
      .from(storyAttempt)
      .where(eq(storyAttempt.id, attemptId));
    return row?.storyId;
  }

  async findProgress(tx: Tx, attemptId: string) {
    const [row] = await tx
      .select({
        state: storyAttempt.state,
        cancelRequestedAt: storyAttempt.cancelRequestedAt,
      })
      .from(storyAttempt)
      .where(eq(storyAttempt.id, attemptId));
    return row;
  }

  async lock(tx: Tx, attemptId: string) {
    const [row] = await tx
      .select()
      .from(storyAttempt)
      .where(eq(storyAttempt.id, attemptId))
      .for('update');
    return row;
  }

  async markRunning(
    tx: Tx,
    attemptId: string,
    executionRef: string,
  ): Promise<void> {
    await tx
      .update(storyAttempt)
      .set({
        state: 'running',
        executionRef,
        startedAt: this.clock().toISOString(),
        updatedAt: this.clock().toISOString(),
      })
      .where(eq(storyAttempt.id, attemptId));
  }

  async markFailed(
    tx: Tx,
    attemptId: string,
    failureReason: FailureReason,
  ): Promise<void> {
    await tx
      .update(storyAttempt)
      .set({
        state: 'failed',
        failureReason,
        updatedAt: this.clock().toISOString(),
      })
      .where(eq(storyAttempt.id, attemptId));
  }
}
