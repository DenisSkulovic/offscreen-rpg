import { asc, eq, inArray, and, isNull, sql } from 'drizzle-orm';
import { textScope } from '@offscreen/text-versioning/db';
import { z } from 'zod';
import type { Db, Tx } from '@offscreen/db';
import {
  NON_FINAL_ATTEMPT_STATES,
  storyAttempt,
  storyStep,
} from '../db/tables/progression.table.js';
import type { Proposal } from '../schemas/proposal.schema.js';
import type { FailureReason } from '../schemas/shapes.schema.js';
import type { AttemptRow, StepRow } from './attempt.types.js';

const nonFinal = sql.raw(
  NON_FINAL_ATTEMPT_STATES.map((s) => `'${s}'`).join(', '),
);

const endedRow = z.object({
  id: z.string(),
  operation_id: z.string(),
  execution_ref: z.string().nullable(),
});

/** An attempt and how far it has come. */
export class AttemptRepository {
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date,
  ) {}

  /** The attempt with its step, as committed. */
  async find(attemptId: string): Promise<StepRow | undefined> {
    const [row] = await this.db
      .select({ attempt: storyAttempt, step: storyStep })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(eq(storyAttempt.id, attemptId));
    return row;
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
      .where(sql`${eq(storyAttempt.id, attemptId)} and not ${this.isErased()}`);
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

  /** The attempt with its step; only the attempt is locked. */
  async lockWithStep(tx: Tx, attemptId: string): Promise<StepRow | undefined> {
    const [row] = await tx
      .select({ attempt: storyAttempt, step: storyStep })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(eq(storyAttempt.id, attemptId))
      .for('update', { of: storyAttempt });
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

  /** Its passage is published (SP-81). */
  async markPublished(tx: Tx, attemptId: string): Promise<void> {
    await this.markEnded(tx, attemptId, 'published');
  }

  /** Its participant may no longer play (SP-85). */
  async markFenced(tx: Tx, attemptId: string): Promise<void> {
    await this.markEnded(tx, attemptId, 'fenced');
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

  /** Stores the proposal and seals a running attempt of a live story that nobody asked to cancel; false if it was not. */
  async seal(attemptId: string, proposal: Proposal): Promise<boolean> {
    const [sealed] = await this.db
      .update(storyAttempt)
      .set({
        state: 'sealed',
        proposal,
        updatedAt: this.clock().toISOString(),
      })
      .where(
        and(
          eq(storyAttempt.id, attemptId),
          eq(storyAttempt.state, 'running'),
          isNull(storyAttempt.cancelRequestedAt),
          this.holdLiveStory(),
        ),
      )
      .returning({ id: storyAttempt.id });
    return sealed !== undefined;
  }

  async findState(attemptId: string): Promise<string | undefined> {
    const [row] = await this.db
      .select({ state: storyAttempt.state })
      .from(storyAttempt)
      .where(eq(storyAttempt.id, attemptId));
    return row?.state;
  }

  /** Asks every running attempt of the story to stop; its executor stops, settles and fails it (SP-64). */
  async requestCancellation(tx: Tx, storyId: string): Promise<void> {
    await tx.execute(sql`
      update story_attempt set cancel_requested_at = now(), updated_at = now()
      where state = 'running' and cancel_requested_at is null and ${this.matchStory(storyId)}`);
  }

  /** Fails every non-final attempt of the story that nothing runs, as `cancelled`; returns them. */
  async failNotRunning(tx: Tx, storyId: string) {
    const { rows } = await tx.execute(sql`
      update story_attempt set state = 'failed', failure_reason = 'cancelled', updated_at = now()
      where state in (${nonFinal}) and state <> 'running' and ${this.matchStory(storyId)}
      returning id, operation_id, execution_ref`);
    return rows.map((row) => {
      const ended = endedRow.parse(row);
      return {
        attemptId: ended.id,
        operationId: ended.operation_id,
        executionRef: ended.execution_ref,
      };
    });
  }

  /** The non-final attempts, the least recently examined first (SP-116). */
  async listUnfinished(rows: number): Promise<AttemptRow[]> {
    return await this.db
      .select()
      .from(storyAttempt)
      .where(inArray(storyAttempt.state, NON_FINAL_ATTEMPT_STATES))
      .orderBy(asc(storyAttempt.recoveryExaminedAt), asc(storyAttempt.id))
      .limit(rows);
  }

  async markExamined(attemptId: string): Promise<void> {
    await this.db
      .update(storyAttempt)
      .set({ recoveryExaminedAt: sql`now()` })
      .where(eq(storyAttempt.id, attemptId));
  }

  private async markEnded(
    tx: Tx,
    attemptId: string,
    state: 'published' | 'fenced',
  ): Promise<void> {
    await tx
      .update(storyAttempt)
      .set({ state, updatedAt: this.clock().toISOString() })
      .where(eq(storyAttempt.id, attemptId));
  }

  /** True once the texts of the attempt's story are erased. */
  private isErased() {
    return sql`exists (select 1 from ${textScope} where ${textScope.id} = ${storyAttempt.storyId} and ${textScope.erasedAt} is not null)`;
  }

  /**
   * True while the story's texts are live, held so until the statement's transaction ends: an
   * erasure under way is waited for, and one that starts waits (SP-204, SP-318).
   */
  private holdLiveStory() {
    return sql`exists (select 1 from ${textScope} where ${textScope.id} = ${storyAttempt.storyId} and ${textScope.erasedAt} is null for share)`;
  }

  private matchStory(storyId: string) {
    return sql`step_id in (select id from story_step where story_id = ${storyId})`;
  }
}
