// Deterministic scripted TurnPorts for the host-neutral turn core (AGF-04). No timers, no I/O.
// Every generate/invoke call is recorded so tests assert exact port-call counts.
import { fixtureTurnLimits } from '../../dist/turn/limits.js';

export const DEADLINE = 100_000;
export const DIGEST = 'a'.repeat(64);
export const ATTACHMENT = { id: 'base', version: '1.0.0' };

const tool = (name, kind = 'read') => ({ name, version: '1.0.0', kind, attachment: 'base', digest: DIGEST, bytes: 100 });

export function createManifest({ tools = [], groups = [], terminal = 'text', limits = { maxSteps: 4, maxToolCalls: 4 } } = {}) {
  return {
    format: 'agent-manifest-v1',
    definition: { id: 'turn-fixture', version: '1.0.0' },
    attachments: [ATTACHMENT],
    tools: tools.map(([name, kind]) => tool(name, kind)),
    groups: groups.map(({ id, toolNames }) => ({ id, label: id, attachment: 'base', toolNames })),
    skills: [],
    selector: groups.length > 0 ? { name: 'select_tool_group_v1', bytes: 100 } : null,
    modelPolicy: { id: 'policy', version: '1.0.0' },
    limits,
    terminal,
  };
}

export const RESEARCH_TOOLS = [['read_doc_v1', 'read']];
export const EDIT_TOOLS = [['read_record_v1', 'read'], ['edit_record_v1', 'write']];

export function createDefinition(manifest = createManifest({ tools: RESEARCH_TOOLS })) {
  return { manifest, instructions: 'You are a bounded research agent.' };
}

export function createAdmitted(overrides = {}) {
  const { limits, ...rest } = overrides;
  return {
    taskId: 'task-1', runId: 'run-1', turnId: 'turn-1', mission: 'Answer the question.',
    userInput: 'What do A and B say?', scopeRef: 'scope-1',
    limits: { ...fixtureTurnLimits(DEADLINE), ...limits },
    ...rest,
  };
}

export const call = (toolCallId, toolName, input = { key: 'k' }) => ({ toolCallId, toolName, input });
export const proposals = (...calls) => ({
  kind: 'proposals',
  calls,
  responseMessages: [{
    role: 'assistant',
    content: calls.map((c) => ({ type: 'tool-call', toolCallId: c.toolCallId, toolName: c.toolName, input: c.input })),
  }],
});
export const answer = (text) => ({ kind: 'answer', text, responseMessages: [{ role: 'assistant', content: text }] });
export const objectAnswer = (object) => ({ kind: 'answer', object, responseMessages: [] });
export const ok = (output = { value: 1 }) => ({ kind: 'ok', output });

/**
 * `generate` and `invoke` are arrays consumed in order; an entry is an observation/outcome, or a
 * function `(request|call, control) => value`. A missing entry fails the test (unscripted call).
 * `control.setNow(t)`, `control.cancel()`; `isCancelled` may also be a predicate on calls so far.
 */
export function createScriptedPorts({ generate = [], invoke = [], now = 0, cancelWhen } = {}) {
  const state = { now, cancelled: false };
  const log = { generate: [], invoke: [], events: [] };
  const control = {
    setNow(t) { state.now = t; },
    cancel() { state.cancelled = true; },
    log,
  };
  const next = (script, index, label) => {
    if (index >= script.length) throw new Error(`unscripted ${label} call #${index + 1}`);
    return script[index];
  };
  const ports = {
    async generateStep(request) {
      log.generate.push(request);
      log.events.push('generate');
      const entry = next(generate, log.generate.length - 1, 'generateStep');
      return typeof entry === 'function' ? entry(request, control) : entry;
    },
    async invokeTool(invocation) {
      log.invoke.push(invocation);
      log.events.push('invoke');
      const entry = next(invoke, log.invoke.length - 1, 'invokeTool');
      return typeof entry === 'function' ? entry(invocation, control) : entry;
    },
    now: () => state.now,
    isCancelled: () => state.cancelled || (cancelWhen?.(log) ?? false),
  };
  return { ports, control, log };
}

/** The one recorded fixed research scenario reused by AGF-06 D2 (two serial reads, then an answer). */
export const RESEARCH_SCENARIO = Object.freeze({
  name: 'research-two-reads-then-answer',
  tools: RESEARCH_TOOLS,
  generate: [
    proposals(call('c1', 'read_doc_v1', { key: 'A' }), call('c2', 'read_doc_v1', { key: 'B' })),
    answer('A says alpha; B says beta.'),
  ],
  invoke: [ok({ doc: 'A', text: 'alpha' }), ok({ doc: 'B', text: 'beta' })],
  expectedOutcome: Object.freeze({
    taskId: 'task-1',
    runId: 'run-1',
    turnId: 'turn-1',
    status: 'completed',
    code: 'ok',
    answer: 'A says alpha; B says beta.',
    steps: 2,
    toolAttempts: 2,
    effects: { knownEffectIds: [], unresolvedEffectRefs: [] },
    cleanup: 'settled',
  }),
  expectedCalls: Object.freeze({ generate: 2, invoke: 2 }),
});
