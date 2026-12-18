import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { AuthorityDenied } from '@offscreen/stories';
import {
  financeTransaction,
  releaseAttempt,
  type FinanceResult,
} from '@offscreen/usage/composition';
import type { Db } from '@offscreen/db';
import { lockContentScopeShared } from '../../content/locks.js';
import type { STEP_STATUSES } from '../../db/tables/index.js';

export interface ReleaseUnsentStepInput {
  readonly storyId: string;
  readonly attemptId: string;
  /** The exact executor the attempt was handed to. */
  readonly executorRef: string;
  readonly stepId: string;
  readonly try: number;
}

export type ReleasedStep =
  /** The reservation is released and the try is `failed`/`released_unsent`. */
  | { readonly kind: 'released' }
  /** Not proven unsent: nothing was written and no new try follows. */
  | { readonly kind: 'dispatched' };

/**
 * Releases a try that was reserved and never dispatched (DUR §7.2 "T2 never committed"),
 * in one finance transaction: scope lock, attempt row, step row. T2 and this serialize on
 * the finance lock; if T2 won, or Usage refuses the release, nothing is written. Like
 * recovery it needs the caller's executor, not a `running` attempt or play authority:
 * giving money back must not depend on either. A rerun after an unknown commit reads
 * `released`. Any result other than `committed` proves nothing about the try.
 */
export function releaseUnsentStep(
  db: Db,
  input: ReleaseUnsentStepInput,
): Promise<FinanceResult<ReleasedStep>> {
  return financeTransaction(db, async (tx, fin): Promise<ReleasedStep> => {
    await lockContentScopeShared(tx, input.storyId);
    const attempt = await tx.execute<{ executor_ref: string | null }>(sql`
      select a.executor_ref from story_play_attempt a
      join story_play_admission m on m.id = a.admission_id
      where a.id = ${input.attemptId} and m.story_id = ${input.storyId}
      for no key update of a`);
    if (attempt.rows[0]?.executor_ref !== input.executorRef) {
      throw new AuthorityDenied();
    }

    const logicalAttemptId = String(input.try);
    const { rows } = await tx.execute<{
      status: (typeof STEP_STATUSES)[number];
      reason: string | null;
      usage_attempt_id: string | null;
    }>(sql`
      select status, reason, usage_attempt_id from story_play_step
      where attempt_id = ${input.attemptId} and step_id = ${input.stepId}
        and logical_attempt_id = ${logicalAttemptId}
      for update`);
    const step = rows[0];
    if (step === undefined) {
      throw new Error('story play step is missing');
    }
    if (step.status === 'failed' && step.reason === 'released_unsent') {
      return { kind: 'released' };
    }
    if (step.status !== 'reserved') {
      return { kind: 'dispatched' };
    }

    // A `reserved` row always has a Usage attempt (story_play_step_unreserved_check).
    assert.ok(step.usage_attempt_id !== null);
    const usageAttemptId = step.usage_attempt_id;
    const release = await releaseAttempt(tx, fin, {
      attemptId: usageAttemptId,
      execution: input.executorRef,
    });
    if (release.status !== 'released') {
      return { kind: 'dispatched' };
    }
    await tx.execute(sql`
      update story_play_step
      set status = 'failed', reason = 'released_unsent', terminal_at = now()
      where attempt_id = ${input.attemptId} and step_id = ${input.stepId}
        and logical_attempt_id = ${logicalAttemptId} and status = 'reserved'`);
    return { kind: 'released' };
  });
}
