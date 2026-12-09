// Host-neutral turn core (AGT §6/§6a/§7 and amendment). Ordinary deterministic async TypeScript over
// injected ports; it makes no retry and holds no model-controlled limit. Workflow-safe: the only
// imports are `ai` types and Workflow-safe siblings (context, manifest, ports).
import type { JSONValue, ModelMessage } from 'ai';
import { validateManifest } from '../composition/manifest.js';
import type { AgentManifest } from '../composition/manifest.js';
import { assembleModelContext } from '../context/assemble-model-context.js';
import {
  buildToolResultMessage,
  CONTEXT_CAPS,
} from '../context/message-window.js';
import type {
  CompletedTurn,
  ContextCaps,
  ContextRefusalCode,
} from '../context/message-window.js';
import { resolveTurnLimits } from './limits.js';
import type { TurnLimits } from './limits.js';
import { createOutcomeRecorder } from './outcome.js';
import type { OutcomeRecorder, TurnCode, TurnOutcome } from './outcome.js';
import type {
  StepObservation,
  StepRequest,
  ToolOutcome,
  TurnPorts,
} from './ports.js';

/** Trusted, versioned definition (never model-controlled). `manifest` is revalidated on entry. */
export type TurnDefinition = Readonly<{
  manifest: AgentManifest;
  instructions: string;
  hostProcedures?: readonly string[];
  caps?: Partial<ContextCaps>;
}>;

/** One admitted task/run/turn. `limits` is validated by `resolveTurnLimits` before any port call. */
export type AdmittedTurn = Readonly<{
  taskId: string;
  runId: string;
  turnId: string;
  mission: string;
  userInput: string;
  overview?: readonly string[];
  scopeRef: string;
  historyOmitted?: boolean;
  completedTurns?: readonly CompletedTurn[];
  limits: unknown;
}>;

export const WRAP_UP_INSTRUCTION =
  'Produce the final result now from the known work. Do not call tools. State plainly what is incomplete.';
const submitInstruction = (name: string): string =>
  `Submit the final result now from the known work by calling ${name}. Call no other tool. State plainly what is incomplete.`;

const SIZE_REFUSALS: ReadonlySet<ContextRefusalCode> = new Set([
  'text-too-large',
  'history-too-large',
  'turn-too-large',
  'projection-too-large',
  'too-many-turns',
]);
const OBSERVATION_LIMIT_CODES: ReadonlySet<string> = new Set([
  'generation-limit',
  'capacity-limit',
  'context-limit',
]);
const encoder = new TextEncoder();

function jsonBytes(value: unknown): number | undefined {
  const text = JSON.stringify(value);
  return text === undefined ? undefined : encoder.encode(text).length;
}

type Call = Readonly<{
  toolCallId: string;
  toolName: string;
  input: JSONValue;
}>;

export async function runTurn(
  definition: TurnDefinition,
  admitted: AdmittedTurn,
  ports: TurnPorts,
): Promise<TurnOutcome> {
  const id = (value: unknown): string =>
    typeof value === 'string' ? value : '';
  const recorder = createOutcomeRecorder({
    taskId: id(admitted?.taskId),
    runId: id(admitted?.runId),
    turnId: id(admitted?.turnId),
  });

  // 1. Admission: nothing is sent, invoked or even clocked until this passes.
  const checked = admit(definition, admitted);
  if (!checked.ok) {
    recorder.stop('invalid-admission');
    return recorder.finish();
  }
  const { manifest, limits } = checked;
  const terminal = manifest.terminal;
  const submission = typeof terminal === 'object' ? terminal.tool : undefined;
  const reserve =
    submission === undefined ? 0 : (limits.submissionAttempts ?? 0);
  const caps = definition.caps;
  const kindOf = new Map(manifest.tools.map((tool) => [tool.name, tool.kind]));
  // Exposure is the definition's authorized tool set (already narrowed at assembly).
  const visible = manifest.tools.map((tool) => tool.name);

  let active: readonly ModelMessage[] = [];
  let attempts = 0;
  let resultBytes = 0;
  let forceFinal = false;
  let finalSteps = 0; // steps run in the final phase of a tool terminal; bounded by `reserve`
  const seenCallIds = new Set<string>();
  const operationRef = `${admitted.taskId}:${admitted.runId}:${admitted.turnId}`;

  const expired = (): boolean => ports.now() >= limits.deadlineAt;
  // Cancellation and deadline are checked before every new admission and before accepting an answer.
  const halted = (): boolean => {
    if (recorder.stopped) {
      return true;
    }
    if (ports.isCancelled()) {
      recorder.stop('cancelled');
    } else if (expired()) {
      recorder.stop('deadline');
    }
    return recorder.stopped;
  };

  const assemble = (): ReturnType<typeof assembleModelContext> =>
    assembleModelContext({
      instructions: definition.instructions,
      mission: admitted.mission,
      userInput: admitted.userInput,
      overview: admitted.overview ?? [],
      hostProcedures: definition.hostProcedures ?? [],
      historyOmitted: admitted.historyOmitted ?? false,
      scopeRef: admitted.scopeRef,
      completedTurns: admitted.completedTurns ?? [],
      activeMessages: active,
      ...(caps === undefined ? {} : { caps }),
    });
  let context = assemble();
  if (!context.ok) {
    recorder.stop(
      SIZE_REFUSALS.has(context.code) ? 'context-limit' : 'invalid-admission',
    );
    return recorder.finish();
  }

  while (true) {
    // 2. Boundary: cancellation/deadline, hard step bound, then soft/final phase.
    if (halted()) {
      return recorder.finish();
    }
    if (recorder.steps >= limits.maxSteps) {
      recorder.stop('step-limit');
      return recorder.finish();
    }
    const stepNumber = recorder.steps + 1;
    // A tool terminal reserves its submission attempts: the ordinary phase ends when the ordinary
    // attempts or steps are spent, and the final phase exposes only the submission tool.
    const finalOnly =
      submission === undefined
        ? forceFinal ||
          stepNumber >= limits.maxSteps ||
          attempts >= limits.maxToolAttempts ||
          limits.deadlineAt - ports.now() <= limits.finalTimeReserveMs
        : forceFinal ||
          stepNumber > limits.maxSteps - reserve ||
          attempts >= limits.maxToolAttempts - reserve ||
          limits.deadlineAt - ports.now() <= limits.finalTimeReserveMs;
    if (submission !== undefined && finalOnly) {
      if (finalSteps >= reserve) {
        recorder.stop('step-limit');
        return recorder.finish();
      }
      finalSteps += 1;
    }
    const finalExposure = submission === undefined ? [] : [submission];
    const exposure = finalOnly ? finalExposure : visible;

    recorder.reserveStep(); // reserved before the await, against the original limits
    const stepId = `${admitted.turnId}:s${stepNumber}`;
    const request: StepRequest = {
      operationRef,
      stepId,
      logicalAttemptId: `${stepId}:a1`,
      instructions: finalOnly
        ? `${context.value.instructions}\n\n${submission === undefined ? WRAP_UP_INSTRUCTION : submitInstruction(submission)}`
        : context.value.instructions,
      messages: context.value.messages,
      exposure,
      finalOnly,
      terminal,
      remaining: {
        deadlineAt: limits.deadlineAt,
        inputTokens: limits.maxCumulativeInputTokens,
        outputTokens: finalOnly
          ? limits.finalOutputTokens
          : limits.maxCumulativeOutputTokens - limits.finalOutputTokens,
      },
    };

    let observed: StepObservation;
    try {
      observed = await ports.generateStep(request);
    } catch {
      recorder.stop('generation-failed');
      return recorder.finish();
    }

    // A cancellation or deadline observed before the result is classified wins over late text.
    if (observed.kind === 'cancelled') {
      recorder.stop('cancelled');
      return recorder.finish();
    }

    if (observed.kind === 'failed') {
      return stopWith(recorder, 'generation-failed');
    }
    if (observed.kind === 'unknown') {
      return stopWith(recorder, 'generation-unresolved');
    }
    if (observed.kind === 'refused') {
      return stopWith(
        recorder,
        OBSERVATION_LIMIT_CODES.has(observed.code)
          ? (observed.code as TurnCode)
          : 'generation-failed',
      );
    }

    // The first sticky fault is kept; otherwise cancellation/deadline precedes any accepted result.
    if (halted()) {
      return recorder.finish();
    }

    if (observed.kind === 'answer') {
      const hasText =
        typeof observed.text === 'string' && observed.text.trim().length > 0;
      const hasObject = observed.object !== undefined;
      if (
        (terminal === 'object' || submission !== undefined) &&
        !finalOnly &&
        hasText &&
        !hasObject
      ) {
        // A text stop under an object or tool terminal consumes the step and enters the final phase.
        forceFinal = true;
        continue;
      }
      if (terminal === 'text' && hasText && !hasObject) {
        return recorder.finish({ answer: observed.text as string });
      }
      if (terminal === 'object' && finalOnly && hasObject && !hasText) {
        return recorder.finish({ object: observed.object as JSONValue });
      }
      return stopWith(recorder, 'invalid-answer');
    }

    // 3. Proposals: whole-batch structural preflight, then synchronous reservation.
    if (observed.kind !== 'proposals') {
      return stopWith(recorder, 'generation-failed');
    }
    if (finalOnly && submission === undefined) {
      return stopWith(recorder, 'invalid-proposal');
    }
    const calls = observed.calls;
    const refusal = preflight(calls);
    if (refusal !== undefined) {
      return stopWith(recorder, refusal);
    }
    const offered = new Set(exposure);
    if (calls.some((call) => !offered.has(call.toolName))) {
      return stopWith(recorder, 'invalid-proposal');
    }
    const ordinaryCeiling = finalOnly
      ? limits.maxToolAttempts
      : limits.maxToolAttempts - reserve;
    if (attempts + calls.length > ordinaryCeiling) {
      return stopWith(recorder, 'tool-limit');
    }
    const first = attempts;
    attempts += calls.length;
    recorder.reserveAttempts(calls.length);
    for (const call of calls) {
      seenCallIds.add(call.toolCallId);
    }

    // 4. Serial execution; stop at the first non-continuable outcome. A submission call mixed with
    // any other call is refused as a whole before any effect (every call gets its own result).
    const settled: ToolOutcome[] = [];
    const keyOf = (ordinal: number): string => `${admitted.turnId}:e${ordinal}`;
    const skipFrom = (index: number): void => {
      for (let k = index; k < calls.length; k++) {
        recorder.notInvoked(keyOf(first + k));
      }
    };
    const mixed =
      submission !== undefined &&
      calls.length > 1 &&
      calls.some((call) => call.toolName === submission);
    if (mixed) {
      skipFrom(0);
    }
    if (mixed) {
      settled.push(
        ...calls.map((): ToolOutcome => ({
          kind: 'recoverable',
          code: 'submission-not-alone',
        })),
      );
    }
    for (let i = 0; i < (mixed ? 0 : calls.length); i++) {
      if (halted()) {
        skipFrom(i);
        return recorder.finish();
      }
      const call = calls[i] as Call;
      const ordinal = first + i;
      const effectKey = keyOf(ordinal);
      let outcome: ToolOutcome;
      try {
        outcome = await ports.invokeTool({
          ordinal,
          effectKey,
          toolName: call.toolName,
          toolCallId: call.toolCallId,
          input: call.input,
        });
      } catch {
        outcome = { kind: 'unknown', recoveryRef: `recover:${effectKey}` };
      }
      const fault = classify(outcome, call, effectKey);
      if (fault !== undefined) {
        recorder.stop(fault);
        skipFrom(i + 1);
        return recorder.finish();
      }
      settled.push(outcome);
      if (outcome.kind === 'ok' && call.toolName === submission) {
        // Known-applied submission: the turn ends here, with no further generation or call.
        return recorder.finish({ submitted: outcome.output });
      }
    }

    // 5. Commit the complete group through CTX.
    const message = buildToolResultMessage(calls, settled, caps);
    if (!message.ok) {
      return stopWith(
        recorder,
        SIZE_REFUSALS.has(message.code) ? 'context-limit' : 'invalid-proposal',
      );
    }
    active = [...active, ...observed.responseMessages, message.value];
    context = assemble();
    if (!context.ok) {
      return stopWith(
        recorder,
        SIZE_REFUSALS.has(context.code) ? 'context-limit' : 'invalid-proposal',
      );
    }
  }

  /** Maps one settled tool outcome; returns the sticky code, or undefined to continue. */
  function classify(
    outcome: ToolOutcome,
    call: Call,
    effectKey: string,
  ): TurnCode | undefined {
    const applied = (): void => {
      recorder.knownEffect(effectKey);
    };
    switch (outcome.kind) {
      case 'ok': {
        const bytes = jsonBytes(outcome.output);
        resultBytes += bytes ?? 0;
        if (kindOf.get(call.toolName) === 'write') {
          applied();
        }
        if (
          bytes === undefined ||
          bytes > limits.maxToolResultBytes ||
          resultBytes > limits.maxCumulativeToolResultBytes
        ) {
          return 'effect-failed';
        }
        return undefined;
      }
      case 'recoverable':
        return undefined;
      case 'denied':
      case 'failed':
        if (outcome.effect === 'applied') {
          applied();
        }
        return outcome.kind === 'denied' ? 'effect-denied' : 'effect-failed';
      case 'cancelled':
        if (outcome.effect === 'applied') {
          applied();
        }
        return 'cancelled';
      case 'unknown':
        recorder.unresolvedEffect(outcome.recoveryRef);
        recorder.quarantine();
        return 'unknown-effect';
      default:
        recorder.unresolvedEffect(`recover:${effectKey}`);
        recorder.quarantine();
        return 'unknown-effect';
    }
  }

  /** Structural whole-batch checks: counts, IDs, bytes, visibility. */
  function preflight(calls: readonly Call[]): TurnCode | undefined {
    if (
      !Array.isArray(calls) ||
      calls.length === 0 ||
      calls.length > limits.maxCallsPerStep
    ) {
      return 'invalid-proposal';
    }
    const batchIds = new Set<string>();
    let duplicate = false;
    for (const call of calls) {
      if (
        call === null ||
        typeof call !== 'object' ||
        typeof call.toolCallId !== 'string' ||
        call.toolCallId.length === 0 ||
        call.toolCallId.length >
          (caps?.callIdBytes ?? CONTEXT_CAPS.callIdBytes) ||
        typeof call.toolName !== 'string'
      ) {
        return 'invalid-proposal';
      }
      if (seenCallIds.has(call.toolCallId) || batchIds.has(call.toolCallId)) {
        duplicate = true;
      }
      batchIds.add(call.toolCallId);
      const bytes = jsonBytes(call.input);
      if (bytes === undefined || bytes > limits.maxToolInputBytes) {
        return 'invalid-proposal';
      }
    }
    if (duplicate) {
      return 'duplicate-conflict';
    }
    return undefined;
  }
}

function stopWith(recorder: OutcomeRecorder, code: TurnCode): TurnOutcome {
  recorder.stop(code);
  return recorder.finish();
}

function admit(
  definition: TurnDefinition,
  admitted: AdmittedTurn,
): { ok: true; manifest: AgentManifest; limits: TurnLimits } | { ok: false } {
  if (
    definition === null ||
    typeof definition !== 'object' ||
    admitted === null ||
    typeof admitted !== 'object'
  ) {
    return { ok: false };
  }
  for (const key of [
    'taskId',
    'runId',
    'turnId',
    'scopeRef',
    'mission',
  ] as const) {
    if (typeof admitted[key] !== 'string' || admitted[key].length === 0) {
      return { ok: false };
    }
  }
  if (
    typeof admitted.userInput !== 'string' ||
    typeof definition.instructions !== 'string'
  ) {
    return { ok: false };
  }
  const manifest = validateManifest(definition.manifest);
  if (!manifest.ok) {
    return { ok: false };
  }
  const limits = resolveTurnLimits(
    admitted.limits,
    manifest.manifest.limits,
    manifest.manifest.terminal,
  );
  if (!limits.ok) {
    return { ok: false };
  }
  return { ok: true, manifest: manifest.manifest, limits: limits.limits };
}
