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

/** The longest an attempt's Workflow runs; the engine not knowing a run after this is its answer (SP-111). */
export const ATTEMPT_RUN_TIMEOUT_MS = 24 * 60 * 60 * 1000;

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

/**
 * The engine's answer about an execution. `ended`: it closed, or (for an attempt never bound) no
 * execution exists. `running`: it has not ended. `unknown`: the engine does not know the run. A
 * failed lookup throws.
 */
type ExecutionState = 'ended' | 'running' | 'unknown';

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

/** SP-111: ended on the engine's answer, or on its not knowing a run past the run timeout. */
async function executionEnded(
  run: RecoveryRun,
  row: AttemptRow,
): Promise<boolean> {
  const answer = await run.lookupExecution({
    attemptId: row.id,
    executionRef: row.executionRef,
  });
  if (answer === 'ended') {
    return true;
  }
  return (
    answer === 'unknown' &&
    row.executionRef !== null &&
    run.config.clock().getTime() - Date.parse(row.updatedAt) >=
      ATTEMPT_RUN_TIMEOUT_MS
  );
}

/** SP-113: an attempt never started is started, or failed once its deadline passed and no execution ran it. */
async function recoverAdmitted(run: RecoveryRun, row: AttemptRow) {
  if (run.config.clock().getTime() < Date.parse(row.startDeadline)) {
    await run.startAttempt(row.id);
    return;
  }
  if (await executionEnded(run, row)) {
    await failAttempt(
      run.config,
      { attemptId: row.id, operationId: row.operationId, executionRef: null },
      'deadline',
    );
  }
}

/** SP-110: a sealed attempt whose execution ended is published; the sealed proposal is all it needs. */
async function recoverSealed(run: RecoveryRun, row: AttemptRow) {
  if (row.executionRef !== null && (await executionEnded(run, row))) {
    await publishStep(run.config, row.id, row.executionRef);
  }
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
async function recoverUnsealed(run: RecoveryRun, row: AttemptRow) {
  const { config } = run;
  if (row.executionRef === null || !(await executionEnded(run, row))) {
    return;
  }
  const found = await readAttempt(config.db, row.id);
  if (found === undefined) {
    return;
  }
  const unknown = await unknownOutcomeOf(config, {
    attemptId: row.id,
    storyId: found.step.storyId,
    operationId: row.operationId,
    executionRef: row.executionRef,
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
  const late =
    row.startedAt !== null &&
    config.clock().getTime() >= Date.parse(row.startedAt) + policy.deadlineMs;
  await failAttempt(
    config,
    {
      attemptId: row.id,
      operationId: row.operationId,
      executionRef: row.executionRef,
    },
    late ? 'deadline' : 'model_failure',
  );
}

function recoverOne(run: RecoveryRun, row: AttemptRow): Promise<void> {
  if (row.state === 'admitted') {
    return recoverAdmitted(run, row);
  }
  if (row.state === 'sealed') {
    return recoverSealed(run, row);
  }
  // A held attempt that carries a seal is the sealed one's to publish, never to fail.
  return row.proposal === null ? recoverUnsealed(run, row) : Promise.resolve();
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
