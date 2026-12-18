import {
  composeAgent,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import {
  runTurn,
  type StepObservation,
  type StepRequest as TurnStepRequest,
  type TurnCode,
  type TurnPorts,
} from '@offscreen/agents/turn';
import type { StepInvoker } from '@offscreen/models/execution';
import { runModelCall, type ModelCallInput } from '../model-call/call.js';
import type { StoryPlayConfig } from '../commands/shared.js';
import { stepToolBindings } from '../workspace/step-tools.js';
import { createToolRuntime } from '../workspace/tool-runtime.js';
import { cancelRequested } from './cancellation.js';
import type { AttemptContext, FailureReason } from './context.js';
import { submitBinding } from './submit.js';

const TOOL_VERSION = '1.0.0';
/** A call proven unsent is sent again at most this often within one step. */
const MAX_UNSENT_RETRIES = 3;

/** A stored `answer` or `proposals` step body, as the model call kept it. */
function observationOf(json: string): StepObservation {
  const stored: unknown = JSON.parse(json);
  const kind: unknown =
    typeof stored === 'object' && stored !== null
      ? Reflect.get(stored, 'kind')
      : undefined;
  if (!isObservation(stored, kind)) {
    throw new Error('a stored step result is not an observation');
  }
  return stored;
}

function isObservation(
  value: unknown,
  kind: unknown,
): value is StepObservation {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray(Reflect.get(value, 'responseMessages')) &&
    (kind === 'answer' ||
      (kind === 'proposals' && Array.isArray(Reflect.get(value, 'calls'))))
  );
}

/** What the composition root provides to run an attempt: money, route and the Storyteller's words. */
export interface AttemptDeps {
  readonly config: StoryPlayConfig;
  readonly invoker: Pick<StepInvoker, 'prepareWire' | 'invoke'>;
  readonly route: ModelCallInput['route'];
  readonly quote: ModelCallInput['quote'];
  /** The Storyteller's instructions and the first message, from the step's captured configuration. */
  readonly orientation: (
    context: AttemptContext,
  ) => Promise<{ readonly instructions: string; readonly userInput: string }>;
}

export type TurnResult =
  | { readonly kind: 'sealed' }
  | { readonly kind: 'failed'; readonly reason: FailureReason }
  | { readonly kind: 'held' };

/** Turn codes that are known limits, known failures or unknown outcomes (SP-46, SP-172). */
function resultOf(code: TurnCode): TurnResult {
  switch (code) {
    case 'ok':
      return { kind: 'sealed' };
    case 'deadline':
      return { kind: 'failed', reason: 'deadline' };
    case 'cancelled':
      return { kind: 'failed', reason: 'cancelled' };
    case 'step-limit':
    case 'tool-limit':
    case 'context-limit':
    case 'generation-limit':
    case 'capacity-limit':
      return { kind: 'failed', reason: 'work_limit' };
    case 'invalid-proposal':
    case 'invalid-answer':
      return { kind: 'failed', reason: 'invalid_proposal' };
    case 'unknown-effect':
    case 'generation-unresolved':
      return { kind: 'held' };
    case 'context-incompatible':
    case 'duplicate-conflict':
    case 'effect-denied':
    case 'effect-failed':
    case 'generation-failed':
    case 'invalid-admission':
      return { kind: 'failed', reason: 'model_failure' };
  }
}

/**
 * The Storyteller's turn (SP-50, SP-60): Agents' turn over this attempt's tools and its guarded
 * model calls. A step's outcome is read from the database by `runModelCall`, never from memory,
 * so a rerun after a crash replays what was recorded.
 */
export async function runStoryteller(
  deps: AttemptDeps,
  context: AttemptContext,
  deadlineAt: number,
): Promise<TurnResult> {
  const { config } = deps;
  const { db } = config;
  const bindings: LocalToolBinding[] = [
    ...(await stepToolBindings({
      db,
      storyId: context.storyId,
      stepId: context.stepId,
      attemptId: context.attemptId,
    })),
    submitBinding(db, context),
  ];
  const policy = config.policy[context.kind][context.mode];
  const composed = composeAgent({
    tools: bindings.map((binding) => ({ binding, version: TOOL_VERSION })),
    terminal: { tool: 'submit' },
    limits: { maxSteps: policy.steps, maxToolCalls: policy.toolCalls },
  });
  if (!composed.ok) {
    throw new Error(`the Storyteller does not compose: ${composed.code}`);
  }
  const { instructions, userInput } = await deps.orientation(context);
  const abort = new AbortController();
  const runtime = createToolRuntime({
    db,
    storyId: context.storyId,
    attemptId: context.attemptId,
    bindings,
    signal: abort.signal,
  });
  let cancelled = false;
  let stopped: TurnResult | undefined;
  const refresh = async () => {
    cancelled ||= await cancelRequested(db, context);
    if (cancelled) {
      abort.abort();
    }
  };

  async function generateStep(
    request: TurnStepRequest,
  ): Promise<StepObservation> {
    await refresh();
    const ordinal = Number(
      request.stepId.slice(request.stepId.lastIndexOf('s') + 1),
    );
    const input: ModelCallInput = {
      storyId: context.storyId,
      attemptId: context.attemptId,
      ordinal,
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
        tools: composed.ok ? composed.bindings.toolsFor(request.exposure) : {},
        abortSignal: abort.signal,
      },
      quote: deps.quote,
    };
    const callDeps = { db, invoker: deps.invoker, clock: config.clock };
    for (let sends = 0; sends <= MAX_UNSENT_RETRIES; sends += 1) {
      const result = await runModelCall(callDeps, input);
      if (result.kind === 'accepted') {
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

  const ports: TurnPorts = {
    generateStep,
    invokeTool: async (call) => {
      await refresh();
      return runtime.invokeTool(call);
    },
    now: () => config.clock().getTime(),
    isCancelled: () => cancelled,
  };
  const outcome = await runTurn(
    {
      ...composed.definition,
      instructions,
    },
    {
      turnId: context.attemptId,
      mission: 'story step',
      userInput,
      limits: turnLimits(policy, deadlineAt),
    },
    ports,
  );
  return stopped ?? resultOf(outcome.code);
}

/** Admitted turn limits from the step policy; the rest are the Storyteller's fixed bounds. */
function turnLimits(
  policy: { steps: number; toolCalls: number; tokens: number },
  deadlineAt: number,
) {
  return {
    deadlineAt,
    maxSteps: policy.steps,
    maxToolAttempts: policy.toolCalls,
    maxCallsPerStep: 4,
    maxToolInputBytes: 256 * 1024,
    maxToolResultBytes: 64 * 1024,
    maxCumulativeToolResultBytes: 1536 * 1024,
    maxCumulativeInputTokens: policy.tokens * 16,
    maxCumulativeOutputTokens: policy.tokens,
    finalOutputTokens: Math.floor(policy.tokens / 4),
    finalTimeReserveMs: 30_000,
    submissionAttempts: 2,
  };
}
