import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  readOperation,
  type OperationView,
} from '@offscreen/usage/composition';
import type { Tx } from '@offscreen/db';
import { readCaptureForAdmission } from '@offscreen/stories';
import { admittedCompositionHolds } from '../writing/composition-digest.js';
import { lockLatestAttempt } from '../writing/attempts/records.js';
import { storyPlayAdmission, storyPlayAttempt } from '../db/tables/index.js';
import { WRITER_PURPOSES, type WriterPurpose } from '../writing/policy.js';
import { isRetryablePredecessor } from './eligibility.js';
import { openAttemptOperation, type CommandContext } from './funding.js';
import { insertFundedAttempt } from './records.js';
import { refuse } from './refusals.js';

/**
 * The financial clearance of a failed attempt (DUR section 8): its operation is closed and
 * every call is settled or released with no open flag, so nothing is held.
 */
export function isClearedForRetry(
  operation: Pick<OperationView, 'closedAt' | 'attempts'>,
): boolean {
  return (
    operation.closedAt !== null &&
    operation.attempts.every(
      ({ state, flags }) =>
        (state === 'settled' || state === 'released') && flags.length === 0,
    )
  );
}

/**
 * Whether the operation of a failed attempt clears a retry by this actor and payer; the
 * command admits with it and the status reads offer with it. Missing or another actor's
 * operation reads as null and is not cleared.
 */
export async function retryCleared(
  tx: Tx,
  usageOperationId: string,
  scope: {
    readonly actorId: string;
    readonly accountId: string;
    readonly purpose: WriterPurpose;
  },
): Promise<boolean> {
  const operation = await readOperation(tx, { operationId: usageOperationId });
  if (operation === undefined) {
    return false;
  }
  return (
    operation.actorId === scope.actorId &&
    operation.accountId === scope.accountId &&
    operation.purpose === scope.purpose &&
    isClearedForRetry(operation)
  );
}

/** A named attempt of the story and its admission, which fixes the phase a retry pays for. */
export interface RetryTarget {
  readonly storyId: string;
  readonly attemptId: string;
  readonly admissionId: string;
  readonly purpose: WriterPurpose;
  readonly compositionDigest: string | null;
  readonly configurationRevision: number;
  readonly usageOperationId: string | null;
}

/** The named attempt's admission, or undefined when it is missing, foreign or not a writer phase. */
export async function readRetryTarget(
  tx: Tx,
  storyId: string,
  attemptId: string,
): Promise<RetryTarget | undefined> {
  const [row] = await tx
    .select({
      admissionId: storyPlayAdmission.id,
      purpose: storyPlayAdmission.purpose,
      compositionDigest: storyPlayAdmission.compositionDigest,
      configurationRevision: storyPlayAdmission.configurationRevision,
      usageOperationId: storyPlayAttempt.usageOperationId,
    })
    .from(storyPlayAttempt)
    .innerJoin(
      storyPlayAdmission,
      eq(storyPlayAdmission.id, storyPlayAttempt.admissionId),
    )
    .where(
      and(
        eq(storyPlayAttempt.id, attemptId),
        eq(storyPlayAdmission.storyId, storyId),
      ),
    );
  const purpose = WRITER_PURPOSES.find((p) => p === row?.purpose);
  return row && purpose ? { ...row, storyId, attemptId, purpose } : undefined;
}

/**
 * A new funded attempt of the target's admission. The named attempt must still be its
 * latest, a known failure with a cleared operation of this actor and payer, and the
 * admission's captured composition must still hold before new funding opens.
 */
export async function admitRetryAttempt(
  context: CommandContext & { readonly actorId: string },
  target: RetryTarget,
): Promise<{ admissionId: string; attemptId: string }> {
  const { tx, fin, accountId, actorId, policy } = context;
  const { storyId, admissionId, purpose, usageOperationId } = target;
  const predecessor = await lockLatestAttempt(tx, admissionId);
  if (
    predecessor?.id !== target.attemptId ||
    !isRetryablePredecessor(predecessor.status) ||
    usageOperationId === null
  ) {
    return refuse('retry_not_eligible');
  }
  const scope = { actorId, accountId, purpose };
  if (!(await retryCleared(tx, usageOperationId, scope))) {
    return refuse('retry_not_eligible');
  }
  // A retry runs the current writer: one the admission was not granted is refused before
  // a new financial operation opens.
  const capture = await readCaptureForAdmission(
    tx,
    storyId,
    target.configurationRevision,
  );
  if (
    !(await admittedCompositionHolds(
      target.compositionDigest,
      policy,
      purpose,
      capture,
    ))
  ) {
    return refuse('retry_not_eligible');
  }

  const attemptId = randomUUID();
  const opened = await openAttemptOperation(tx, fin, policy, {
    purpose,
    affordable: [purpose],
    attemptId,
    actorId,
    accountId,
    storyId,
  });
  await insertFundedAttempt(tx, {
    attemptId,
    admissionId,
    ordinal: predecessor.ordinal + 1,
    usageOperationId: opened,
  });
  return { admissionId, attemptId };
}
