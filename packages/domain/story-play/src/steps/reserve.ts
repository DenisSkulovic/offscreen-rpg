import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/document-collections';
import type {
  PreparedWire,
  StepInvoker,
  StepRequest,
} from '@offscreen/models/execution';
import {
  financeTransaction,
  type FinanceResult,
} from '@offscreen/usage/composition';
import { lockContentScopeShared } from '../admission/command.js';
import { createFence, type FenceIdentity } from '../attempts/fence.js';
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

export type WireCheck =
  /** The bytes T1 binds: `sha256` and `size`. */
  | { readonly kind: 'stable'; readonly wire: PreparedWire }
  /** Nothing is reserved; `recorded` is the outcome of writing the refused try. */
  | {
      readonly kind: 'unstable';
      readonly recorded: FinanceResult<StoredStep>;
    };

/**
 * Wire stability, before T1: the request is serialized twice, outside any transaction, and
 * must give identical bytes. Otherwise the try is recorded `failed`/`wire-unstable` under
 * the scope lock and the attempt fence, with no reservation, and the step ends.
 */
export async function prepareStableWire(
  db: Db,
  invoker: Pick<StepInvoker, 'prepareWire'>,
  request: StepRequest,
  step: Omit<UnreservedStep, 'reason'> & FenceIdentity,
): Promise<WireCheck> {
  const wire = await invoker.prepareWire(request);
  const again = await invoker.prepareWire(request);
  if (Buffer.compare(wire.bytes, again.bytes) === 0)
    return { kind: 'stable', wire };
  const recorded = await financeTransaction(db, async (tx) => {
    await lockContentScopeShared(tx, step.storyId);
    await createFence(step)(tx);
    return recordUnreservedStep(tx, { ...step, reason: 'wire-unstable' });
  });
  return { kind: 'unstable', recorded };
}
