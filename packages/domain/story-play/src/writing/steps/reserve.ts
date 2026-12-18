import { sql } from 'drizzle-orm';
import type { WriterAdmissionPolicy } from '../route-policy.js';
import type {
  PreparedWire,
  StepInvoker,
  StepRequest,
} from '@offscreen/models/execution';
import { AuthorityDenied } from '@offscreen/stories';
import {
  financeTransaction,
  lockPayer,
  readOperation,
  reserveAttempt,
  type FinanceResult,
} from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../../content/locks.js';
import { createFence, type FenceIdentity } from '../attempts/fence.js';
import type {
  STEP_STATUSES,
  UNRESERVED_STEP_REASONS,
} from '../../db/tables/index.js';
import { spendingRefusal, USAGE_SOURCE } from '../usage.js';
import type { RunRef } from '../attempts/bind.js';
import { WRITER_PURPOSES } from '../policy.js';
import {
  buildAttemptBinding,
  buildStepQuote,
  physicalDispatchKey,
  type AttemptBinding,
  type Quote,
} from './binding.js';
import { inputsLive } from './capture.js';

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
  if (existing.rows[0] !== undefined) {
    return existing.rows[0];
  }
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
  if (Buffer.compare(wire.bytes, again.bytes) === 0) {
    return { kind: 'stable', wire };
  }
  const recorded = await financeTransaction(db, async (tx) => {
    await lockContentScopeShared(tx, step.storyId);
    await createFence(step)(tx);
    return recordUnreservedStep(tx, { ...step, reason: 'wire-unstable' });
  });
  return { kind: 'unstable', recorded };
}

export interface LockedAttempt {
  readonly status: string;
  readonly usageOperationId: string | null;
  readonly purpose: string;
  /** Content of the story was erased: no new work, but settlement and release go on. */
  readonly erasurePending: boolean;
}

/**
 * The attempt row of the caller's executor, locked `FOR NO KEY UPDATE`. Unlike the fence
 * it asks for no play authority, no `running` status and no unmarked attempt; callers
 * decide.
 */
export async function lockStepAttempt(
  tx: Tx,
  identity: Pick<FenceIdentity, 'storyId' | 'attemptId' | 'executorRef'>,
): Promise<LockedAttempt> {
  const { rows } = await tx.execute<{
    executor_ref: string | null;
    status: string;
    usage_operation_id: string | null;
    purpose: string;
    erasure_pending: boolean;
  }>(sql`
    select a.executor_ref, a.status, a.usage_operation_id, m.purpose,
           a.erasure_pending_at is not null as erasure_pending
    from story_play_attempt a
    join story_play_admission m on m.id = a.admission_id
    where a.id = ${identity.attemptId} and m.story_id = ${identity.storyId}
    for no key update of a`);
  const row = rows[0];
  if (row?.executor_ref !== identity.executorRef) {
    throw new AuthorityDenied();
  }
  return {
    status: row.status,
    usageOperationId: row.usage_operation_id,
    purpose: row.purpose,
    erasurePending: row.erasure_pending,
  };
}

/** What T1 stores as the step's `input_manifest`. */
export interface StepManifest {
  readonly inputDigests: readonly string[];
  readonly wire: { readonly sha256: string; readonly size: number };
  /** Absent on a try refused before anything was reserved. */
  readonly binding?: AttemptBinding;
}

export interface ReserveStepInput extends FenceIdentity {
  readonly run: RunRef;
  readonly stepId: string;
  readonly try: number;
  readonly turnId: string;
  readonly parentEffectKey?: string;
  readonly inputDigests: readonly string[];
  readonly wire: Pick<PreparedWire, 'sha256' | 'size'>;
  readonly maxOutputTokens: number;
  /** The step deadline; a rerun of the same try must pass the same value. */
  readonly deadline: string;
}

export interface ReserveStepDeps {
  readonly policy: WriterAdmissionPolicy;
  /** Usage T1; replaced only by unit tests. */
  readonly reserveAttempt?: typeof reserveAttempt;
  readonly lockPayer?: typeof lockPayer;
}

export type ReservedStep =
  | {
      readonly kind: 'reserved';
      readonly usageAttemptId: string;
      readonly binding: AttemptBinding;
      readonly quote: Quote;
    }
  /** The try is already past `reserved`, or ended here without a reservation. */
  | ({ readonly kind: 'ended' } & StoredStep)
  /** Nothing was written. */
  | { readonly kind: 'refused'; readonly reason: string };

async function reserveIn(
  db: Db,
  deps: ReserveStepDeps,
  input: ReserveStepInput,
): Promise<FinanceResult<ReservedStep>> {
  const reserve = deps.reserveAttempt ?? reserveAttempt;
  const anchorPayer = deps.lockPayer ?? lockPayer;
  return financeTransaction(db, async (tx, fin): Promise<ReservedStep> => {
    // The actor and payer anchor comes before the story's rows; a denial is given below.
    await anchorPayer(tx, fin, input.userId);
    await lockContentScopeShared(tx, input.storyId);
    await createFence(input)(tx);
    const attempt = await lockStepAttempt(tx, input);

    const logicalAttemptId = String(input.try);
    const { rows } = await tx.execute<{
      logical_attempt_id: string;
      status: StoredStep['status'];
      reason: string | null;
    }>(sql`
      select logical_attempt_id, status, reason from story_play_step
      where attempt_id = ${input.attemptId} and step_id = ${input.stepId}`);
    const existing = rows.find(
      (r) => r.logical_attempt_id === logicalAttemptId,
    );
    if (existing !== undefined && existing.status !== 'reserved') {
      return {
        kind: 'ended',
        status: existing.status,
        reason: existing.reason,
      };
    }
    if (existing === undefined && input.try !== 1) {
      const previous = rows.find(
        (r) => r.logical_attempt_id === String(input.try - 1),
      );
      if (
        previous?.status !== 'failed' ||
        previous.reason !== 'released_unsent'
      ) {
        return { kind: 'refused', reason: 'try_not_allowed' };
      }
    }
    const manifest: StepManifest = {
      inputDigests: input.inputDigests,
      wire: { sha256: input.wire.sha256, size: input.wire.size },
    };
    if (
      existing === undefined &&
      !(await inputsLive(tx, input.storyId, input.inputDigests))
    ) {
      const stored = await recordUnreservedStep(tx, {
        ...input,
        reason: 'content-erased',
        inputManifest: { ...manifest },
      });
      return { kind: 'ended', ...stored };
    }

    const purpose = WRITER_PURPOSES.find((p) => p === attempt.purpose);
    if (!purpose || attempt.usageOperationId === null) {
      throw new Error('story play attempt has no funded operation');
    }
    const operation = await readOperation(tx, {
      operationId: attempt.usageOperationId,
    });
    if (operation === undefined) {
      return { kind: 'refused', reason: 'operation_missing' };
    }
    const refusal = await spendingRefusal(tx, fin, {
      userId: input.userId,
      storyId: input.storyId,
      accountId: operation.accountId,
    });
    if (refusal !== undefined) {
      return { kind: 'refused', reason: refusal };
    }
    const operationDeadline = new Date(operation.deadline).toISOString();
    const expiresAt = new Date(
      Math.min(Date.parse(input.deadline), Date.parse(operationDeadline)),
    ).toISOString();
    const policy = deps.policy[purpose];
    const quote = buildStepQuote({
      wire: input.wire,
      maxOutputTokens: input.maxOutputTokens,
      policy,
      executionInvocationId: operation.operationId,
      expiresAt,
    });
    const binding = buildAttemptBinding({
      operation: {
        operationId: attempt.usageOperationId,
        expiresAt: operationDeadline,
      },
      attemptId: input.attemptId,
      stepId: input.stepId,
      try: input.try,
      quote,
      deadline: input.deadline,
    });
    const result = await reserve(tx, fin, {
      operationId: attempt.usageOperationId,
      execution: input.executorRef,
      attemptKey: binding.physicalDispatchKey,
      source: USAGE_SOURCE,
      provider: policy.providerId,
      item: policy.modelId,
      amountMicrousd: BigInt(quote.boundMicrousd),
    });
    if (result.status === 'conflict') {
      return { kind: 'refused', reason: 'conflict' };
    }
    if (result.status === 'denied') {
      return { kind: 'refused', reason: result.reason };
    }
    if (existing === undefined) {
      await tx.execute(sql`
        with allocated as (
          update story_play_attempt set next_event_ordinal = next_event_ordinal + 1
          where id = ${input.attemptId}
          returning next_event_ordinal - 1 as ordinal
        )
        insert into story_play_step
          (attempt_id, step_id, logical_attempt_id, story_id, ordinal, turn_id,
           parent_effect_key, status, usage_attempt_id, physical_dispatch_key,
           input_manifest)
        select ${input.attemptId}, ${input.stepId}, ${logicalAttemptId}, ${input.storyId},
               ordinal, ${input.turnId}, ${input.parentEffectKey ?? null}, 'reserved',
               ${result.attemptId},
               ${physicalDispatchKey(input.attemptId, input.stepId, input.try)},
               ${JSON.stringify({ ...manifest, binding })}::jsonb
        from allocated`);
    }
    return {
      kind: 'reserved',
      usageAttemptId: result.attemptId,
      binding,
      quote,
    };
  });
}

/**
 * T1 (DUR §7.1 step 1): the input is durably recorded and the money reserved before any
 * byte can be sent. An unknown commit is rerun once with the same key, which replays.
 */
export async function reserveStep(
  db: Db,
  deps: ReserveStepDeps,
  input: ReserveStepInput,
): Promise<FinanceResult<ReservedStep>> {
  const first = await reserveIn(db, deps, input);
  return first.status === 'commitUnknown' ? reserveIn(db, deps, input) : first;
}
