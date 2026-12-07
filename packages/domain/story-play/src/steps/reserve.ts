import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';
import type { STEP_STATUSES, UNRESERVED_STEP_REASONS } from '../db/tables.js';

export interface UnreservedStep {
  readonly attemptId: string;
  readonly storyId: string;
  readonly stepId: string;
  readonly try: number;
  readonly turnId: string;
  readonly parentEffectKey?: string;
  readonly reason: (typeof UNRESERVED_STEP_REASONS)[number];
  readonly inputManifest: Readonly<Record<string, unknown>>;
}

export interface StoredStep {
  readonly status: (typeof STEP_STATUSES)[number];
  readonly reason: string | null;
}

/**
 * Records a step refused before anything is reserved: `failed`, with no Usage attempt or
 * dispatch key. The caller already holds the attempt row lock inside its transaction; the
 * ordinal comes from the attempt's event counter under that lock. A row already stored for
 * the same try is returned unchanged and consumes no ordinal.
 */
export async function recordUnreservedStep(
  tx: Tx,
  step: UnreservedStep,
): Promise<StoredStep> {
  const logicalAttemptId = String(step.try);
  const existing = await tx.execute<{
    status: StoredStep['status'];
    reason: string | null;
  }>(sql`
    select status, reason from story_play_step
    where attempt_id = ${step.attemptId} and step_id = ${step.stepId}
      and logical_attempt_id = ${logicalAttemptId}`);
  if (existing.rows[0] !== undefined) return existing.rows[0];
  await tx.execute(sql`
    with allocated as (
      update story_play_attempt set next_event_ordinal = next_event_ordinal + 1
      where id = ${step.attemptId}
      returning next_event_ordinal - 1 as ordinal
    )
    insert into story_play_step
      (attempt_id, step_id, logical_attempt_id, story_id, ordinal, turn_id,
       parent_effect_key, status, reason, input_manifest, terminal_at)
    select ${step.attemptId}, ${step.stepId}, ${logicalAttemptId}, ${step.storyId}, ordinal,
           ${step.turnId}, ${step.parentEffectKey ?? null}, 'failed', ${step.reason},
           ${JSON.stringify(step.inputManifest)}::jsonb, now()
    from allocated`);
  return { status: 'failed', reason: step.reason };
}
