import { sql } from 'drizzle-orm';
import type { WriterAdmissionPolicy } from '../route-policy.js';
import { AuthorityDenied, requireCurrentParticipant } from '@offscreen/stories';
import {
  authorizeDispatch,
  claimPermit,
  financeTransaction,
  lockActorAndPayer,
  releaseReserved,
  type AttemptBinding,
  type DispatchPermit,
  type PendingPermit,
  type RunRef,
} from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../../content/locks.js';
import type { FenceIdentity } from '../attempts/fence.js';
import type { STEP_STATUSES } from '../../db/tables/index.js';
import { storyPlayTrustedContext } from '../usage.js';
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
  readonly policy: WriterAdmissionPolicy;
  /** Usage operations; replaced only by unit tests. */
  readonly usage?: Partial<typeof USAGE>;
}

const USAGE = {
  lockActorAndPayer,
  authorizeDispatch,
  releaseReserved,
  claimPermit,
};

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
  | {
      readonly kind: 'committed';
      readonly pending: PendingPermit;
      readonly usageAttemptId: string;
    }
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'not_reserved' };

/** Rolls the Usage transition back when the step row could not follow it. */
class StepLeftReserved extends Error {}

/** Whether the actor still plays; takes the member row before the attempt row. */
async function anchorParticipant(
  tx: Tx,
  input: AuthorizeStepInput,
): Promise<void> {
  try {
    await requireCurrentParticipant(tx, {
      storyId: input.storyId,
      userId: input.userId,
      capability: 'play',
    });
  } catch (error) {
    // Not thrown on: Usage refuses below, and the reservation is then released.
    if (!(error instanceof AuthorityDenied)) {
      throw error;
    }
  }
}

/**
 * T2 (DUR §7.1 step 2): `reserved` becomes `dispatched` with the Usage attempt, or the
 * reservation is released and the try fails, in one transaction. The permit is claimed
 * only after that commit is acknowledged.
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
      await usage.lockActorAndPayer(tx, fin, input.userId);
      await lockContentScopeShared(tx, input.storyId);
      await anchorParticipant(tx, input);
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
        const released = await usage.releaseReserved(
          tx,
          fin,
          input.run,
          usageAttemptId,
          reason,
        );
        if (released.status !== 'released') {
          return { kind: 'not_reserved' };
        }
        await tx.execute(sql`
          update story_play_step
          set status = 'failed', reason = ${reason}, terminal_at = now()
          where ${where} and status = 'reserved'`);
        return { kind: 'refused', reason };
      };

      if (
        attempt.erasurePending ||
        !(await inputsLive(tx, input.storyId, step.input_manifest.inputDigests))
      ) {
        return release('content-erased');
      }

      const decision = await usage.authorizeDispatch(
        tx,
        fin,
        storyPlayTrustedContext(deps.policy, fin),
        input.run,
        usageAttemptId,
        input.binding,
        input.binding.deadline,
      );
      if (decision.status !== 'dispatchCommitted') {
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
      return {
        kind: 'committed',
        pending: decision.pending,
        usageAttemptId,
      };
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
  const claimed = usage.claimPermit(decided.pending, input.signal);
  return claimed.status === 'authorized'
    ? {
        kind: 'authorized',
        permit: claimed.permit,
        usageAttemptId: decided.usageAttemptId,
      }
    : { kind: 'no_permit', reason: claimed.reason };
}
