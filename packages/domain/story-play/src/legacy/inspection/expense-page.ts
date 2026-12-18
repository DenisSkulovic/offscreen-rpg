import type { AttemptView, OperationView } from '@offscreen/usage/composition';
import { z } from 'zod';
import {
  ATTEMPT_EXPENSE_ROWS_MAX,
  attemptExpensePageSchema,
  INSPECTION_PAGE_BYTES,
  type AttemptExpensePage,
  type AttemptExpenseRow,
} from '../schemas/inspection.js';

/*
 * The development expense page of one attempt, projected from Usage's view of its
 * operation, and the cursor that pages it. Pure: the read is in `attempt-expense.ts`.
 */

const cursorSchema = z.tuple([z.uuid(), z.uuid(), z.int().positive()]);

export const isExpectedOperation = (
  operation: OperationView | undefined,
  expected: {
    readonly taskKey: string;
    readonly storyId: string;
    readonly purpose: string;
    readonly actorId: string;
  },
): operation is OperationView => {
  if (operation?.taskKey !== expected.taskKey) {
    return false;
  }
  return (
    operation.storyId === expected.storyId &&
    operation.purpose === expected.purpose &&
    operation.actorId === expected.actorId
  );
};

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

export interface StepRef {
  readonly stepId: string;
  readonly logicalAttemptId: string;
  readonly ordinal: bigint;
  readonly physicalDispatchKey: string | null;
}

export const unavailable = (
  attemptId: string,
  coverage: 'not-recorded' | 'corrupt',
): AttemptExpensePage => ({ state: 'unavailable', attemptId, coverage });

type Disposition = AttemptExpenseRow['disposition'];
type RowState = AttemptExpenseRow['state'];

function stateOf(attempt: AttemptView): RowState {
  if (attempt.state !== 'authorized') {
    return attempt.state;
  }
  return attempt.flags.includes('unknown_outcome')
    ? 'uncertain'
    : 'dispatch_committed';
}

function dispositionOf(attempt: AttemptView): Disposition {
  if (
    attempt.flags.includes('amount_conflict') ||
    attempt.flags.includes('effect_conflict')
  ) {
    return 'conflict';
  }
  if (attempt.flags.length > 0) {
    return attempt.flags.includes('unknown_outcome') ? 'uncertain' : 'held';
  }
  if (attempt.state === 'released') {
    return 'definitelyUnsent';
  }
  return attempt.state === 'settled' ? 'settled' : 'pending';
}

/** The operation's disposition: its worst attempt's, in this order. */
const DISPOSITION_ORDER: readonly Disposition[] = [
  'conflict',
  'uncertain',
  'held',
  'pending',
  'settled',
  'definitelyUnsent',
];

function tokensOf(attempts: readonly AttemptView[], name: string) {
  let measured = 0;
  let known = 0;
  let unknown = 0;
  let notFinal = 0;
  for (const attempt of attempts) {
    const value = attempt.measurements?.[name];
    if (attempt.state !== 'settled') {
      notFinal += 1;
    } else if (value === undefined) {
      unknown += 1;
    } else {
      known += 1;
      measured += value;
    }
  }
  return { measured, known, unknown, notFinal };
}

function countStates(attempts: readonly AttemptView[]) {
  const states: Record<RowState, number> = {
    reserved: 0,
    dispatch_committed: 0,
    uncertain: 0,
    settled: 0,
    released: 0,
  };
  for (const attempt of attempts) {
    states[stateOf(attempt)] += 1;
  }
  return states;
}

/** One Usage attempt as an expense row, with its Story Play step when there is one. */
const rowOf = (
  attempt: AttemptView,
  usageOrdinal: number,
  step: StepRef | undefined,
) => ({
  usageOrdinal,
  step:
    step === undefined
      ? null
      : {
          stepId: step.stepId,
          logicalAttemptId: step.logicalAttemptId,
          ordinal: Number(step.ordinal),
        },
  state: stateOf(attempt),
  disposition: dispositionOf(attempt),
  held: attempt.flags.length > 0,
  reservedMicrousd: attempt.amountMicrousd.toString(),
  actualUsd: attempt.costUsd,
  final:
    attempt.state === 'settled'
      ? {
          source: attempt.settledBy === 'runtime' ? 'runtime' : 'operator',
          inputTokens: attempt.measurements?.input_tokens ?? null,
          outputTokens: attempt.measurements?.output_tokens ?? null,
        }
      : null,
});

/**
 * The page of one operation's expense, after Usage ordinal `after`, with each row's Story
 * Play step by Usage attempt id. A step whose dispatch key differs from its Usage attempt
 * key, or a page the schema refuses or that exceeds the page byte limit, is `corrupt`,
 * never shortened. A row without a step shows `step: null`.
 */
export function expensePageOf(
  scope: { storyId: string; attemptId: string; observedAt: Date },
  operation: OperationView,
  after: number,
  steps: ReadonlyMap<string, StepRef>,
): AttemptExpensePage {
  const { attempts } = operation;
  const states = countStates(attempts);
  const dispositions = new Set(attempts.map(dispositionOf));
  const page = attempts.slice(after, after + ATTEMPT_EXPENSE_ROWS_MAX);
  const rows = [];
  for (const [index, attempt] of page.entries()) {
    const step = steps.get(attempt.attemptId);
    if (step !== undefined && step.physicalDispatchKey !== attempt.attemptKey) {
      return unavailable(scope.attemptId, 'corrupt');
    }
    rows.push(rowOf(attempt, after + index + 1, step));
  }
  const last = after + page.length;
  const parsed = attemptExpensePageSchema.safeParse({
    state: 'available',
    attemptId: scope.attemptId,
    observedAt: scope.observedAt.toISOString(),
    transport: operation.mode,
    closedToNew: operation.closedAt !== null,
    disposition:
      DISPOSITION_ORDER.find((d) => dispositions.has(d)) ?? 'settled',
    held: attempts.some(({ flags }) => flags.length > 0),
    capMicrousd: operation.capMicrousd.toString(),
    bookedUsd: operation.settledUsd,
    settledMicrousd: operation.settledMicrousd.toString(),
    pendingMicrousd: operation.reservedMicrousd.toString(),
    unreservedMicrousd: operation.unreservedMicrousd.toString(),
    holdMicrousd: operation.heldMicrousd.toString(),
    attemptCount: attempts.length,
    states,
    inputTokens: tokensOf(attempts, 'input_tokens'),
    outputTokens: tokensOf(attempts, 'output_tokens'),
    allowance: { status: 'not-recorded' },
    rows,
    nextCursor:
      last < attempts.length
        ? encodeExpenseCursor(scope.storyId, scope.attemptId, last)
        : null,
  });
  return parsed.success &&
    Buffer.byteLength(JSON.stringify(parsed.data), 'utf8') <=
      INSPECTION_PAGE_BYTES
    ? parsed.data
    : unavailable(scope.attemptId, 'corrupt');
}
