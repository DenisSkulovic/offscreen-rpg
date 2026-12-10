import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { AuthorityDenied } from '@offscreen/stories';
import {
  authorizeAttempt,
  financeTransaction,
  lockPayer,
  readOperation,
  releaseAttempt,
} from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../../content/locks.js';
import type { FenceIdentity } from '../attempts/fence.js';
import type { RunRef } from '../attempts/bind.js';
import type { STEP_STATUSES } from '../../db/tables/index.js';
import { spendingRefusal } from '../usage.js';
import type { AttemptBinding } from './binding.js';
import { inputsLive } from './capture.js';
import { lockStepAttempt, type StepManifest } from './reserve.js';

export interface AuthorizeStepInput extends FenceIdentity {
  readonly run: RunRef;
  readonly stepId: string;
  readonly try: number;
  /** From T1. */
  readonly binding: AttemptBinding;
  readonly signal: AbortSignal;
}

export interface AuthorizeStepDeps {
  /** Usage operations; replaced only by unit tests. */
  readonly usage?: Partial<typeof USAGE>;
}

const USAGE = {
  lockPayer,
  authorizeAttempt,
  releaseAttempt,
};

/**
 * The one send an authorized step allows: its exact bytes, once, before the step deadline
 * and while not aborted. Exists only after the authorization commit was acknowledged.
 */
export class DispatchPermit {
  #spent = false;
  constructor(private readonly binding: AttemptBinding) {}

  /** Spends the permit whatever the answer; true only for the bound bytes in time. */
  consume(signal: AbortSignal, bytes: Uint8Array): boolean {
    if (this.#spent) {
      return false;
    }
    this.#spent = true;
    return (
      !signal.aborted &&
      Date.now() < Date.parse(this.binding.deadline) &&
      createHash('sha256').update(bytes).digest('hex') ===
        this.binding.execution.bytesDigest
    );
  }
}

/** The transport's last check before its one send; synchronous, so the send follows at once. */
export function consumePermit(
  permit: DispatchPermit,
  signal: AbortSignal,
  bytes: Uint8Array,
): { readonly status: 'consumed' | 'denied' } {
  return { status: permit.consume(signal, bytes) ? 'consumed' : 'denied' };
}

export type AuthorizedStep =
  /** The only place a permit appears; never stored or returned again. */
  | {
      readonly kind: 'authorized';
      readonly permit: DispatchPermit;
      readonly usageAttemptId: string;
    }
  /** `dispatched` is committed but no permit exists: treat as possibly sent. */
  | { readonly kind: 'no_permit'; readonly reason: string }
  /** The reservation is released and the try is `failed` with this reason. */
  | { readonly kind: 'refused'; readonly reason: string }
  /** The try is no longer `reserved`; nothing was written. */
  | { readonly kind: 'not_reserved' }
  /** Nothing was written; the try stays as it was. */
  | { readonly kind: 'denied'; readonly reason: string }
  /** Unknown commit: no permit; the Workflow reads `recoverStep`. */
  | { readonly kind: 'commit_unknown' };

type Decided =
  | { readonly kind: 'committed'; readonly usageAttemptId: string }
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'not_reserved' };

/**
 * Why this reserved step may no longer be sent: erased input, a missing operation, lost
 * spending authority or a passed deadline. Undefined when it may.
 */
async function sendRefusal(
  tx: Parameters<typeof spendingRefusal>[0],
  fin: Parameters<typeof spendingRefusal>[1],
  input: AuthorizeStepInput,
  step: {
    readonly erasurePending: boolean;
    readonly inputDigests: StepManifest['inputDigests'];
  },
): Promise<string | undefined> {
  if (
    step.erasurePending ||
    !(await inputsLive(tx, input.storyId, step.inputDigests))
  ) {
    return 'content-erased';
  }
  const operation = await readOperation(tx, {
    operationId: input.binding.operationId,
  });
  if (operation === undefined) {
    return 'operation_missing';
  }
  const refusal = await spendingRefusal(tx, fin, {
    userId: input.userId,
    storyId: input.storyId,
    accountId: operation.accountId,
  });
  if (refusal !== undefined) {
    return refusal;
  }
  return Date.now() >= Date.parse(input.binding.deadline)
    ? 'deadline_passed'
    : undefined;
}

/** Rolls the Usage transition back when the step row could not follow it. */
class StepLeftReserved extends Error {}

/**
 * T2 (DUR §7.1 step 2): `reserved` becomes `dispatched` with the Usage attempt, or the
 * reservation is released and the try fails, in one transaction. The permit is made only
 * after that commit is acknowledged.
 */
export async function authorizeStep(
  db: Db,
  deps: AuthorizeStepDeps,
  input: AuthorizeStepInput,
): Promise<AuthorizedStep> {
  if (input.signal.aborted) {
    return { kind: 'denied', reason: 'aborted' };
  }
  const usage = { ...USAGE, ...deps.usage };
  const logicalAttemptId = String(input.try);
  const where = sql`attempt_id = ${input.attemptId} and step_id = ${input.stepId}
    and logical_attempt_id = ${logicalAttemptId}`;

  let result;
  try {
    result = await financeTransaction(db, async (tx, fin): Promise<Decided> => {
      await usage.lockPayer(tx, fin, input.userId);
      await lockContentScopeShared(tx, input.storyId);
      const attempt = await lockStepAttempt(tx, input);
      if (attempt.status !== 'running') {
        throw new AuthorityDenied();
      }
      const { rows } = await tx.execute<{
        status: (typeof STEP_STATUSES)[number];
        usage_attempt_id: string | null;
        input_manifest: StepManifest;
      }>(sql`
        select status, usage_attempt_id, input_manifest from story_play_step
        where ${where} for update`);
      const step = rows[0];
      if (step === undefined) {
        throw new Error('story play step is missing');
      }
      if (step.status !== 'reserved') {
        return { kind: 'not_reserved' };
      }
      // A `reserved` row always has a Usage attempt (story_play_step_unreserved_check).
      const usageAttemptId = step.usage_attempt_id!;

      const release = async (reason: string): Promise<Decided> => {
        const released = await usage.releaseAttempt(tx, fin, {
          attemptId: usageAttemptId,
          execution: input.executorRef,
        });
        if (released.status !== 'released') {
          return { kind: 'not_reserved' };
        }
        await tx.execute(sql`
          update story_play_step
          set status = 'failed', reason = ${reason}, terminal_at = now()
          where ${where} and status = 'reserved'`);
        return { kind: 'refused', reason };
      };

      const refusal = await sendRefusal(tx, fin, input, {
        erasurePending: attempt.erasurePending,
        inputDigests: step.input_manifest.inputDigests,
      });
      if (refusal !== undefined) {
        return release(refusal);
      }
      const decision = await usage.authorizeAttempt(tx, fin, {
        attemptId: usageAttemptId,
        execution: input.executorRef,
      });
      if (decision.status !== 'authorized') {
        return release(
          decision.status === 'denied' ? decision.reason : decision.status,
        );
      }
      const moved = await tx.execute(sql`
        update story_play_step set status = 'dispatched', dispatched_at = now()
        where ${where} and status = 'reserved' returning attempt_id`);
      if (moved.rows.length !== 1) {
        throw new StepLeftReserved();
      }
      return { kind: 'committed', usageAttemptId };
    });
  } catch (error) {
    if (error instanceof StepLeftReserved) {
      return { kind: 'not_reserved' };
    }
    throw error;
  }

  if (result.status === 'commitUnknown') {
    return { kind: 'commit_unknown' };
  }
  if (result.status !== 'committed') {
    return {
      kind: 'denied',
      reason: result.status === 'denied' ? result.reason : result.status,
    };
  }
  const decided = result.value;
  if (decided.kind !== 'committed') {
    return decided;
  }
  if (input.signal.aborted) {
    return { kind: 'no_permit', reason: 'aborted' };
  }
  if (Date.now() >= Date.parse(input.binding.deadline)) {
    return { kind: 'no_permit', reason: 'expired' };
  }
  return {
    kind: 'authorized',
    permit: new DispatchPermit(input.binding),
    usageAttemptId: decided.usageAttemptId,
  };
}
