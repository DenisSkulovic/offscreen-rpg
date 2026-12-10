import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import { readOperation } from '@offscreen/usage/composition';
import { z } from 'zod';
import type { Db } from '@offscreen/db';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  storyPlayStep,
} from '../db/tables/index.js';
import type { AttemptExpensePage } from '../schemas/inspection.js';
import { taskKeyOf } from '../writing/usage.js';
import { inspectedRead, NOT_FOUND } from './audit.js';
import type { InspectionConfig } from './config.js';
import {
  decodeExpenseCursor,
  expensePageOf,
  unavailable,
  type StepRef,
} from './expense-page.js';


const inputSchema = z.strictObject({
  storyId: z.uuid(),
  attemptId: z.uuid(),
  after: z.string().optional(),
  requestCorrelation: z.string().min(1).max(256),
});

export type ReadAttemptExpenseResult =
  | { readonly kind: 'ok' | 'corrupt'; readonly page: AttemptExpensePage }
  | { readonly kind: 'invalid-cursor' }
  | typeof NOT_FOUND;

/**
 * The recorded expense of one attempt's own Usage operation: money and measured tokens
 * from Usage, with each dispatch matched to this attempt's steps. The operation is found
 * only through this story's attempt and this inspector's own admission; anything else
 * answers not found. One audit row per request.
 */
export async function readAttemptExpense(
  db: Db,
  cfg: InspectionConfig,
  actor: Actor,
  input: {
    storyId: string;
    attemptId: string;
    after?: string | undefined;
    requestCorrelation: string;
  },
): Promise<ReadAttemptExpenseResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    return NOT_FOUND;
  }
  const { storyId, attemptId, after, requestCorrelation } = parsed.data;
  return inspectedRead(
    db,
    cfg,
    actor,
    {
      storyId,
      object: attemptId,
      action: 'attempt-expense',
      requestCorrelation,
    },
    async (tx): Promise<ReadAttemptExpenseResult> => {
      const [target] = await tx
        .select({
          usageOperationId: storyPlayAttempt.usageOperationId,
          purpose: storyPlayAdmission.purpose,
          observedAt: sql<string>`now()`,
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
      if (target === undefined) {
        return NOT_FOUND;
      }
      let afterOrdinal: number | undefined;
      if (after !== undefined) {
        afterOrdinal = decodeExpenseCursor(storyId, attemptId, after);
        if (afterOrdinal === undefined) {
          return { kind: 'invalid-cursor' };
        }
      }
      if (target.usageOperationId === null) {
        return {
          kind: 'ok',
          page: unavailable(attemptId, 'not-recorded'),
        };
      }
      const operation = await readOperation(tx, {
        operationId: target.usageOperationId,
      });
      // Only this story's attempt, admitted by this inspector, is found.
      if (
        operation === undefined ||
        operation.taskKey !== taskKeyOf(attemptId) ||
        operation.storyId !== storyId ||
        operation.purpose !== target.purpose ||
        operation.actorId !== actor.userId
      ) {
        return NOT_FOUND;
      }
      const skip = afterOrdinal ?? 0;
      if (skip > operation.attempts.length) {
        return { kind: 'invalid-cursor' };
      }
      const steps = new Map<string, StepRef>();
      if (operation.attempts.length > 0) {
        const found = await tx
          .select({
            usageAttemptId: storyPlayStep.usageAttemptId,
            stepId: storyPlayStep.stepId,
            logicalAttemptId: storyPlayStep.logicalAttemptId,
            ordinal: storyPlayStep.ordinal,
            physicalDispatchKey: storyPlayStep.physicalDispatchKey,
            attemptId: storyPlayStep.attemptId,
            storyId: storyPlayStep.storyId,
          })
          .from(storyPlayStep)
          .where(
            inArray(
              storyPlayStep.usageAttemptId,
              operation.attempts.map((attempt) => attempt.attemptId),
            ),
          );
        for (const step of found) {
          // A step of another attempt or story under this operation's Usage attempt is a broken association.
          if (
            step.usageAttemptId === null ||
            step.attemptId !== attemptId ||
            step.storyId !== storyId
          ) {
            return { kind: 'corrupt', page: unavailable(attemptId, 'corrupt') };
          }
          steps.set(step.usageAttemptId, step);
        }
      }
      const page = expensePageOf(
        { storyId, attemptId, observedAt: new Date(target.observedAt) },
        operation,
        skip,
        steps,
      );
      return { kind: page.state === 'available' ? 'ok' : 'corrupt', page };
    },
  );
}
