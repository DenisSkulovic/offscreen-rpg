import { asc, eq, inArray, sql } from 'drizzle-orm';
import type { StoryPlayConfig } from '../story-play-config.types.js';
import {
  NON_FINAL_ATTEMPT_STATES,
  storyAttempt,
} from '../db/tables/progression.js';
import type { AttemptEndServices } from '../story-play.module.js';
import { settleAttemptCalls } from './recovery-calls.js';
import {
  failureOf,
  hasEnded,
  planOf,
  type ExecutionState,
  type RecoveryPlan,
} from './recovery-decision.js';

/** SP-199: how often a pass runs, how many rows it takes and when it must have ended. */
export interface RecoveryLimits {
  readonly intervalMs: number;
  readonly rows: number;
  readonly runTimeoutMs: number;
}
export const DEFAULT_RECOVERY_LIMITS: RecoveryLimits = {
  intervalMs: 60_000,
  rows: 100,
  runTimeoutMs: 10 * 60_000,
};

export interface RecoveryRun {
  readonly config: StoryPlayConfig;
  readonly attemptEnds: AttemptEndServices;
  /** The engine's answer for an attempt's recorded execution; null: it was never bound. */
  lookupExecution(attempt: {
    readonly attemptId: string;
    readonly executionRef: string | null;
  }): Promise<ExecutionState>;
  startAttempt(attemptId: string): Promise<void>;
  readonly limits?: Partial<RecoveryLimits>;
  /** The pass stops taking rows when this aborts (SP-114). */
  readonly signal?: AbortSignal;
}

type AttemptRow = typeof storyAttempt.$inferSelect;

async function executionEnded(
  run: RecoveryRun,
  row: AttemptRow,
): Promise<boolean> {
  const answer = await run.lookupExecution({
    attemptId: row.id,
    executionRef: row.executionRef,
  });
  return hasEnded(answer, row, run.config.clock());
}

/**
 * SP-110: ends an attempt whose execution ended. The calls it left open are settled first; then a
 * sealed one is published and any other fails (SP-112).
 */
async function end(
  run: RecoveryRun,
  row: AttemptRow,
  plan: Extract<RecoveryPlan, { onceEnded: 'publish' | 'settle' }>,
) {
  const { config } = run;
  const { execution } = plan;
  const { attempts, operations, publishPassage, failAttempt } = run.attemptEnds;
  const found = await attempts.find(row.id);
  if (found === undefined) {
    return;
  }
  const { mode } = await operations.read(row.id, row.operationId);
  await settleAttemptCalls(run.attemptEnds.modelExecution.openCalls, {
    attemptId: row.id,
    storyId: found.step.storyId,
    operationId: row.operationId,
    executionRef: execution,
  });
  if (plan.onceEnded === 'publish') {
    // The sealed proposal is all a publication needs.
    await publishPassage.publish(row.id, execution);
    return;
  }
  const policy =
    config.policy[found.step.kind === 'opening' ? 'opening' : 'continuation'][
      mode
    ];
  await failAttempt.fail(
    {
      attemptId: row.id,
      operationId: row.operationId,
      executionRef: execution,
    },
    failureOf(row.startedAt, policy.deadlineMs, config.clock()),
  );
}

/** Does what the plan says; anything but a start waits for the attempt's execution to end (SP-111). */
async function recoverOne(run: RecoveryRun, row: AttemptRow): Promise<void> {
  const { config } = run;
  const plan = planOf(row, config.clock());
  if ('now' in plan) {
    await (plan.now === 'start' ? run.startAttempt(row.id) : undefined);
    return;
  }
  if (!(await executionEnded(run, row))) {
    return;
  }
  if (plan.onceEnded !== 'expire') {
    await end(run, row, plan);
    return;
  }
  await run.attemptEnds.failAttempt.fail(
    { attemptId: row.id, operationId: row.operationId, executionRef: null },
    'deadline',
  );
}

/** SP-116: the attempt's turn is taken before it is examined, so an examination that throws still yields. */
async function markExamined(run: RecoveryRun, row: AttemptRow) {
  await run.config.db
    .update(storyAttempt)
    .set({ recoveryExaminedAt: sql`now()` })
    .where(eq(storyAttempt.id, row.id));
}

/**
 * One bounded recovery pass (SP-110): the non-final attempts recovery examined least recently
 * first, up to the row limit (SP-116). Each row is its own unit: one that throws does not stop
 * the others, and its error is raised after the pass. Recovery never sends, regenerates or
 * retries a model call.
 */
export async function recoverAttempts(run: RecoveryRun): Promise<void> {
  const rows = run.limits?.rows ?? DEFAULT_RECOVERY_LIMITS.rows;
  const batch = await run.config.db
    .select()
    .from(storyAttempt)
    .where(inArray(storyAttempt.state, NON_FINAL_ATTEMPT_STATES))
    .orderBy(asc(storyAttempt.recoveryExaminedAt), asc(storyAttempt.id))
    .limit(rows);
  const errors: unknown[] = [];
  for (const row of batch) {
    if (run.signal?.aborted === true) {
      break;
    }
    try {
      await markExamined(run, row);
      await recoverOne(run, row);
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) {
    throw new AggregateError(errors, 'recovery of some attempts failed');
  }
}
