import {
  publishStep,
  type PublishOutcome,
} from '../publication/publish-step.js';
import { eq } from 'drizzle-orm';
import { readCaptureForAdmission } from '@offscreen/stories';
import { storyStep } from '../db/tables/progression.js';
import { begin } from './begin.js';
import { failAttempt, holdAttempt } from './close.js';
import { reportActivity } from './reports.js';
import type { AttemptDeps } from './deps.js';
import { runStoryteller } from './turn.js';

/** SP-80: how a `pending` publication is retried before it is left to recovery. */
export interface PublishRetry {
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
export async function publishSealed(
  deps: Pick<AttemptDeps, 'config'>,
  attemptId: string,
  executionRef: string,
  retry: PublishRetry,
): Promise<PublishOutcome> {
  const { config } = deps;
  const until = config.clock().getTime() + retry.runTimeoutMs;
  let delay = retry.firstDelayMs;
  for (;;) {
    const outcome = await publishStep(config, attemptId, executionRef);
    if (outcome.state !== 'pending' || config.clock().getTime() >= until) {
      return outcome;
    }
    await retry.wait(delay);
    delay = Math.min(delay * 2, retry.maxDelayMs);
  }
}

/** One run of an attempt: who runs it, how publication is retried and the caller's cancellation. */
export interface AttemptRun {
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
      const again = await publishSealed(
        deps,
        attemptId,
        executionRef,
        options.retry,
      );
      return again.state === 'published'
        ? { state: 'published', passage: again.passage }
        : { state: 'left', reason: `publication ${again.state}` };
    }
    return { state: 'left', reason: begun.state };
  }
  const { context } = begun;
  const policy = config.policy[context.kind][context.mode];
  const deadlineAt = context.startDeadline.getTime() + policy.deadlineMs;
  if (!(await runsCapturedConfiguration(config.db, context))) {
    const ended = await failAttempt(config, context, 'model_failure');
    return ended === 'failed'
      ? { state: 'failed' }
      : { state: 'left', reason: 'ended elsewhere' };
  }
  const turn = await runStoryteller(deps, context, deadlineAt, options.signal);
  if (turn.kind === 'held') {
    await holdAttempt(config, attemptId);
    return { state: 'held' };
  }
  if (turn.kind === 'failed') {
    const ended = await failAttempt(config, context, turn.reason);
    return ended === 'failed'
      ? { state: 'failed' }
      : { state: 'left', reason: 'ended elsewhere' };
  }
  await reportActivity(deps, {
    activity: 'publication',
    phase: 'start',
    attemptId,
  });
  const published = await publishSealed(
    deps,
    attemptId,
    executionRef,
    options.retry,
  );
  await reportActivity(deps, {
    activity: 'publication',
    phase: 'end',
    attemptId,
  });
  return published.state === 'published'
    ? { state: 'published', passage: published.passage }
    : { state: 'left', reason: `publication ${published.state}` };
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
