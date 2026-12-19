import type {
  StepObservation,
  StepRequest as TurnStepRequest,
} from '@offscreen/agents/turn';
import { runModelCall, type ModelCallInput } from '../model-call/call.js';
import type { AttemptContext } from './context.js';
import { reportActivity, reportPreview } from './reports.js';
import type { AttemptDeps } from './deps.js';
import { observationOf } from './step-result.js';
import type { TurnResult } from './turn-result.js';

/** A call proven unsent is sent again at most this often within one step. */
const MAX_UNSENT_RETRIES = 3;

type Tools = NonNullable<ModelCallInput['request']['tools']>;

function callInput(
  deps: AttemptDeps,
  context: AttemptContext,
  request: TurnStepRequest,
  call: { readonly tools: Tools; readonly signal: AbortSignal },
): ModelCallInput {
  const { stepId } = request;
  return {
    storyId: context.storyId,
    attemptId: context.attemptId,
    ordinal: Number(stepId.slice(stepId.lastIndexOf('s') + 1)),
    operationId: context.operationId,
    executorRef: context.executionRef,
    route: deps.route,
    inputText: JSON.stringify({
      instructions: request.instructions,
      messages: request.messages,
      exposure: request.exposure,
    }),
    deadline: new Date(request.remaining.deadlineAt),
    request: {
      maxOutputTokens: request.remaining.outputTokens,
      instructions: request.instructions,
      messages: [...request.messages],
      toolChoice: 'auto',
      tools: call.tools,
      abortSignal: call.signal,
    },
    quote: deps.quote,
  };
}

/** One guarded model call, bracketed by its start and end activity reports. */
async function reportedCall(
  deps: AttemptDeps,
  context: AttemptContext,
  input: ModelCallInput,
) {
  const event = {
    activity: 'model_call',
    attemptId: context.attemptId,
  } as const;
  await reportActivity(deps, { ...event, phase: 'start' });
  const { config } = deps;
  const result = await runModelCall(
    { db: config.db, invoker: deps.invoker, clock: config.clock },
    input,
  );
  await reportActivity(deps, { ...event, phase: 'end' });
  return result;
}

/**
 * The turn's model port (SP-59, SP-60): each step is a guarded call whose outcome is read from the
 * database. A failed or held call ends the turn; `stopped` says how.
 */
export function stepGenerator(
  deps: AttemptDeps,
  context: AttemptContext,
  options: {
    readonly toolsFor: (exposure: TurnStepRequest['exposure']) => Tools;
    readonly signal: AbortSignal;
    readonly refresh: () => Promise<void>;
  },
) {
  let stopped: TurnResult | undefined;
  let crashed: { readonly error: unknown } | undefined;

  async function generateStep(
    request: TurnStepRequest,
  ): Promise<StepObservation> {
    await options.refresh();
    const input = callInput(deps, context, request, {
      tools: options.toolsFor(request.exposure),
      signal: options.signal,
    });
    for (let sends = 0; sends <= MAX_UNSENT_RETRIES; sends += 1) {
      let result;
      try {
        result = await reportedCall(deps, context, input);
      } catch (error) {
        // Agents ends a turn whose port throws as a failed generation; an unexpected throw here
        // leaves the call's outcome unknown, so it is rethrown after the turn (`crash`).
        crashed = { error };
        throw error;
      }
      if (result.kind === 'accepted') {
        await reportPreview(deps, context.attemptId, result.resultText);
        return observationOf(result.resultText);
      }
      if (result.kind === 'failed') {
        stopped = { kind: 'failed', reason: result.reason };
        return { kind: 'failed', code: result.reason };
      }
      if (result.kind === 'held') {
        stopped = { kind: 'held' };
        return { kind: 'unknown', code: 'held' };
      }
    }
    stopped = { kind: 'failed', reason: 'model_failure' };
    return { kind: 'failed', code: 'unsent' };
  }

  return {
    generateStep,
    stopped: () => stopped,
    /** Throws what the model call threw, so the attempt's execution ends and recovery decides. */
    crash: () => {
      if (crashed !== undefined) {
        throw crashed.error;
      }
    },
  };
}
