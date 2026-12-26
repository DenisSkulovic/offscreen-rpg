import { Context } from '@temporalio/activity';
import {
  createPlannedSpans,
  type PlannedSpan,
} from '@offscreen/observability/planned-span';
import type {
  ModelStepInput,
  ModelStepService,
} from '../writing/turn/model-step/model-step.service.js';
import type {
  ToolCallInput,
  ToolCallService,
} from '../writing/turn/tool-calls/tool-call.service.js';
import type {
  ModelStepAnswer,
  ToolStepAnswer,
} from '../writing/turn/turn.types.js';
import type {
  AttemptEnd,
  FinishInput,
  Preparation,
  WritePassageService,
} from '../writing/write-passage.service.js';
import { ActivityHeartbeat } from './activity-heartbeat.state.js';

/** A step's input as the Workflow gives it: the execution is read from the Activity itself. */
type StepInput<Input> = Omit<Input, 'executionRef'>;

/** A call also runs under the span planned for its turn (SP-253). */
type CallInput<Input> = StepInput<Input> & { readonly span: PlannedSpan };

export interface AttemptActivities {
  attemptPrepare(input: { attemptId: string }): Promise<Preparation>;
  attemptModelStep(input: CallInput<ModelStepInput>): Promise<ModelStepAnswer>;
  attemptToolCall(input: CallInput<ToolCallInput>): Promise<ToolStepAnswer>;
  attemptFinish(input: StepInput<FinishInput>): Promise<AttemptEnd>;
}

/** The services that do the steps of an attempt. */
export interface AttemptParts {
  readonly writePassage: Pick<WritePassageService, 'prepare' | 'finish'>;
  readonly modelStep: Pick<ModelStepService, 'generate'>;
  readonly toolCalls: Pick<ToolCallService, 'answerCall'>;
}

/** The execution an attempt is bound to: this Workflow run, the same on every retry of it. */
function executionRef(): string {
  const { workflowExecution } = Context.current().info;
  if (workflowExecution === undefined) {
    throw new Error('the activity has no workflow execution');
  }
  return `${workflowExecution.workflowId}/${workflowExecution.runId}`;
}

/**
 * Runs one step under its execution. Heartbeats carry the Workflow's cancellation to the signal. A step
 * that throws once it was stopped ends with the stop and keeps nothing of what it threw (SP-57, SP-64).
 */
async function runStep<T>(
  step: (executionRef: string, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const context = Context.current();
  const ref = executionRef();
  return new ActivityHeartbeat(context).keepDuring(async () => {
    try {
      return await step(ref, context.cancellationSignal);
    } catch (error) {
      context.cancellationSignal.throwIfAborted();
      throw error;
    }
  });
}

export function createAttemptActivities({
  writePassage,
  modelStep,
  toolCalls,
}: AttemptParts): AttemptActivities {
  const spans = createPlannedSpans();
  return {
    attemptPrepare: ({ attemptId }) =>
      runStep((ref, signal) =>
        writePassage.prepare({ attemptId, executionRef: ref }, signal),
      ),
    attemptModelStep: ({ span, ...input }) =>
      runStep((ref, signal) =>
        spans.under(span, () =>
          modelStep.generate({ ...input, executionRef: ref }, signal),
        ),
      ),
    attemptToolCall: ({ span, ...input }) =>
      runStep((ref, signal) =>
        spans.under(span, () =>
          toolCalls.answerCall({ ...input, executionRef: ref }, signal),
        ),
      ),
    attemptFinish: (input) =>
      runStep((ref) => writePassage.finish({ ...input, executionRef: ref })),
  };
}
