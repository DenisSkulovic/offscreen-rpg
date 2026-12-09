import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import {
  EXPENSE_PAGE_ROWS,
  readOperationExpense,
  type ExpenseRow,
  type ExpenseSummary,
} from '@offscreen/usage/composition';
import { z } from 'zod';
import type { Db } from '@offscreen/db';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  storyPlayStep,
} from '../db/tables/index.js';
import {
  attemptExpensePageSchema,
  INSPECTION_PAGE_BYTES,
  type AttemptExpensePage,
} from '../schemas/inspection.js';
import { inspectedRead, NOT_FOUND } from './audit.js';
import type { InspectionConfig } from './config.js';

// Must match writing/usage.ts::buildAdmission.
const TASK_NAMESPACE = 'story-play';
const CAPABILITY = 'play';

const cursorSchema = z.tuple([z.uuid(), z.uuid(), z.int().positive()]);

export const encodeExpenseCursor = (
  storyId: string,
  attemptId: string,
  lastUsageOrdinal: number,
): string =>
  Buffer.from(
    JSON.stringify([storyId, attemptId, lastUsageOrdinal]),
    'utf8',
  ).toString('base64url');

/** The last Usage ordinal of a cursor, or `undefined` unless it is exactly what `encodeExpenseCursor` wrote for this request. */
export function decodeExpenseCursor(
  storyId: string,
  attemptId: string,
  cursor: string,
): number | undefined {
  if (cursor.length > 512) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  const parsed = cursorSchema.safeParse(value);
  if (!parsed.success) {
    return undefined;
  }
  const [story, attempt, last] = parsed.data;
  return story === storyId &&
    attempt === attemptId &&
    encodeExpenseCursor(story, attempt, last) === cursor
    ? last
    : undefined;
}

interface StepRef {
  readonly stepId: string;
  readonly logicalAttemptId: string;
  readonly ordinal: bigint;
  readonly physicalDispatchKey: string | null;
}

const unavailable = (
  attemptId: string,
  coverage: 'not-recorded' | 'corrupt',
): AttemptExpensePage => ({ state: 'unavailable', attemptId, coverage });

/**
 * The page for Usage's summary and rows, with each row's Story Play step by Usage attempt
 * id. A step whose dispatch key or logical attempt differs from its Usage row, a step
 * missing from `steps` while one exists for the row, a broken bound or a malformed page is
 * `corrupt`, never shortened. A row without a step shows `step: null`.
 */
export function expensePageOf(
  scope: { storyId: string; attemptId: string; observedAt: Date },
  expense: {
    summary: ExpenseSummary;
    rows: readonly ExpenseRow[];
    next: number | null;
  },
  steps: ReadonlyMap<string, StepRef>,
): AttemptExpensePage {
  const { summary, rows, next } = expense;
  if (rows.length > EXPENSE_PAGE_ROWS) {
    return unavailable(scope.attemptId, 'corrupt');
  }
  // Checked by the page schema, which also refuses a disposition the page cannot show.
  const shown: object[] = [];
  for (const row of rows) {
    const step = steps.get(row.usageAttemptId);
    if (
      step !== undefined &&
      (step.physicalDispatchKey !== row.physicalDispatchKey ||
        step.logicalAttemptId !== row.logicalAttemptId)
    ) {
      return unavailable(scope.attemptId, 'corrupt');
    }
    shown.push({
      usageOrdinal: row.ordinal,
      step:
        step === undefined
          ? null
          : {
              stepId: step.stepId,
              logicalAttemptId: step.logicalAttemptId,
              ordinal: Number(step.ordinal),
            },
      state: row.state,
      disposition: row.disposition,
      held: row.held,
      reservedMicrousd: row.reservedMicrousd,
      actualUsd: row.actualUsd,
      final: row.final,
    });
  }
  const states = {
    reserved: 0,
    dispatch_committed: 0,
    uncertain: 0,
    settled: 0,
    released: 0,
  };
  for (const [name, count] of Object.entries(summary.states)) {
    if (!(name in states)) {
      return unavailable(scope.attemptId, 'corrupt');
    }
    states[name as keyof typeof states] = count;
  }
  const page = attemptExpensePageSchema.safeParse({
    state: 'available',
    attemptId: scope.attemptId,
    observedAt: scope.observedAt.toISOString(),
    transport: summary.transport,
    closedToNew: summary.closedToNew,
    disposition: summary.disposition,
    held: summary.held,
    capMicrousd: summary.capMicrousd,
    bookedUsd: summary.bookedUsd,
    settledMicrousd: summary.settledMicrousd,
    pendingMicrousd: summary.pendingMicrousd,
    unreservedMicrousd: summary.unreservedMicrousd,
    holdMicrousd: summary.holdMicrousd,
    attemptCount: summary.attemptCount,
    states,
    inputTokens: summary.inputTokens,
    outputTokens: summary.outputTokens,
    allowance: summary.allowance,
    rows: shown,
    nextCursor:
      next === null
        ? null
        : encodeExpenseCursor(scope.storyId, scope.attemptId, next),
  });
  return page.success &&
    Buffer.byteLength(JSON.stringify(page.data), 'utf8') <=
      INSPECTION_PAGE_BYTES
    ? page.data
    : unavailable(scope.attemptId, 'corrupt');
}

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
      const expense = await readOperationExpense(
        tx,
        {
          operationId: target.usageOperationId,
          taskNamespace: TASK_NAMESPACE,
          taskId: attemptId,
          storyId,
          purpose: target.purpose,
          capability: CAPABILITY,
          actorId: actor.userId,
          beneficiaryUserId: actor.userId,
        },
        afterOrdinal,
      );
      if (expense.status === 'unavailable') {
        return NOT_FOUND;
      }
      if (expense.status === 'corrupt') {
        return { kind: 'corrupt', page: unavailable(attemptId, 'corrupt') };
      }
      const steps = new Map<string, StepRef>();
      if (expense.rows.length > 0) {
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
              expense.rows.map((row) => row.usageAttemptId),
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
        expense,
        steps,
      );
      return { kind: page.state === 'available' ? 'ok' : 'corrupt', page };
    },
  );
}
