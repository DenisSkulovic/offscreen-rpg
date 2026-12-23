// Deterministic scripted TurnPorts and turn inputs. No timers, no I/O.
// Every port call is logged so tests can assert exact port-call counts and order.

import { createTurnService } from '../../dist/turn/index.js';

export const takeTurn = (definition, admitted, ports) =>
  createTurnService(ports).takeTurn(definition, admitted);

export const DEADLINE = 100_000;
export const DIGEST = 'a'.repeat(64);

/** Test limits, not production policy. */
export const LIMITS = Object.freeze({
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

/** The usage a scripted step reports unless a test says otherwise. */
export const USAGE = Object.freeze({ inputTokens: 10, outputTokens: 5 });

const descriptor = (name, kind = 'read') => ({
  name,
  version: '1.0.0',
  kind,
  digest: DIGEST,
  bytes: 100,
});

export const READ_TOOLS = [['read_doc', 'read']];
export const EDIT_TOOLS = [
  ['read_record', 'read'],
  ['edit_record', 'write'],
];
export const SUBMIT_TOOLS = [
  ['read_doc', 'read'],
  ['submit', 'write'],
];

/** A TurnDefinition: the execution definition plus instructions and optional cap overrides. */
export function createDefinition({
  tools = READ_TOOLS,
  terminal = 'text',
  limits = { maxSteps: 4, maxToolCalls: 4 },
  caps,
} = {}) {
  return {
    tools: tools.map(([name, kind]) => descriptor(name, kind)),
    terminal,
    limits,
    instructions: 'You are a bounded research agent.',
    ...(caps === undefined ? {} : { caps }),
  };
}

export function createAdmitted({ limits, ...rest } = {}) {
  return {
    turnId: 'turn-1',
    userInput: 'What do A and B say?',
    limits: { ...LIMITS, ...limits },
    ...rest,
  };
}

export const call = (toolCallId, toolName, input = { key: 'k' }) => ({
  toolCallId,
  toolName,
  input,
});

const withUsage = (observation, usage) =>
  usage === null ? observation : { ...observation, usage: usage ?? USAGE };

/** A proposal step whose response message carries exactly the given calls. */
export const proposals = (calls, usage) =>
  withUsage(
    {
      kind: 'proposals',
      calls,
      responseMessages: [
        {
          role: 'assistant',
          content: calls.map((c) => ({
            type: 'tool-call',
            toolCallId: c.toolCallId,
            toolName: c.toolName,
            input: c.input,
          })),
        },
      ],
    },
    usage,
  );
export const answer = (text, usage) =>
  withUsage(
    {
      kind: 'answer',
      text,
      responseMessages: [{ role: 'assistant', content: text }],
    },
    usage,
  );
export const objectAnswer = (object, usage) =>
  withUsage(
    {
      kind: 'answer',
      object,
      responseMessages: [
        { role: 'assistant', content: JSON.stringify(object) },
      ],
    },
    usage,
  );
export const ok = (output = { value: 1 }) => ({ kind: 'ok', output });

/**
 * `generate` and `invoke` are arrays consumed in order; an entry is an observation/outcome, or a
 * function `(request|call, control) => value`. A missing entry fails the test (unscripted call).
 * `control.setNow(t)` and `control.cancel()` change the clock and cancellation state.
 */
export function createScriptedPorts({
  generate = [],
  invoke = [],
  now = 0,
} = {}) {
  const state = { now, cancelled: false };
  const log = { generate: [], invoke: [], events: [] };
  const control = {
    setNow(t) {
      state.now = t;
    },
    cancel() {
      state.cancelled = true;
    },
    log,
  };
  const next = (script, index, label) => {
    if (index >= script.length) {
      throw new Error(`unscripted ${label} call #${index + 1}`);
    }
    return script[index];
  };
  const ports = {
    async generateStep(request) {
      log.generate.push(structuredClone(request));
      log.events.push('generate');
      const entry = next(generate, log.generate.length - 1, 'generateStep');
      return typeof entry === 'function' ? entry(request, control) : entry;
    },
    async invokeTool(invocation) {
      log.invoke.push(structuredClone(invocation));
      log.events.push('invoke');
      const entry = next(invoke, log.invoke.length - 1, 'invokeTool');
      return typeof entry === 'function' ? entry(invocation, control) : entry;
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
