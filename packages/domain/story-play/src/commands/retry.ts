import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  inspectOperation,
  type FinanceLock,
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

type Inspection = NonNullable<Awaited<ReturnType<typeof inspectOperation>>>;

/**
 * The financial clearance of a failed attempt (DUR section 8): its operation is closed to
 * new effects, nothing is held, pending, uncertain or conflicting, and no expense is
 * pending.
 */
export function isClearedForRetry(
  operation: Pick<Inspection, 'closedToNew' | 'held'> & {
    readonly totals: Pick<Inspection['totals'], 'pendingMicrousd'>;
    readonly attempts: readonly Pick<
      Inspection['attempts'][number],
      'disposition'
    >[];
  },
): boolean {
  return (
    operation.closedToNew &&
    !operation.held &&
    operation.totals.pendingMicrousd === '0' &&
    operation.attempts.every(
      ({ disposition }) =>
        disposition === 'settled' || disposition === 'definitelyUnsent',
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
  fin: FinanceLock,
  usageOperationId: string,
  scope: {
    readonly actorId: string;
    readonly accountId: string;
    readonly purpose: WriterPurpose;
  },
): Promise<boolean> {
  const operation = await inspectOperation(
    tx,
    fin,
    { by: 'id', operationId: usageOperationId },
    scope,
  );
  return operation !== null && isClearedForRetry(operation);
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
  if (!(await retryCleared(tx, fin, usageOperationId, scope))) {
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
