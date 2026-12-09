import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor } from '@offscreen/document-collections';
import {
  inspectOperation,
  type FinanceLock,
} from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import { readCaptureForAdmission } from '@offscreen/stories';
import { admittedCompositionHolds } from '../writing/composition-digest.js';
import { lockLatestAttempt } from '../writing/attempts/records.js';
import { storyPlayAdmission, storyPlayAttempt } from '../db/tables/index.js';
import { retryRequestSchema } from '../schemas/commands.js';
import { WRITER_PURPOSES, type WriterPurpose } from '../writing/policy.js';
import type { WriterAdmissionPolicy } from '../writing/route-policy.js';
import { isRetryablePredecessor } from './eligibility.js';
import { openAttemptOperation } from './funding.js';
import { insertFundedAttempt } from './records.js';
import { refuse } from './refusals.js';
import {
  acceptStoryCommand,
  commandFields,
  type CommandDeps,
  type CommandPlan,
  type CommandResult,
} from './run-command.js';

const retryInputSchema = z.strictObject({
  ...commandFields,
  ...retryRequestSchema.shape,
});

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

/** The admission of the named attempt, which fixes the phase the retry pays for. */
async function retryPlan(
  tx: Tx,
  policy: WriterAdmissionPolicy,
  actor: Actor,
  storyId: string,
  expectedAttemptId: string,
): Promise<CommandPlan> {
  const [target] = await tx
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
        eq(storyPlayAttempt.id, expectedAttemptId),
        eq(storyPlayAdmission.storyId, storyId),
      ),
    );
  const phase = WRITER_PURPOSES.find((p) => p === target?.purpose);
  if (!target || !phase) {
    return refuse('retry_not_eligible');
  }
  const { admissionId, usageOperationId } = target;
  return {
    phase,
    admit: async ({ tx, fin, accountId }) => {
      const predecessor = await lockLatestAttempt(tx, admissionId);
      if (
        predecessor?.id !== expectedAttemptId ||
        !isRetryablePredecessor(predecessor.status) ||
        usageOperationId === null
      ) {
        return refuse('retry_not_eligible');
      }
      const scope = { actorId: actor.userId, accountId, purpose: phase };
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
          phase,
          capture,
        ))
      ) {
        return refuse('retry_not_eligible');
      }

      const attemptId = randomUUID();
      const opened = await openAttemptOperation(tx, fin, policy, {
        purpose: phase,
        affordable: [phase],
        attemptId,
        actorId: actor.userId,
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
    },
  };
}

/** A new attempt of the same admission after a known, cleared failure. Never automatic. */
export async function admitRetry(
  db: Db,
  deps: CommandDeps,
  actor: Actor,
  request: unknown,
): Promise<CommandResult> {
  const parsed = retryInputSchema.safeParse(request);
  if (!parsed.success) {
    return { status: 'refused', code: 'invalid_input' };
  }
  const { storyId, operationId, quoteToken, ...tuple } = parsed.data;
  return acceptStoryCommand(db, deps, {
    purpose: 'retry',
    tuple,
    actor,
    storyId,
    operationId,
    quoteToken,
    plan: (tx, policy) =>
      retryPlan(tx, policy, actor, storyId, tuple.expectedAttemptId),
  });
}
