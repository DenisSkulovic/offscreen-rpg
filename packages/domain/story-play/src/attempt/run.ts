import { publishStep } from '../publication/publish-step.js';
import type { PublishOutcome } from '../publication/publish-decision.js';
import { eq } from 'drizzle-orm';
import { readCaptureForAdmission } from '@offscreen/stories';
import { storyStep } from '../db/tables/progression.js';
import { begin } from './begin.js';
import { failAttempt, holdAttempt, type ClosingAttempt } from './close.js';
import { traceRun, type RunEnd } from './telemetry.js';
import type { AttemptContext, FailureReason } from './context.js';
import type { AttemptDeps } from './deps.js';
import { runStoryteller } from './turn.js';

/** SP-80: how a `pending` publication is retried before it is left to recovery. */
interface PublishRetry {
  readonly wait: (ms: number) => Promise<void>;
  readonly firstDelayMs: number;
  readonly maxDelayMs: number;
  readonly runTimeoutMs: number;
}

export const DEFAULT_PUBLISH_RETRY: Omit<PublishRetry, 'wait'> = {
  firstDelayMs: 1_000,
  maxDelayMs: 30_000,
  runTimeoutMs: 10 * 60_000,
};

/** Publishes the sealed proposal; `pending` is retried with backoff until the run timeout. */
async function publishSealed(
  deps: Pick<AttemptDeps, 'config'>,
  run: AttemptRun & Pick<ClosingAttempt, 'tally'>,
): Promise<PublishOutcome> {
  const { config } = deps;
  const { attemptId, executionRef, retry, tally } = run;
  const until = config.clock().getTime() + retry.runTimeoutMs;
  let delay = retry.firstDelayMs;
  for (;;) {
    const outcome = await publishStep(config, attemptId, executionRef, tally);
    if (outcome.state !== 'pending' || config.clock().getTime() >= until) {
      return outcome;
    }
    await retry.wait(delay);
    delay = Math.min(delay * 2, retry.maxDelayMs);
  }
}

/** One run of an attempt: who runs it, how publication is retried and the caller's cancellation. */
interface AttemptRun {
  readonly attemptId: string;
  readonly executionRef: string;
  readonly retry: PublishRetry;
  readonly signal: AbortSignal;
}

export type AttemptEnd =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'failed' }
  | { readonly state: 'held' }
  /** Not run here: another state or execution owns the attempt, or publication is left to recovery. */
  | { readonly state: 'left'; readonly reason: string };

const publicationEnd = (
  outcome: PublishOutcome,
): Extract<AttemptEnd, { state: 'published' | 'left' }> =>
  outcome.state === 'published'
    ? { state: 'published', passage: outcome.passage }
    : { state: 'left', reason: `publication ${outcome.state}` };

/** A run's end, with what its span says beyond the state (SP-223). */
type TracedEnd = RunEnd & { readonly end: AttemptEnd };

const leftEnd = (end: AttemptEnd & { state: 'left' }): TracedEnd => ({
  end,
  outcome: 'left',
  reason: end.reason,
});

/** A known failure closes the operation as failed, unless another execution ended the attempt first. */
async function failedEnd(
  config: AttemptDeps['config'],
  context: AttemptContext & Pick<ClosingAttempt, 'tally'>,
  reason: FailureReason,
): Promise<TracedEnd> {
  const ended = await failAttempt(config, context, reason);
  return ended === 'other'
    ? leftEnd({ state: 'left', reason: 'ended elsewhere' })
    : { end: { state: 'failed' }, outcome: 'failed', reason: ended.reason };
}

/** The turn of a begun attempt, then its publication or recorded end. */
async function runBegun(
  deps: AttemptDeps,
  options: AttemptRun,
  context: AttemptContext,
): Promise<TracedEnd> {
  const { config } = deps;
  const { attemptId } = options;
  const policy = config.policy[context.kind][context.mode];
  const deadlineAt = context.startedAt.getTime() + policy.deadlineMs;
  if (!(await runsCapturedConfiguration(config.db, context))) {
    return failedEnd(config, context, 'model_failure');
  }
  const turn = await runStoryteller(deps, context, deadlineAt, options.signal);
  const { turnCode, tally } = turn;
  if (turn.kind === 'held') {
    await holdAttempt(config, attemptId, turn.reason, tally);
    return {
      end: { state: 'held' },
      outcome: 'held',
      reason: turn.reason,
      turnCode,
    };
  }
  if (turn.kind === 'failed') {
    const closing = { ...context, tally };
    return { ...(await failedEnd(config, closing, turn.reason)), turnCode };
  }
  const end = publicationEnd(await publishSealed(deps, { ...options, tally }));
  return end.state === 'left'
    ? { ...leftEnd(end), turnCode }
    : { end, outcome: 'published', turnCode };
}

/**
 * One attempt (SP-50): begin, the Storyteller's turn, then publication or a recorded end. A known
 * failure closes the operation as failed; an unknown outcome holds the attempt (SP-172). The
 * signal is the caller's cancellation (a Temporal cancellation reaches the attempt through it).
 */
export async function runAttempt(
  deps: AttemptDeps,
  options: AttemptRun,
): Promise<AttemptEnd> {
  const { config } = deps;
  const { attemptId, executionRef } = options;
  const begun = await begin(config, attemptId, executionRef);
  if (begun.kind === 'other') {
    if (begun.state === 'published' || begun.state === 'sealed') {
      // SP-82, SP-175: a repeated run of a sealed or published attempt publishes once or returns its
      // passage; publication itself refuses an execution that does not own the attempt.
      const again = await publishSealed(deps, options);
      return publicationEnd(again);
    }
    return { state: 'left', reason: begun.state };
  }
  const { context } = begun;
  const ran = await traceRun(context, () => runBegun(deps, options, context));
  return ran.end;
}

/** SP-52: the story's configuration is still the one this step was admitted on. */
async function runsCapturedConfiguration(
  db: AttemptDeps['config']['db'],
  context: { readonly storyId: string; readonly stepId: string },
): Promise<boolean> {
  const [step] = await db
    .select({ revision: storyStep.configurationRevision })
    .from(storyStep)
    .where(eq(storyStep.id, context.stepId));
  const current = await db.transaction((tx) =>
    readCaptureForAdmission(tx, context.storyId),
  );
  return step?.revision === current.configurationRevision;
}
