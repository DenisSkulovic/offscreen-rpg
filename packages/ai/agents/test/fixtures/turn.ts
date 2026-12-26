// Deterministic scripted TurnPorts and turn inputs. No timers, no I/O.
// Every port call is logged so specs can assert exact port-call counts and order.
import type { JSONValue } from 'ai';
import type {
  ProposedCall,
  StepObservation,
  StepRequest,
  StepUsage,
  ToolInvocation,
  ToolOutcome,
  TurnPorts,
} from '../../src/ports/ports.types.js';
import type {
  AdmittedTurn,
  TurnDefinition,
  TurnLimits,
} from '../../src/turn/admission.types.js';
import type { ContextCaps } from '../../src/context/context.types.js';
import type {
  AgentLimits,
  Terminal,
  ToolDescriptor,
} from '../../src/definition/definition.types.js';

export const DEADLINE = 100_000;
export const DIGEST = 'a'.repeat(64);

/** Test limits, not production policy. */
export const LIMITS: TurnLimits = Object.freeze({
  deadlineAt: DEADLINE,
  maxSteps: 4,
  maxToolAttempts: 4,
  maxCallsPerStep: 2,
  maxToolInputBytes: 1024,
  maxToolResultBytes: 4096,
  maxCumulativeToolResultBytes: 8192,
  maxCumulativeInputTokens: 32_768,
  maxCumulativeOutputTokens: 1024,
  finalOutputTokens: 128,
  finalTimeReserveMs: 1000,
});

/** The usage a scripted step reports unless a case says otherwise. */
const USAGE = Object.freeze({ inputTokens: 10, outputTokens: 5 });

type Tools = readonly (readonly [string, 'read' | 'write'])[];
export const READ_TOOLS: Tools = [['read_doc', 'read']];
export const EDIT_TOOLS: Tools = [
  ['read_record', 'read'],
  ['edit_record', 'write'],
];
export const SUBMIT_TOOLS: Tools = [
  ['read_doc', 'read'],
  ['submit', 'write'],
];

export const descriptor = (
  name: string,
  kind: 'read' | 'write' = 'read',
): ToolDescriptor => ({
  name,
  version: '1.0.0',
  kind,
  digest: DIGEST,
  bytes: 100,
});

export type DefinitionOptions = Readonly<{
  tools?: Tools | undefined;
  terminal?: Terminal | undefined;
  limits?: AgentLimits | undefined;
  caps?: Partial<ContextCaps> | undefined;
}>;

/** A TurnDefinition: the execution definition plus instructions and optional cap overrides. */
export function createDefinition({
  tools = READ_TOOLS,
  terminal = 'text',
  limits = { maxSteps: 4, maxToolCalls: 4 },
  caps,
}: DefinitionOptions = {}): TurnDefinition {
  return {
    tools: tools.map(([name, kind]) => descriptor(name, kind)),
    terminal,
    limits,
    instructions: 'You are a bounded research agent.',
    ...(caps === undefined ? {} : { caps }),
  };
}

export function createAdmitted(
  limits: Readonly<Record<string, unknown>> = {},
): AdmittedTurn {
  return {
    turnId: 'turn-1',
    userInput: 'What do A and B say?',
    limits: { ...LIMITS, ...limits },
  };
}

export const call = (
  toolCallId: string,
  toolName: string,
  input: JSONValue = { key: 'k' },
): ProposedCall => ({ toolCallId, toolName, input });

export const read = (id: string, key = 'k'): ProposedCall =>
  call(id, 'read_doc', { key });

const withUsage = <T extends object>(
  observation: T,
  usage: StepUsage | null | undefined,
): T & { usage?: StepUsage } =>
  Object.assign<T, { usage?: StepUsage }>(
    observation,
    usage === null ? {} : { usage: usage ?? { ...USAGE } },
  );

/** A proposal step whose response message carries exactly the given calls. */
export const proposals = (
  calls: readonly ProposedCall[],
  usage?: StepUsage | null,
) =>
  withUsage(
    {
      kind: 'proposals' as const,
      calls,
      responseMessages: [
        {
          role: 'assistant' as const,
          content: calls.map((c) => ({
            type: 'tool-call' as const,
            toolCallId: c.toolCallId,
            toolName: c.toolName,
            input: c.input,
          })),
        },
      ],
    },
    usage,
  );
export const answer = (text: string, usage?: StepUsage | null) =>
  withUsage(
    {
      kind: 'answer' as const,
      text,
      responseMessages: [{ role: 'assistant' as const, content: text }],
    },
    usage,
  );
export const objectAnswer = (object: JSONValue, usage?: StepUsage) =>
  withUsage(
    {
      kind: 'answer' as const,
      object,
      responseMessages: [
        { role: 'assistant' as const, content: JSON.stringify(object) },
      ],
    },
    usage,
  );
export const ok = (output: JSONValue = { value: 1 }): ToolOutcome => ({
  kind: 'ok',
  output,
});

export type Control = Readonly<{
  setNow(t: number): void;
  cancel(): void;
}>;

export type GenerateEntry =
  | StepObservation
  | ((request: StepRequest, control: Control) => StepObservation);
export type InvokeEntry =
  ToolOutcome | ((invocation: ToolInvocation, control: Control) => ToolOutcome);

export type Script = Readonly<{
  generate?: readonly GenerateEntry[] | undefined;
  invoke?: readonly InvokeEntry[] | undefined;
  now?: number | undefined;
}>;

/**
 * `generate` and `invoke` are consumed in order. A missing entry fails the case (unscripted call).
 * `control.setNow(t)` and `control.cancel()` change the clock and cancellation state.
 */
export function createScriptedPorts({
  generate = [],
  invoke = [],
  now = 0,
}: Script = {}) {
  const state = { now, cancelled: false };
  const log: {
    generate: StepRequest[];
    invoke: ToolInvocation[];
    events: string[];
  } = { generate: [], invoke: [], events: [] };
  const control: Control = {
    setNow(t) {
      state.now = t;
    },
    cancel() {
      state.cancelled = true;
    },
  };
  const next = <T>(script: readonly T[], index: number, label: string): T => {
    const entry = script[index];
    if (entry === undefined) {
      throw new Error(`unscripted ${label} call #${String(index + 1)}`);
    }
    return entry;
  };
  const ports: TurnPorts = {
    generateStep(request) {
      log.generate.push(structuredClone(request));
      log.events.push('generate');
      return new Promise((resolve) => {
        const entry = next(generate, log.generate.length - 1, 'generateStep');
        resolve(typeof entry === 'function' ? entry(request, control) : entry);
      });
    },
    invokeTool(invocation) {
      log.invoke.push(structuredClone(invocation));
      log.events.push('invoke');
      return new Promise((resolve) => {
        const entry = next(invoke, log.invoke.length - 1, 'invokeTool');
        resolve(
          typeof entry === 'function' ? entry(invocation, control) : entry,
        );
      });
    },
    now() {
      log.events.push('now');
      return state.now;
    },
    isCancelled() {
      log.events.push('isCancelled');
      return state.cancelled;
    },
  };
  return { ports, control, log };
}

/** Admissions AGT-2 refuses: a name for the message, and the definition and task as given. */
export function malformedAdmissions(): readonly Readonly<{
  label: string;
  definition: unknown;
  admitted: unknown;
}>[] {
  const limited = (limits: Readonly<Record<string, unknown>>) => ({
    label: `limits ${Object.entries(limits)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join()}`,
    definition: createDefinition(),
    admitted: createAdmitted(limits),
  });
  const task = (patch: Readonly<Record<string, unknown>>) => ({
    label: `task ${JSON.stringify(patch)} ${Object.keys(patch).join()}`,
    definition: createDefinition(),
    admitted: { ...createAdmitted(), ...patch },
  });
  const missing: Record<string, unknown> = { ...LIMITS };
  delete missing.maxSteps;
  return [
    limited({ maxSteps: Number.NaN }),
    limited({ maxSteps: Number.POSITIVE_INFINITY }),
    limited({ maxToolAttempts: -1 }),
    limited({ maxCallsPerStep: 1.5 }),
    limited({ maxCallsPerStep: 0 }),
    limited({ deadlineAt: '100' }),
    limited({ surprise: 1 }),
    limited({ submissionAttempts: 1 }), // only for a tool terminal
    task({ turnId: '' }),
    task({ turnId: 7 }),
    task({ userInput: '' }),
    task({ userInput: undefined }),
    task({ limits: null }),
    task({ limits: missing }),
    {
      label: 'definition with a bad tool',
      definition: { ...createDefinition(), tools: [{ name: 'BAD' }] },
      admitted: createAdmitted(),
    },
    {
      label: 'instructions not text',
      definition: { ...createDefinition(), instructions: 3 },
      admitted: createAdmitted(),
    },
    {
      label: 'null definition',
      definition: null,
      admitted: createAdmitted(),
    },
  ];
}

/** Lowered limits that leave no usable turn (AGT-85). */
export function unusableAdmissions(): readonly Readonly<{
  label: string;
  definition: TurnDefinition;
  admitted: AdmittedTurn;
}>[] {
  const scenario = (
    options: DefinitionOptions,
    limits: Readonly<Record<string, unknown>> = {},
  ) => ({
    label: JSON.stringify({ options, limits }),
    definition: createDefinition(options),
    admitted: createAdmitted(limits),
  });
  const submit: DefinitionOptions = {
    tools: SUBMIT_TOOLS,
    terminal: { tool: 'submit' },
  };
  return [
    scenario({ limits: { maxSteps: 0, maxToolCalls: 4 } }),
    scenario({}, { finalOutputTokens: 1024 }), // no ordinary output allowance
    scenario({}, { finalOutputTokens: 2000 }),
    scenario(submit, { submissionAttempts: 3, maxSteps: 3 }),
    scenario(submit, { submissionAttempts: 2, maxToolAttempts: 2 }),
    scenario(submit, { submissionAttempts: 4 }),
    scenario(submit, { submissionAttempts: 0 }),
    scenario(submit), // submissionAttempts missing
  ];
}
