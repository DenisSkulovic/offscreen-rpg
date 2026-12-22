import { generateStep as fundedStep } from '@offscreen/model-execution';
import type { StepRequest as ModelRequest } from '@offscreen/models/execution';
import type {
  StepObservation,
  StepRequest as TurnStepRequest,
} from '@offscreen/agents/turn';
import { lockStoryRoot } from '@offscreen/stories';
import { recordNotInvoked } from '../workspace/tool-calls.js';
import { digestOf } from '../workspace/tool-runtime.js';
import { attemptAdmitted } from './cancellation.js';
import type { AttemptContext } from './context.js';
import { reportPreview } from './reports.js';
import type { AttemptDeps } from './deps.js';
import type { TurnResult } from './turn-result.js';
import { attemptIdentity } from './telemetry.js';

type Tools = NonNullable<ModelRequest['tools']>;
type ModelCallResult = Parameters<
  NonNullable<Parameters<typeof fundedStep>[1]['onResult']>
>[0];
type UnusedCall = NonNullable<
  Extract<ModelCallResult, { kind: 'failed' }>['unusedCalls']
>[number];

/**
 * The end of the turn a call's result implies; an accepted or released call ends nothing. One left
 * open fails the attempt, which settles it (SP-45).
 */
function stopOf(result: ModelCallResult): TurnResult | undefined {
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: result.reason };
  }
  return result.kind === 'held'
    ? { kind: 'failed', reason: 'model_failure' }
    : undefined;
}

/** SP-69: the tool calls of an unused result are recorded as never invoked. */
function recordUnused(
  db: AttemptDeps['config']['db'],
  context: AttemptContext,
  calls: readonly UnusedCall[] = [],
  stepOrdinal: number,
) {
  return recordNotInvoked(
    db,
    { storyId: context.storyId, attemptId: context.attemptId },
    calls.map((call) => ({
      effectKey: `step-${String(stepOrdinal)}:${call.toolCallId}`,
      tool: call.toolName,
      inputDigest: digestOf(call.toolName, call.input),
    })),
  );
}

/** The call's 1-based position in its attempt, from the turn's step id (`…s<n>`). */
const ordinalOf = (stepId: string) =>
  Number(stepId.slice(stepId.lastIndexOf('s') + 1));

/** Agents' step port over funded calls: the story is the text scope, `lockStoryRoot` its lock, `admit` the SP-207 re-check. */
function fundedCalls(
  deps: AttemptDeps,
  context: AttemptContext,
  options: {
    toolsFor: (e: TurnStepRequest['exposure']) => Tools;
    signal: AbortSignal;
  },
  onResult: (result: ModelCallResult) => Promise<void>,
) {
  const { config } = deps;
  return fundedStep(
    {
      db: config.db,
      usage: config.usage,
      invoker: deps.invoker,
      clock: config.clock,
    },
    {
      operationId: context.operationId,
      execution: context.executionRef,
      scope: {
        id: context.storyId,
        lock: async (tx) => {
          await lockStoryRoot(tx, context.storyId);
        },
      },
      admit: (tx) => attemptAdmitted(tx, context),
      route: deps.route,
      traceAttributes: attemptIdentity(context),
      quote: deps.quote,
      prices: deps.prices,
      toolsFor: options.toolsFor,
      signal: options.signal,
      onResult,
    },
  );
}

/**
 * The turn's model port (SP-58, SP-60): each step is a funded call of `@offscreen/model-execution`
 * whose outcome is read from the database. A failed call, or one left open, ends the turn; `stopped` says how.
 * What stays here is Story Play's own: the story as text scope, its lock and `admit`, the preview
 * report, and SP-69's record of proposals a cancelled call never ran.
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
  const { attemptId } = context;
  let stopped: TurnResult | undefined;
  let crashed: { readonly error: unknown } | undefined;
  let ordinal = 0;

  const funded = fundedCalls(deps, context, options, async (result) => {
    if (result.kind === 'accepted') {
      await reportPreview(deps, attemptId, result.resultText);
    }
    stopped = stopOf(result) ?? stopped;
    if (result.kind === 'failed') {
      await recordUnused(deps.config.db, context, result.unusedCalls, ordinal);
    }
  });

  async function generateStep(
    request: TurnStepRequest,
  ): Promise<StepObservation> {
    await options.refresh();
    ordinal = ordinalOf(request.stepId);
    try {
      return await funded(request);
    } catch (error) {
      // Agents ends a turn whose port throws as a failed generation; an unexpected throw here
      // leaves the call's outcome unknown, so it is rethrown after the turn (`crash`).
      crashed = { error };
      throw error;
    }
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
