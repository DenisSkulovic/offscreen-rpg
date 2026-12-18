import { Context } from '@temporalio/activity';
import { publishStep } from '../publication/publish-step.js';
import type { PublishOutcome } from '../publication/publish-step.js';
import { readAttempt } from '../attempt/context.js';
import { runAttempt, type AttemptEnd } from '../attempt/run.js';
import type { AttemptDeps } from '../attempt/turn.js';
import type { Mode, StoryPlayConfig } from '../commands/shared.js';

const HEARTBEAT_MS = 5_000;

export interface AttemptActivityDeps {
  readonly config: StoryPlayConfig;
  /** What one mode runs with: its invoker, route and quote, and the Storyteller's words. */
  readonly depsFor: (mode: Mode) => AttemptDeps;
}

export interface AttemptActivities {
  /** One attempt, run once: begin, the turn, one publication try. */
  attemptRun(input: { attemptId: string }): Promise<AttemptEnd>;
  /** One publication try of a sealed attempt of this execution. */
  attemptPublish(input: { attemptId: string }): Promise<PublishOutcome>;
}

/** The execution an attempt is bound to: this Workflow run, the same on every retry of it. */
function executionRef(): string {
  const { workflowExecution } = Context.current().info;
  if (workflowExecution === undefined) {
    throw new Error('the activity has no workflow execution');
  }
  return `${workflowExecution.workflowId}/${workflowExecution.runId}`;
}

export function createAttemptActivities(
  deps: AttemptActivityDeps,
): AttemptActivities {
  return {
    async attemptRun({ attemptId }) {
      const context = Context.current();
      const ref = executionRef();
      const found = await readAttempt(deps.config.db, attemptId);
      if (found === undefined) {
        return { state: 'left', reason: 'no attempt' };
      }
      // Heartbeats carry the Workflow's cancellation to the signal below.
      const beat = setInterval(() => {
        context.heartbeat();
      }, HEARTBEAT_MS);
      try {
        // Publication is retried by the Workflow, so the run itself tries it once.
        return await runAttempt(
          deps.depsFor(found.mode),
          attemptId,
          ref,
          {
            wait: () => Promise.resolve(),
            firstDelayMs: 0,
            maxDelayMs: 0,
            runTimeoutMs: 0,
          },
          context.cancellationSignal,
        );
      } finally {
        clearInterval(beat);
      }
    },
    attemptPublish({ attemptId }) {
      return publishStep(deps.config, attemptId, executionRef());
    },
  };
}
