import { publishStep } from '../publication/publish-step.js';
import type { PublishOutcome } from '../publication/publish-decision.js';
import { eq } from 'drizzle-orm';
import { readCaptureForAdmission } from '@offscreen/stories';
import { storyStep } from '../db/tables/progression.js';
import { begin } from './begin.js';
import { failAttempt, type ClosingAttempt } from './close.js';
import { traceRun, type RunEnd } from './telemetry.js';
import type { AttemptContext, FailureReason } from './context.js';
import type { AttemptDeps } from './deps.js';
import { runStoryteller } from './turn.js';

/** One run of an attempt: who runs it and the caller's cancellation. */
interface AttemptRun {
  readonly attemptId: string;
  readonly executionRef: string;
  readonly signal: AbortSignal;
}

export type AttemptEnd =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'failed' }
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

type Closing = AttemptContext & Pick<ClosingAttempt, 'tally'>;

async function publishedEnd(
  config: AttemptDeps['config'],
  { attemptId, executionRef, tally }: Closing,
): Promise<TracedEnd> {
  const end = publicationEnd(
    await publishStep(config, attemptId, executionRef, tally),
  );
  return end.state === 'left' ? leftEnd(end) : { end, outcome: 'published' };
}

/**
 * A failure closes the attempt and its operation. One that is sealed after all, because only the
 * seal's acknowledgement was lost, is published (SP-82); one another execution ended is left.
 */
async function failedEnd(
  config: AttemptDeps['config'],
  context: Closing,
  reason: FailureReason,
): Promise<TracedEnd> {
  const ended = await failAttempt(config, context, reason);
  return ended === 'other'
    ? publishedEnd(config, context)
    : { end: { state: 'failed' }, outcome: 'failed', reason: ended.reason };
}

/** The turn of a begun attempt, then its publication or recorded end. */
async function runBegun(
  deps: AttemptDeps,
  options: AttemptRun,
  context: AttemptContext,
): Promise<TracedEnd> {
  const { config } = deps;
  const policy = config.policy[context.kind][context.mode];
  const deadlineAt = context.startedAt.getTime() + policy.deadlineMs;
  if (!(await runsCapturedConfiguration(config.db, context))) {
    return failedEnd(config, context, 'model_failure');
  }
  const turn = await runStoryteller(deps, context, deadlineAt, options.signal);
  const { turnCode, tally } = turn;
  const closing = { ...context, tally };
  const end =
    turn.kind === 'failed'
      ? await failedEnd(config, closing, turn.reason)
      : await publishedEnd(config, closing);
  return { ...end, turnCode };
}

/**
 * One attempt (SP-50): begin, the Storyteller's turn, then publication or a recorded end. A
 * failure, an unknown outcome included (SP-172), closes the operation as failed. The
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
      return publicationEnd(await publishStep(config, attemptId, executionRef));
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
