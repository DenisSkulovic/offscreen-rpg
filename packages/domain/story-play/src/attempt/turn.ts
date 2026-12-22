import {
  composeAgent,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { runTurn, type TurnCode, type TurnPorts } from '@offscreen/agents/turn';
import { stepToolBindings } from '../workspace/step-tools.js';
import { createToolRuntime } from '../workspace/tool-runtime.js';
import { cancelRequested } from './cancellation.js';
import type { AttemptContext } from './context.js';
import { traceRefused, traceTool } from './telemetry.js';
import type { CallTally } from '../commands/shared.js';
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

/** The turn's tool port: a cancellation check, then the call inside its span (SP-223). */
function toolPort(parts: {
  readonly context: AttemptContext;
  readonly cancel: ReturnType<typeof cancellation>;
  readonly runtime: ReturnType<typeof createToolRuntime>;
  readonly bound: ReadonlySet<string>;
  readonly submission: { refused: boolean };
  readonly tally: CallTally;
}): TurnPorts['invokeTool'] {
  const { context, cancel, runtime, bound, submission, tally } = parts;
  return async (call) => {
    await cancel.refresh();
    const outcome = await traceTool(
      context,
      call,
      bound.has(call.toolName),
      () => runtime.invokeTool(call),
    );
    // SP-46: only a refused submission that was the last work makes the run-out an invalid proposal.
    submission.refused =
      call.toolName === 'submit' && outcome.kind === 'recoverable';
    tally.toolCalls += 1;
    if (outcome.kind === 'recoverable' || outcome.kind === 'denied') {
      tally.refusedCalls += 1;
    }
    return outcome;
  };
}

/** What the attempt's calls have come to so far. */
interface Outcomes {
  readonly submission: { refused: boolean };
  readonly tally: CallTally;
}

/** The port for calls Agents refuses without invoking (SP-226). */
function refusalPort(
  context: AttemptContext,
  bound: ReadonlySet<string>,
  { submission, tally }: Outcomes,
): NonNullable<TurnPorts['callRefused']> {
  return (refused) => {
    tally.toolCalls += 1;
    tally.refusedCalls += 1;
    // SP-46: a submission that did not run was not refused on its content.
    if (refused.toolName === 'submit') {
      submission.refused = false;
    }
    const name = bound.has(refused.toolName) ? refused.toolName : 'unknown';
    traceRefused(context, refused, name);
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
    submitBinding(db, context, deps.config.policy.continuation[context.mode]),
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

/** The turn's ports over this attempt, with what its tool calls tell the attempt's end. */
function turnPorts(
  deps: AttemptDeps,
  context: AttemptContext,
  parts: {
    readonly bindings: readonly LocalToolBinding[];
    readonly cancel: ReturnType<typeof cancellation>;
    readonly runtime: ReturnType<typeof createToolRuntime>;
    readonly generateStep: TurnPorts['generateStep'];
  },
) {
  const { cancel, runtime, generateStep } = parts;
  const submission = { refused: false };
  const tally = { toolCalls: 0, refusedCalls: 0 };
  const bound = new Set(parts.bindings.map((binding) => binding.name));
  const ports: TurnPorts = {
    generateStep,
    invokeTool: toolPort({
      context,
      cancel,
      runtime,
      bound,
      submission,
      tally,
    }),
    callRefused: refusalPort(context, bound, { submission, tally }),
    now: () => deps.config.clock().getTime(),
    isCancelled: cancel.isCancelled,
  };
  return { ports, submission, tally };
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
): Promise<
  TurnResult & {
    readonly turnCode?: TurnCode;
    readonly tally?: Readonly<CallTally>;
  }
> {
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
  const { ports, submission, tally } = turnPorts(deps, context, {
    bindings,
    cancel,
    runtime,
    generateStep: generator.generateStep,
  });
  const outcome = await runTurn(
    { ...composed.definition, instructions },
    {
      turnId: context.attemptId,
      userInput,
      limits: turnLimits(policy, deadlineAt),
    },
    ports,
  );
  generator.crash();
  const result = withRunOut(
    generator.stopped() ?? resultOf(outcome.code),
    outcome.code,
    submission.refused,
  );
  return { ...result, turnCode: outcome.code, tally };
}
