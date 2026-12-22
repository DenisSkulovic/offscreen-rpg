import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { StoryPlayConfig } from '../commands/shared.js';
import {
  NON_FINAL_ATTEMPT_STATES,
  storyAttempt,
} from '../db/tables/progression.js';
import { publishStep } from '../publication/publish-step.js';
import { failAttempt, holdAttempt } from './close.js';
import { readAttempt } from './context.js';
import { everyCallAccepted } from '@offscreen/model-execution';
import { unknownOutcomeOf } from './recovery-calls.js';
import {
  failureOf,
  hasEnded,
  planOf,
  type ExecutionState,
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
 * A held attempt whose every model result is committed was held for an effect now resolved: it runs again
 * under its execution and its replay applies the write once (SP-110, SP-172). True when the attempt was held.
 */
async function resumeResolvedHold(run: RecoveryRun, row: AttemptRow) {
  const { config } = run;
  if (
    row.state !== 'held' ||
    !(await everyCallAccepted(config.db, row.operationId))
  ) {
    return false;
  }
  const resumed = await config.db
    .update(storyAttempt)
    .set({ state: 'running', updatedAt: config.clock().toISOString() })
    .where(and(eq(storyAttempt.id, row.id), eq(storyAttempt.state, 'held')))
    .returning({ id: storyAttempt.id });
  // Only the pass that moved it out of held starts it.
  if (resumed.length > 0) {
    await run.startAttempt(row.id);
  }
  return true;
}

/** SP-112: an ended, unsealed attempt fails only when every call and tool effect is known; else it is held. */
async function settle(run: RecoveryRun, row: AttemptRow, execution: string) {
  const { config } = run;
  const found = await readAttempt(config, row.id);
  if (found === undefined) {
    return;
  }
  const unknown = await unknownOutcomeOf(config, {
    attemptId: row.id,
    storyId: found.step.storyId,
    operationId: row.operationId,
    executionRef: execution,
  });
  if (unknown !== undefined) {
    await holdAttempt(config, row.id, unknown);
    return;
  }
  if (await resumeResolvedHold(run, row)) {
    return;
  }
  const policy =
    config.policy[found.step.kind === 'opening' ? 'opening' : 'continuation'][
      found.mode
    ];
  await failAttempt(
    config,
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
  switch (plan.onceEnded) {
    case 'expire':
      await failAttempt(
        config,
        { attemptId: row.id, operationId: row.operationId, executionRef: null },
        'deadline',
      );
      return;
    case 'publish':
      // The sealed proposal is all a publication needs.
      await publishStep(config, row.id, plan.execution);
      return;
    case 'settle':
      await settle(run, row, plan.execution);
  }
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
