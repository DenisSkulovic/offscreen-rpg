import {
  composeAgent,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { runTurn, type TurnPorts } from '@offscreen/agents/turn';
import { stepToolBindings } from '../workspace/step-tools.js';
import { createToolRuntime } from '../workspace/tool-runtime.js';
import { cancelRequested } from './cancellation.js';
import type { AttemptContext } from './context.js';
import { reportActivity } from './reports.js';
import type { AttemptDeps } from './deps.js';
import { stepGenerator } from './model-step.js';
import { submitBinding } from './submit.js';
import { turnLimits } from './turn-limits.js';
import { resultOf, type TurnResult } from './turn-result.js';

const TOOL_VERSION = '1.0.0';

/** The attempt's own abort signal: it follows the caller's, and a cancellation request aborts it. */
function cancellation(
  deps: AttemptDeps,
  context: AttemptContext,
  outer: AbortSignal,
) {
  const abort = new AbortController();
  const stop = () => {
    abort.abort();
  };
  if (outer.aborted) {
    stop();
  }
  outer.addEventListener('abort', stop, { once: true });
  let cancelled = false;
  return {
    signal: abort.signal,
    isCancelled: () => cancelled || abort.signal.aborted,
    async refresh() {
      cancelled ||= await cancelRequested(deps.config.db, context);
      if (cancelled) {
        stop();
      }
    },
  };
}

/** The turn's tool port: a cancellation check, then the call, observed by the diagnostics sink. */
function toolPort(
  deps: AttemptDeps,
  context: AttemptContext,
  parts: {
    readonly cancel: ReturnType<typeof cancellation>;
    readonly runtime: ReturnType<typeof createToolRuntime>;
    readonly submission: { refused: boolean };
  },
): TurnPorts['invokeTool'] {
  const { cancel, runtime, submission } = parts;
  const event = {
    activity: 'tool_call',
    attemptId: context.attemptId,
  } as const;
  return async (call) => {
    await cancel.refresh();
    await reportActivity(deps, { ...event, phase: 'start' });
    try {
      const outcome = await runtime.invokeTool(call);
      // SP-46: only a refused submission that was the last work makes the run-out an invalid proposal.
      submission.refused =
        call.toolName === 'submit' && outcome.kind === 'recoverable';
      return outcome;
    } finally {
      await reportActivity(deps, { ...event, phase: 'end' });
    }
  };
}

async function cancelledAtStart(cancel: ReturnType<typeof cancellation>) {
  await cancel.refresh();
  return cancel.isCancelled();
}

/**
 * SP-46: the work ran out (a limit, or a final step that did not submit, AGT-9); that is an invalid
 * proposal only when the last submission was refused.
 */
function withRunOut(
  result: TurnResult,
  turnCode: string,
  submissionRefused: boolean,
): TurnResult {
  const ranOut =
    result.kind === 'failed' &&
    (result.reason === 'work_limit' || turnCode === 'invalid-proposal');
  if (!ranOut) {
    return result;
  }
  return {
    kind: 'failed',
    reason: submissionRefused ? 'invalid_proposal' : 'work_limit',
  };
}

/** The Storyteller's tools for this step, composed with the mode's work limits. */
async function composeStoryteller(deps: AttemptDeps, context: AttemptContext) {
  const { db } = deps.config;
  const bindings: LocalToolBinding[] = [
    ...(await stepToolBindings({
      db,
      storyId: context.storyId,
      stepId: context.stepId,
      attemptId: context.attemptId,
    })),
    submitBinding(db, context),
  ];
  const policy = deps.config.policy[context.kind][context.mode];
  const composed = composeAgent({
    tools: bindings.map((binding) => ({ binding, version: TOOL_VERSION })),
    terminal: { tool: 'submit' },
    limits: { maxSteps: policy.steps, maxToolCalls: policy.toolCalls },
  });
  if (!composed.ok) {
    throw new Error(`the Storyteller does not compose: ${composed.code}`);
  }
  return { bindings, composed, policy };
}

/**
 * The Storyteller's turn (SP-50, SP-60): Agents' turn over this attempt's tools and its guarded
 * model calls. A step's outcome is read from the database by `runModelCall`, never from memory,
 * so a rerun after a crash replays what was recorded. `signal` cancels the turn from outside.
 */
export async function runStoryteller(
  deps: AttemptDeps,
  context: AttemptContext,
  deadlineAt: number,
  signal: AbortSignal,
): Promise<TurnResult> {
  const { db } = deps.config;
  const { bindings, composed, policy } = await composeStoryteller(
    deps,
    context,
  );
  const cancel = cancellation(deps, context, signal);
  // SP-64, SP-131: a cancelled attempt reads nothing and sends nothing; erased content cannot be read.
  if (await cancelledAtStart(cancel)) {
    return { kind: 'failed', reason: 'cancelled' };
  }
  const { instructions, userInput } = await deps.orientation(context);
  const runtime = createToolRuntime({
    db,
    storyId: context.storyId,
    attemptId: context.attemptId,
    bindings,
    signal: cancel.signal,
  });
  const generator = stepGenerator(deps, context, {
    toolsFor: (exposure) => composed.bindings.toolsFor(exposure),
    signal: cancel.signal,
    refresh: () => cancel.refresh(),
  });
  const submission = { refused: false };
  const ports: TurnPorts = {
    generateStep: generator.generateStep,
    invokeTool: toolPort(deps, context, { cancel, runtime, submission }),
    now: () => deps.config.clock().getTime(),
    isCancelled: cancel.isCancelled,
  };
  const outcome = await runTurn(
    { ...composed.definition, instructions },
    {
      turnId: context.attemptId,
      mission: 'story step',
      userInput,
      limits: turnLimits(policy, deadlineAt),
    },
    ports,
  );
  generator.crash();
  return withRunOut(
    generator.stopped() ?? resultOf(outcome.code),
    outcome.code,
    submission.refused,
  );
}
