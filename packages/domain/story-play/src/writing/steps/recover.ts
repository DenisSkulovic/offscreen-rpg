import { sql } from 'drizzle-orm';
import { AuthorityDenied } from '@offscreen/stories';
import type { Db } from '@offscreen/db';
import { lockContentScopeShared } from '../../content/locks.js';
import { ContentErasedError } from '../../content/errors.js';
import { readContentTexts } from '../../content/read.js';
import type { STEP_STATUSES } from '../../db/tables/index.js';

export interface RecoverStepInput {
  readonly storyId: string;
  readonly attemptId: string;
  /** The exact executor the attempt was handed to. */
  readonly executorRef: string;
  readonly stepId: string;
}

export type RecoveredStep =
  | { readonly kind: 'absent' }
  /** Reserved and never dispatched: the try may be released. */
  | { readonly kind: 'unsent'; readonly try: number }
  /** Possibly sent: no new try. */
  | { readonly kind: 'unknown'; readonly try: number }
  | { readonly kind: 'content-erased'; readonly try: number }
  | {
      readonly kind: 'terminal';
      readonly try: number;
      readonly status:
        'answer' | 'proposals' | 'refused' | 'failed' | 'cancelled';
      readonly reason: string | null;
      readonly usageSummary: unknown;
      /** The stored body of an `answer` or `proposals` step. */
      readonly result?: string;
    };

/**
 * Read only (DUR §7.2): classifies the newest try of a step and returns its stored result.
 * It makes no provider call and writes nothing. The attempt need not be `running`, but it
 * must carry the caller's executor. A result body is read under the shared content scope
 * lock, so an erased one reads as `content-erased`; so does any body of an attempt with an
 * erasure pending.
 */
export async function recoverStep(
  db: Db,
  input: RecoverStepInput,
): Promise<RecoveredStep> {
  return db.transaction(async (tx): Promise<RecoveredStep> => {
    await lockContentScopeShared(tx, input.storyId);
    const attempt = await tx.execute<{
      executor_ref: string | null;
      erasure_pending: boolean;
    }>(sql`
      select a.executor_ref, a.erasure_pending_at is not null as erasure_pending
      from story_play_attempt a
      join story_play_admission m on m.id = a.admission_id
      where a.id = ${input.attemptId} and m.story_id = ${input.storyId}`);
    if (attempt.rows[0]?.executor_ref !== input.executorRef) {
      throw new AuthorityDenied();
    }

    const { rows } = await tx.execute<{
      logical_attempt_id: string;
      status: (typeof STEP_STATUSES)[number];
      reason: string | null;
      result_digest: string | null;
      usage_summary: unknown;
    }>(sql`
      select logical_attempt_id, status, reason, result_digest, usage_summary
      from story_play_step
      where attempt_id = ${input.attemptId} and step_id = ${input.stepId}
      order by ordinal desc limit 1`);
    const step = rows[0];
    if (step === undefined) {
      return { kind: 'absent' };
    }
    const tryNumber = Number(step.logical_attempt_id);
    if (step.status === 'reserved') {
      return { kind: 'unsent', try: tryNumber };
    }
    if (step.status === 'dispatched' || step.status === 'unknown') {
      return { kind: 'unknown', try: tryNumber };
    }
    if (step.reason === 'content-erased') {
      return { kind: 'content-erased', try: tryNumber };
    }

    const terminal = {
      kind: 'terminal',
      try: tryNumber,
      status: step.status,
      reason: step.reason,
      usageSummary: step.usage_summary,
    } as const;
    if (step.result_digest === null) {
      return terminal;
    }
    // No stored body goes back to the writer once an erasure is pending.
    if (attempt.rows[0].erasure_pending) {
      return { kind: 'content-erased', try: tryNumber };
    }
    try {
      const texts = await readContentTexts(tx, input.storyId, [
        step.result_digest,
      ]);
      return { ...terminal, result: texts.get(step.result_digest)! };
    } catch (error) {
      if (!(error instanceof ContentErasedError)) {
        throw error;
      }
      return { kind: 'content-erased', try: tryNumber };
    }
  });
}
