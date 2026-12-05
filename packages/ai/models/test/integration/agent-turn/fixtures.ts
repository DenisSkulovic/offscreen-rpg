// AGF-05 T01: the single joint composition root's fixtures (E1-A). Builds, from public Agents subpaths only
// (`@offscreen/agents/turn`, `@offscreen/agents/composition`) and the private Models proposal lane (`dist`), the
// two synthetic agents, a contract-faithful modeled port record, scripted native model frames through the real
// OpenRouter adapter over a fixture fetch, an independent typed LanguageModelV4, the TurnPorts adapter and a
// one-turn runner. No credential, provider call or non-loopback network. Erasable TypeScript only. The modeled
// port is NOT money evidence; charge custody is C01 and is not proven here.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import type { JSONValue, ModelMessage, OutputInterface, ToolSet } from 'ai';
import type {
  AgentBindings,
  AssembleInput,
  Contribution,
  InvocationResult,
  LocalToolBinding,
  SkillArtifactSource,
  SkillRef,
  SkillTools,
} from '@offscreen/agents/composition';
import type {
  AgentManifest,
  StepObservation,
  StepRequest,
  ToolOutcome,
  TurnOutcome,
  TurnPorts,
} from '@offscreen/agents/turn';
import type {
  AttemptRef,
  FinancialDisposition,
  GenerationClock,
  GenerationPolicy,
  LaneAttempt,
  LaneBinding,
  LaneExecutor,
  LaneNativeRequest,
  LaneNativeResult,
  LaneObservation,
  LaneStepObservation,
  ProposalLaneOpen,
  ProposalLanePorts,
  SettlementResult,
} from '../../../dist/execution/execute-generation.js';
import {
  costFromMetadata,
  laneContent,
  laneToolCalls,
  quantityFromUsage,
} from '../proposal-lane/native.ts';

// ---- isolation guard: built-ins only, before any SDK import (copied from proposal-lane.test.ts) -------------
export function requireOffline(): void {
  const interfaces =
    process.platform === 'linux'
      ? readFileSync('/proc/net/dev', 'utf8')
          .trimEnd()
          .split('\n')
          .slice(2)
          .map((line) => line.split(':')[0]?.trim())
      : [];
  const environmentIsEmpty = Object.keys(process.env).every(
    (key) => key === 'NODE_TEST_CONTEXT' || key === 'NODE_TEST_WORKER_ID',
  );
  if (
    process.platform !== 'linux' ||
    interfaces.length !== 1 ||
    interfaces[0] !== 'lo' ||
    !environmentIsEmpty
  ) {
    throw new Error('AGENT_TURN_OFFLINE_REQUIRED');
  }
}
requireOffline();

let unexpectedNetworkAttempts = 0;
globalThis.fetch = ((): never => {
  unexpectedNetworkAttempts += 1;
  throw new Error('UNEXPECTED_NETWORK');
}) as unknown as typeof fetch;
/** Must be 0 after every case (the global fetch sentinel was never touched). */
export const networkAttempts = (): number => unexpectedNetworkAttempts;

const { createOpenRouter } = await import('@openrouter/ai-sdk-provider');
const { generateText, Output, isStepCount, NoObjectGeneratedError, APICallError } =
  await import('ai');
const { z } = await import('zod');
const composition = await import('@offscreen/agents/composition');
const turn = await import('@offscreen/agents/turn');
const { openProposalLane } = await import('../../../dist/execution/execute-generation.js');
const { assembleAgent, resolveBindings, bindLocalTool, LocalToolRefusal, createDirectorySkillSource, prepareSkillBundle, skillTools } =
  composition;
const { runTurn, fixtureTurnLimits, SKILL_CONTROL_TOOLS } = turn;

export const MODEL = 'openai/gpt-4o-mini';
export const BASE = 'https://openrouter.ai/api/v1';
const ROUTING = {
  only: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny' as const,
  zdr: true,
};
export const USAGE = { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7, cost: 0.000123 };
export const EXECUTOR: LaneExecutor = { namespace: 'ns', workflowId: 'wf-1', runId: 'run-1' };
export const TASK_ID = 'task-1';

// ---- clock and policy -------------------------------------------------------------------------------------
export const clock: GenerationClock = {
  wallNow: () => Date.now(),
  monoNow: () => performance.now(),
  sleep: (ms, signal) =>
    new Promise<boolean>((resolve) => {
      if (signal.aborted) return resolve(false);
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve(true);
      }, ms);
      const onAbort = (): void => {
        clearTimeout(timer);
        resolve(false);
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }),
};
export function policy(over: Partial<GenerationPolicy> = {}): GenerationPolicy {
  return {
    deadlineAt: Date.now() + 20_000,
    marginMs: 50,
    attemptCapMs: 5000,
    maxLogicalAttempts: 8,
    maxPhysicalOrdinals: 8,
    quantityCeiling: 1_000_000,
    quantityPerAttempt: 1000,
    backoffBaseMs: 5,
    backoffMaxMs: 20,
    maxRetryAfterMs: 50,
    sinkStallMs: 1000,
    cleanupMs: 1000,
    maxPreviewCount: 1,
    maxPreviewBytes: 1,
    ...over,
  };
}

// ---- (2) scripted OpenRouter transport (local, no network) -------------------------------------------------
// Untyped wire JSON from the synthetic fixture.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = Record<string, any>;
export type FixtureStep = (request: Request, body: Json) => Response | Promise<Response>;
export interface Wire {
  readonly model: LanguageModelV4;
  /** The exact parsed POST bodies, in order. */
  readonly bodies: Json[];
  readonly urls: string[];
  readonly posts: () => number;
  readonly remaining: () => number;
}
export function openRouter(steps: readonly FixtureStep[]): Wire {
  const queue = [...steps];
  const bodies: Json[] = [];
  const urls: string[] = [];
  const transport: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const text = await request.text();
    assert.ok(text.length <= 32 * 1024, 'fixture request body bound');
    assert.equal(request.method, 'POST');
    const body = text ? (JSON.parse(text) as Json) : {};
    bodies.push(body);
    urls.push(request.url);
    const next = queue.shift();
    if (!next) throw new Error('UNEXPECTED_FIXTURE_CALL');
    return next(request, body);
  };
  const provider = createOpenRouter({
    apiKey: 'fixture-only-not-a-real-key',
    baseURL: BASE,
    compatibility: 'strict',
    fetch: transport,
  });
  return {
    model: provider.chat(MODEL, { provider: ROUTING, usage: { include: true } }),
    bodies,
    urls,
    posts: () => bodies.length,
    remaining: () => queue.length,
  };
}
export const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const completion = (
  content: string | null,
  finish = 'stop',
  extra: Json = {},
  usage: Json | null = USAGE,
): Response =>
  jsonResponse({
    id: 'fixture-gen-1',
    object: 'chat.completion',
    created: 1711115037,
    model: MODEL,
    provider: 'OpenAI',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content, ...extra },
        finish_reason: finish,
        logprobs: null,
      },
    ],
    ...(usage === null ? {} : { usage }),
  });
/** Frame: a final text answer. */
export const text = (answer: string, usage: Json | null = USAGE): FixtureStep => () =>
  completion(answer, 'stop', {}, usage);
/** Frame: a structured-object answer (JSON text, as the SDK's object output reads it). */
export const object = (value: unknown): FixtureStep => () => completion(JSON.stringify(value));
/** Frame: one batch of native tool calls `[id, name, argumentsJson]`. */
export const calls = (...batch: [id: string, name: string, args: string][]): FixtureStep => () =>
  completion(null, 'tool_calls', {
    tool_calls: batch.map(([id, name, args]) => ({
      id,
      type: 'function',
      function: { name, arguments: args },
    })),
  });
/** Frame: an HTTP error body (error-json from the supplier, not a tool result). */
export const httpError = (status: number, message = 'fixture error'): FixtureStep => () =>
  jsonResponse({ error: { message, code: status } }, status);
/** Frame wrapper: run assertions on the exact POST body (for example the replayed error-json tool result). */
export const inspect =
  (check: (body: Json, request: Request) => void, then: FixtureStep): FixtureStep =>
  (request, body) => {
    check(body, request);
    return then(request, body);
  };
/** Frame: a request that never answers; rejects when the SDK aborts it. */
export const hang: FixtureStep = (request) =>
  new Promise<Response>((_resolve, reject) => {
    request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), {
      once: true,
    });
  });
/** The `tool` role messages of a POST body, JSON-parsed (the replay of tool results on the wire). */
export const toolResults = (body: Json): Json[] =>
  (body['messages'] as Json[])
    .filter((m) => m['role'] === 'tool')
    .map((m) => ({ ...m, content: typeof m['content'] === 'string' ? JSON.parse(m['content']) : m['content'] }));

// ---- (2b) independent typed LanguageModelV4 (non-HTTP) -----------------------------------------------------
type V4Content = Awaited<ReturnType<LanguageModelV4['doGenerate']>>['content'];
type V4Usage = Awaited<ReturnType<LanguageModelV4['doGenerate']>>['usage'];
const v4Usage = (total: number): V4Usage => ({
  inputTokens: { total, noCache: total, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total, text: total, reasoning: 0 },
});
export interface V4Step {
  readonly content: V4Content;
  readonly finish?: 'stop' | 'tool-calls' | 'length' | 'error' | 'other';
}
export const v4Text = (answer: string): V4Step => ({ content: [{ type: 'text', text: answer }] });
export const v4Calls = (...batch: [id: string, name: string, args: unknown][]): V4Step => ({
  content: batch.map(([toolCallId, toolName, args]) => ({
    type: 'tool-call' as const,
    toolCallId,
    toolName,
    input: JSON.stringify(args),
  })),
  finish: 'tool-calls',
});
export function v4Model(steps: readonly V4Step[]) {
  const queue = [...steps];
  const seen: Parameters<LanguageModelV4['doGenerate']>[0][] = [];
  const counts = { doGenerate: 0, doStream: 0 };
  const model: LanguageModelV4 = {
    specificationVersion: 'v4',
    provider: 'fixture-native',
    modelId: 'fixture-v4',
    supportedUrls: {},
    async doGenerate(callOptions) {
      counts.doGenerate += 1;
      seen.push(callOptions);
      const next = queue.shift();
      if (!next) throw new Error('UNEXPECTED_V4_CALL');
      const finish = next.finish ?? 'stop';
      return {
        content: next.content,
        finishReason: { unified: finish, raw: finish },
        usage: v4Usage(7),
        warnings: [],
      };
    },
    async doStream() {
      counts.doStream += 1;
      throw new Error('STREAM_NOT_EXPECTED');
    },
  };
  return { model, counts, seen, remaining: () => queue.length };
}

// ---- the native composition (copied from proposal-lane.test.ts; the F01 injected port) ---------------------
type LaneNative = LaneNativeResult<ModelMessage, unknown>;
function nativeFailure(error: unknown): LaneNative {
  if (NoObjectGeneratedError.isInstance(error) && error.usage !== undefined)
    return {
      kind: 'error',
      transient: false,
      quantity: quantityFromUsage(error.usage),
      cost: { state: 'absent' },
      cleanup: 'confirmed',
    };
  return {
    kind: 'error',
    transient: APICallError.isInstance(error) && error.isRetryable,
    quantity: { state: 'absent' },
    cost: { state: 'absent' },
    cleanup: 'confirmed',
  };
}
/** One physical send per logical step: `isStepCount(1)`, `maxRetries: 0`, no executable tool. */
export async function invokeNative(
  model: LanguageModelV4,
  request: LaneNativeRequest<ModelMessage, ToolSet, OutputInterface>,
): Promise<LaneNative> {
  try {
    const result = await generateText({
      model,
      instructions: request.instructions,
      messages: [...request.messages],
      ...(request.tools === undefined ? {} : { tools: request.tools }),
      toolChoice: request.toolChoice,
      ...(request.output === undefined ? {} : { output: request.output }),
      stopWhen: isStepCount(1),
      maxRetries: 0,
      abortSignal: request.abortSignal,
    });
    return {
      kind: 'ok',
      finishReason: result.finishReason,
      toolCalls: laneToolCalls(result.toolCalls),
      content: laneContent(result.content),
      responseMessages: result.responseMessages,
      ...(request.output !== undefined && result.finishReason === 'stop' ? { object: result.output } : {}),
      quantity: quantityFromUsage(result.usage),
      cost: costFromMetadata(result.providerMetadata),
      cleanup: 'confirmed',
    };
  } catch (error) {
    return nativeFailure(error);
  }
}

// ---- (1) contract-faithful modeled port record (port contract items 1-11; no custody claim) ----------------
export const COMPATIBLE: FinancialDisposition = { kind: 'settled-compatible', acknowledged: true };
export const NOT_SENT: FinancialDisposition = { kind: 'not-sent', acknowledged: true };
export type Settle = (attempt: LaneAttempt, observation: LaneObservation) => SettlementResult | undefined;
export const LabelSchema = z.strictObject({ label: z.string().min(1).max(120) });
export const labelOutput: OutputInterface = Output.object({ schema: LabelSchema });
type NativeRequest = LaneNativeRequest<ModelMessage, ToolSet, OutputInterface>;

export interface PortRecordOptions {
  readonly policy?: Partial<GenerationPolicy>;
  readonly settle?: Settle;
  /** Resolves the schema-only tool subset; undefined when a name is unknown (the lane refuses). */
  readonly selectTools: (exposure: readonly string[]) => ToolSet | undefined;
  /** When true the first openTask reports an existing owner (a duplicate owner). */
  readonly existingOwner?: boolean;
}
export function createPortRecord(model: LanguageModelV4, options: PortRecordOptions) {
  const recorded = policy(options.policy);
  const state = {
    opened: options.existingOwner === true,
    closed: false,
    logical: 0,
    physical: 0,
    quantity: 0,
    inFlight: false,
    sticky: undefined as string | undefined,
    ids: new Set<string>(),
    reserved: new Set<string>(),
    authorized: new Set<string>(),
    leases: new Map<string, string>(),
    settled: new Set<string>(),
  };
  const log = {
    binds: 0,
    reserves: [] as AttemptRef[],
    authorizes: 0,
    settles: [] as { attempt: LaneAttempt; observation: LaneObservation }[],
    closes: [] as string[],
    requests: [] as NativeRequest[],
    invokes: 0,
  };
  const ports: ProposalLanePorts<ModelMessage, ToolSet, OutputInterface, unknown> & {
    random?: never;
  } = {
    clock,
    openTask: async () => {
      if (state.opened) return { kind: 'existing', operationId: 'op-1' };
      state.opened = true;
      return { kind: 'opened', operationId: 'op-1' };
    },
    reserveAttempt: async (attempt) => {
      log.reserves.push(attempt);
      if (!state.leases.has(attempt.logicalAttemptId)) return 'denied';
      state.reserved.add(attempt.logicalAttemptId);
      return 'reserved';
    },
    authorizeDispatch: async (attempt) => {
      log.authorizes += 1;
      const id = attempt.logicalAttemptId;
      if (!state.reserved.has(id) || state.authorized.has(id)) return 'denied'; // one-use per AttemptRef
      state.authorized.add(id);
      return 'authorized';
    },
    closeTask: async (reason) => {
      log.closes.push(reason);
      state.closed = true;
      return 'closed';
    },
    selectTools: options.selectTools,
    outputSpec: labelOutput,
    bindStep: async (_operationId, executor, logicalAttemptId): Promise<LaneBinding> => {
      log.binds += 1;
      if (
        executor.namespace !== EXECUTOR.namespace ||
        executor.workflowId !== EXECUTOR.workflowId ||
        executor.runId !== EXECUTOR.runId
      )
        return { kind: 'denied', reason: 'executor' };
      if (state.closed) return { kind: 'denied', reason: 'closed' };
      if (state.sticky !== undefined) return { kind: 'denied', reason: 'sticky-stop' };
      if (state.inFlight) return { kind: 'denied', reason: 'in-flight' };
      if (state.ids.has(logicalAttemptId)) return { kind: 'denied', reason: 'duplicate' };
      if (state.logical >= recorded.maxLogicalAttempts || state.physical >= recorded.maxPhysicalOrdinals)
        return { kind: 'denied', reason: 'limit' };
      state.ids.add(logicalAttemptId);
      state.inFlight = true;
      state.logical += 1;
      state.physical += 1;
      const lease = `lease-${state.logical}`;
      state.leases.set(logicalAttemptId, lease);
      return {
        kind: 'bound',
        policy: recorded,
        logicalOrdinal: state.logical,
        physicalOrdinal: state.physical,
        quantity: state.quantity,
        lease,
      };
    },
    settleAttempt: async (attempt, observation) => {
      log.settles.push({ attempt, observation });
      // Lease fencing: a stale or foreign lease is refused and records nothing.
      if (state.leases.get(attempt.logicalAttemptId) !== attempt.lease) return { kind: 'ack-unknown' };
      state.inFlight = false;
      state.settled.add(attempt.logicalAttemptId);
      if (observation.quantity.state === 'known') state.quantity += observation.quantity.value;
      if (observation.stop !== undefined) state.sticky = observation.stop;
      const result = options.settle?.(attempt, observation) ?? (observation.sent ? COMPATIBLE : NOT_SENT);
      if (result.kind === 'ack-unknown') state.sticky = 'ack-unknown';
      return result;
    },
    invokeNative: async (request) => {
      log.invokes += 1;
      log.requests.push(request);
      return invokeNative(model, request);
    },
  };
  return { ports, log, state, recorded };
}
export type PortRecord = ReturnType<typeof createPortRecord>;

// ---- (3) the two synthetic agents, built only through composition ------------------------------------------
const SKILLS_ROOT = path.resolve(import.meta.dirname, '../../../../agents/test/fixtures/skills');
export const SKILL_NAMES = ['evidence-review', 'scoped-revision'] as const;

/** Reads the two skill specimens as bytes from the fixed repository-relative path (not an import). */
export async function loadSkillSource(): Promise<SkillArtifactSource> {
  const result = await createDirectorySkillSource(SKILL_NAMES.map((name) => path.join(SKILLS_ROOT, name)));
  if (!result.ok) throw new Error(`skill source: ${result.code}`);
  return result.source;
}
/** The same specimens prepared from in-memory byte sets; digests must equal the directory source's. */
export function inMemorySkillRefs(): SkillRef[] {
  return SKILL_NAMES.map((name) => {
    const dir = path.join(SKILLS_ROOT, name);
    const files = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const full = path.join(entry.parentPath, entry.name);
        return { path: path.relative(dir, full).split(path.sep).join('/'), bytes: new Uint8Array(readFileSync(full)) };
      });
    const prepared = prepareSkillBundle(name, files);
    if (!prepared.ok) throw new Error(`skill bundle: ${prepared.code}`);
    return prepared.bundle.ref;
  });
}

const idSchema = z.string().regex(/^[a-z0-9_-]{1,48}$/);
const projection = z.strictObject({
  recordId: idSchema,
  revision: z.number().int().min(0).max(1_000_001),
  label: z.string().max(120),
});

export interface ResearchWorld {
  readonly scope: { active: boolean; visibleIds: Set<string> };
  readonly records: Map<string, { title: string; excerpt: string }>;
  readonly counters: { reads: number; searches: number };
}
export const researchRecords = (): Map<string, { title: string; excerpt: string }> =>
  new Map([
    ['rec-a', { title: 'Alpha findings', excerpt: 'Observed: alpha holds.' }],
    ['rec-b', { title: 'Beta findings', excerpt: 'Observed: beta is inconclusive.' }],
  ]);
/** Re-declared from the TOOL specimen (agents test/fixtures/local-tools/research.mjs). */
function researchBindings(world: ResearchWorld): LocalToolBinding[] {
  const visible = (id: string): boolean => world.scope.active && world.scope.visibleIds.has(id) && world.records.has(id);
  const read = bindLocalTool(
    {
      name: 'read_record_v1',
      description: 'Read one record from the actor collection.',
      kind: 'read',
      inputSchema: z.strictObject({ id: idSchema }),
      outputSchema: z.strictObject({ id: idSchema, title: z.string().max(96), excerpt: z.string().max(512) }),
    },
    async ({ id }) => {
      world.counters.reads += 1;
      if (!world.scope.active) throw new LocalToolRefusal('denied', 'authorization-revoked');
      const record = world.records.get(id);
      if (!visible(id) || record === undefined) throw new LocalToolRefusal('recoverable', 'not-available');
      return { id, title: record.title, excerpt: record.excerpt };
    },
  );
  const search = bindLocalTool(
    {
      name: 'search_records_v1',
      description: 'Search visible record titles.',
      kind: 'read',
      inputSchema: z.strictObject({ query: z.string().min(1).max(128), limit: z.number().int().min(1).max(5) }),
      outputSchema: z.strictObject({
        hits: z.array(z.strictObject({ id: idSchema, title: z.string().max(96) })).max(5),
      }),
    },
    async ({ query, limit }) => {
      world.counters.searches += 1;
      if (!world.scope.active) throw new LocalToolRefusal('denied', 'authorization-revoked');
      const hits: { id: string; title: string }[] = [];
      for (const [id, record] of world.records) {
        if (hits.length >= limit) break;
        if (visible(id) && record.title.includes(query)) hits.push({ id, title: record.title });
      }
      return { hits };
    },
  );
  return [read, search];
}

export interface EditingOptions {
  /** The commit applies but the acknowledgement is lost. */
  readonly loseAck?: boolean;
  /** Called synchronously after the commit (for example to abort). */
  readonly afterCommit?: () => void;
  /** The committed result violates the output schema. */
  readonly corruptProjection?: boolean;
}
type Slot = {
  facts: { recordId: string; expectedRevision: number; label: string };
  state: 'applied' | 'unknown';
  receiptRef?: string;
  recoveryRef?: string;
  result?: { recordId: string; revision: number; label: string };
};
export interface EditingWorld {
  readonly scope: { active: boolean; editableIds: Set<string> };
  readonly records: Map<string, { label: string; revision: number }>;
  readonly counters: { reads: number; writes: number };
  readonly slot: { intentId: string; bound: Slot | undefined };
}
export const editingRecords = (): Map<string, { label: string; revision: number }> =>
  new Map([['doc-1', { label: 'Old label', revision: 3 }]]);
/** Re-declared from the TOOL specimen (agents test/fixtures/local-tools/editing.mjs): one committed-write slot. */
function editingBindings(world: EditingWorld, slotTarget: string, options: EditingOptions): LocalToolBinding[] {
  const editable = (id: string): boolean =>
    world.scope.active && world.scope.editableIds.has(id) && world.records.has(id);
  const read = bindLocalTool(
    {
      name: 'read_editable_v1',
      description: 'Read the editable target label and revision.',
      kind: 'read',
      inputSchema: z.strictObject({ recordId: idSchema }),
      outputSchema: projection,
    },
    async ({ recordId }) => {
      world.counters.reads += 1;
      if (!world.scope.active) throw new LocalToolRefusal('denied', 'authorization-revoked');
      const record = world.records.get(recordId);
      if (!editable(recordId) || record === undefined) throw new LocalToolRefusal('recoverable', 'not-available');
      return { recordId, revision: record.revision, label: record.label };
    },
  );
  const replace = bindLocalTool(
    {
      name: 'replace_label_v1',
      description: 'Replace the label of an editable record at its observed revision.',
      kind: 'write',
      maxInputBytes: 256,
      inputSchema: z.strictObject({
        recordId: idSchema,
        expectedRevision: z.number().int().min(0).max(1_000_000),
        label: z.string().min(1).max(120),
      }),
      outputSchema: projection,
    },
    async (input, _signal, observe) => {
      const refuse = (kind: 'recoverable' | 'denied', code: string): never => {
        observe({ kind: 'known-no-effect' }); // owner positively proves no mutation
        throw new LocalToolRefusal(kind, code);
      };
      const same = (a: Slot['facts'], b: Slot['facts']): boolean =>
        a.recordId === b.recordId && a.expectedRevision === b.expectedRevision && a.label === b.label;
      if (!world.scope.active) return refuse('denied', 'authorization-revoked');
      if (!editable(input.recordId)) return refuse('recoverable', 'not-available');
      const bound = world.slot.bound;
      if (bound !== undefined) {
        if (!same(bound.facts, input)) return refuse('recoverable', 'slot-conflict');
        if (bound.state === 'unknown') {
          observe({ kind: 'unresolved', recoveryRef: bound.recoveryRef as string });
          throw new Error('held');
        }
        observe({ kind: 'known-applied', receiptRef: bound.receiptRef as string }); // readback only
        return bound.result as { recordId: string; revision: number; label: string };
      }
      if (input.recordId !== slotTarget) return refuse('recoverable', 'wrong-target');
      const record = world.records.get(input.recordId);
      if (record === undefined) return refuse('recoverable', 'not-available');
      if (record.revision !== input.expectedRevision) return refuse('recoverable', 'stale-revision');
      record.label = input.label;
      record.revision += 1;
      world.counters.writes += 1;
      const receiptRef = `receipt:${world.slot.intentId}`;
      const result = options.corruptProjection
        ? { recordId: input.recordId, revision: -1, label: record.label }
        : { recordId: input.recordId, revision: record.revision, label: record.label };
      if (options.loseAck) {
        const recoveryRef = `recover:${world.slot.intentId}`;
        world.slot.bound = { facts: { ...input }, state: 'unknown', recoveryRef };
        observe({ kind: 'unresolved', recoveryRef });
        throw new Error('acknowledgement lost');
      }
      world.slot.bound = { facts: { ...input }, state: 'applied', receiptRef, result };
      observe({ kind: 'known-applied', receiptRef });
      options.afterCommit?.();
      return result;
    },
  );
  return [read, replace];
}

/** CAP stress catalog: 10 admitted groups of 10 read tools (named per CAP: cat_gNN_tNN_v1). */
const pad = (n: number): string => String(n).padStart(2, '0');
export const groupId = (g: number): string => `group_${pad(g)}`;
export const groupToolName = (g: number, t: number): string => `cat_g${pad(g)}_t${pad(t)}_v1`;
function catalogContribution(counters: Record<string, number>): Contribution {
  const input = z.strictObject({ key: z.string().min(1).max(32) });
  const output = z.strictObject({ tool: z.string(), key: z.string() });
  const tools: Contribution['tools'][number][] = [];
  const groups: NonNullable<Contribution['groups']>[number][] = [];
  for (let g = 1; g <= 10; g += 1) {
    const toolNames: string[] = [];
    for (let t = 1; t <= 10; t += 1) {
      const name = groupToolName(g, t);
      const binding = bindLocalTool(
        { name, description: `Synthetic read ${g}/${t}.`, kind: 'read', inputSchema: input, outputSchema: output },
        async ({ key }) => {
          counters[name] = (counters[name] ?? 0) + 1;
          return { tool: name, key };
        },
      );
      tools.push({ binding, version: '1.0.0' });
      toolNames.push(name);
    }
    groups.push({ id: groupId(g), label: `Group ${g}`, toolNames });
  }
  return { ref: CATALOG_REF, tools, groups };
}
const BASE_REF = { id: 'agent-base', version: '1.0.0' };
const RESEARCH_REF = { id: 'research-env', version: '1.0.0' };
const EDITING_REF = { id: 'editing-env', version: '1.0.0' };
const CATALOG_REF = { id: 'catalog-env', version: '1.0.0' };

export type AgentKind = 'research' | 'editing';
export interface AgentOptions {
  readonly kind: AgentKind;
  /** Adds the CAP discovery group set (research or editing plus 100 grouped read tools). */
  readonly stress?: boolean;
  readonly terminal?: 'text' | 'object';
  readonly allowedTools?: readonly string[];
  readonly editing?: EditingOptions;
  /** Manifest ceilings; the stress case needs more than the 4/4 fixture default. */
  readonly limits?: { maxSteps: number; maxToolCalls: number };
}
export interface Agent {
  readonly kind: AgentKind;
  readonly input: AssembleInput;
  readonly manifest: AgentManifest;
  readonly bindings: AgentBindings;
  readonly skills: SkillTools;
  readonly instructions: string;
  readonly research?: ResearchWorld;
  readonly editing?: EditingWorld;
  /** Counters of the grouped catalog tools by name (stress only). */
  readonly catalog: Record<string, number>;
}

/** Builds one agent through `assembleAgent` then `resolveBindings` (the Activity path). Turn-local: build per turn. */
export async function buildAgent(options: AgentOptions): Promise<Agent> {
  const source = await loadSkillSource();
  const skillName = options.kind === 'research' ? 'evidence-review' : 'scoped-revision';
  const eligible = source.list().filter((b) => b.ref.name === skillName).map((b) => b.ref);
  const skills = skillTools({ source, eligible });
  const catalog: Record<string, number> = {};
  let research: ResearchWorld | undefined;
  let editing: EditingWorld | undefined;
  let env: Contribution;
  const [ref] = eligible;
  if (ref === undefined) throw new Error('skill specimen missing');
  const skill = { id: ref.name, version: '1.1', digest: ref.digest };
  if (options.kind === 'research') {
    research = {
      scope: { active: true, visibleIds: new Set(['rec-a', 'rec-b']) },
      records: researchRecords(),
      counters: { reads: 0, searches: 0 },
    };
    env = { ref: RESEARCH_REF, tools: researchBindings(research).map((binding) => ({ binding, version: '1.0.0' })), skills: [skill] };
  } else {
    editing = {
      scope: { active: true, editableIds: new Set(['doc-1']) },
      records: editingRecords(),
      counters: { reads: 0, writes: 0 },
      slot: { intentId: 'intent:doc-1', bound: undefined },
    };
    env = {
      ref: EDITING_REF,
      tools: editingBindings(editing, 'doc-1', options.editing ?? {}).map((binding) => ({ binding, version: '1.0.0' })),
      skills: [skill],
    };
  }
  const base: Contribution = {
    ref: BASE_REF,
    tools: skills.bindings.map((binding) => ({ binding, version: '1.0.0' })),
  };
  const contributions = [base, env, ...(options.stress === true ? [catalogContribution(catalog)] : [])];
  const input: AssembleInput = {
    definition: {
      ref: { id: `${options.kind}-agent`, version: '1.0.0' },
      attachments: contributions.map((c) => c.ref),
      modelPolicy: { id: 'policy-fixture', version: '1' },
      limits: options.limits ?? { maxSteps: 4, maxToolCalls: 4 },
      terminal: options.terminal ?? 'text',
      ...(options.allowedTools === undefined ? {} : { allowedTools: options.allowedTools }),
    },
    admittedTask: { taskId: TASK_ID },
    contributions,
  };
  const assembled = assembleAgent(input);
  if (!assembled.ok) throw new Error(`assemble: ${assembled.code} ${assembled.detail}`);
  const resolved = resolveBindings(assembled.manifest, input);
  if (!resolved.ok) throw new Error(`resolve: ${resolved.code} ${resolved.detail}`);
  const role = options.kind === 'research' ? 'a bounded research agent' : 'a bounded record-editing agent';
  const summaries = skills.summaries().map((s) => `- ${s.name}: ${s.description}`).join('\n');
  return {
    kind: options.kind,
    input,
    manifest: resolved.manifest,
    bindings: resolved.bindings,
    skills,
    instructions: `You are ${role}. Use only the tools offered.\nAvailable skills:\n${summaries}`,
    ...(research === undefined ? {} : { research }),
    ...(editing === undefined ? {} : { editing }),
    catalog,
  };
}

// ---- (4) the TurnPorts adapter -----------------------------------------------------------------------------
export interface ToolAttempt {
  readonly toolName: string;
  readonly effectKey: string;
  readonly input: JSONValue;
  readonly outcome: ToolOutcome;
  readonly disposition: InvocationResult['disposition'] | undefined;
}
export interface Hooks {
  /** Before the owner step; may cancel (abort the controller) to test the boundary. */
  readonly beforeGenerate?: (request: StepRequest, ordinal: number) => void | Promise<void>;
  readonly afterGenerate?: (observation: StepObservation, ordinal: number) => void | Promise<void>;
  readonly beforeInvoke?: (toolName: string, ordinal: number) => void | Promise<void>;
  readonly afterInvoke?: (attempt: ToolAttempt) => void | Promise<void>;
}
export interface AdapterContext {
  readonly owner: Extract<ProposalLaneOpen<ModelMessage, unknown>, { kind: 'owner' }>;
  readonly agent: Agent;
  readonly signal: AbortSignal;
  readonly now?: () => number;
  readonly hooks?: Hooks;
  /**
   * LANDED-API LIMITATION (reported): CTX `assembleModelContext` refuses (`part-not-allowed`) the
   * `providerOptions` member the real OpenRouter adapter puts on tool-call parts of `responseMessages`
   * (`{openrouter:{reasoning_details:[]}}`). The host adapter therefore drops `providerOptions` from the
   * proposal's response messages before the core sees them. Default true; set false to observe the refusal.
   */
  readonly stripProviderOptions?: boolean;
}
/** Drops `providerOptions` from every content part of every message (a shallow, structural copy). */
export function withoutProviderOptions(messages: readonly ModelMessage[]): ModelMessage[] {
  return messages.map((message) => {
    const { providerOptions: _message, ...rest } = message as ModelMessage & { providerOptions?: unknown };
    if (!Array.isArray(rest.content)) return rest as ModelMessage;
    const content = (rest.content as readonly Record<string, unknown>[]).map((part) => {
      const { providerOptions: _part, ...kept } = part;
      return kept;
    });
    return { ...rest, content } as unknown as ModelMessage;
  });
}
const isSkillControl = (name: string): boolean => (SKILL_CONTROL_TOOLS as readonly string[]).includes(name);

export function createTurnPorts(context: AdapterContext) {
  const { owner, agent, signal } = context;
  const attempts: ToolAttempt[] = [];
  const observations: StepObservation[] = [];
  const requests: StepRequest[] = [];
  const ports: TurnPorts = {
    async generateStep(request) {
      requests.push(request);
      await context.hooks?.beforeGenerate?.(request, requests.length);
      const raw = (await owner.step(request)) as LaneStepObservation<ModelMessage, JSONValue> as StepObservation;
      const observed: StepObservation =
        context.stripProviderOptions !== false && (raw.kind === 'proposals' || raw.kind === 'answer')
          ? { ...raw, responseMessages: withoutProviderOptions(raw.responseMessages) }
          : raw;
      observations.push(observed);
      await context.hooks?.afterGenerate?.(observed, observations.length);
      return observed;
    },
    async invokeTool(call) {
      await context.hooks?.beforeInvoke?.(call.toolName, call.ordinal);
      const invocation = { effectKey: call.effectKey, signal };
      let result: InvocationResult | undefined;
      if (isSkillControl(call.toolName)) {
        const binding = agent.skills.bindings.find((b) => b.name === call.toolName);
        if (binding === undefined) throw new Error('skill binding missing');
        result = await binding.invoke(call.input, invocation);
        const name = (call.input as { name?: unknown } | null)?.name;
        if (call.toolName === SKILL_CONTROL_TOOLS[0] && typeof name === 'string') {
          if (result.outcome.kind === 'ok') agent.skills.commit(name);
          else agent.skills.release(name); // failure or cancellation frees the pending load
        }
      } else {
        result = await agent.bindings.invoke(call.toolName, call.input, invocation);
      }
      const attempt: ToolAttempt = {
        toolName: call.toolName,
        effectKey: call.effectKey,
        input: call.input,
        outcome: result.outcome,
        disposition: result.disposition,
      };
      attempts.push(attempt);
      await context.hooks?.afterInvoke?.(attempt);
      return result.outcome;
    },
    now: context.now ?? (() => Date.now()),
    isCancelled: () => signal.aborted,
  };
  return { ports, attempts, observations, requests };
}

// ---- (5) run one turn --------------------------------------------------------------------------------------
export interface RunOptions {
  readonly agent: Agent;
  /** Either an OpenRouter wire (exact POST bodies) or a typed V4 model. */
  readonly wire?: Wire;
  readonly model?: LanguageModelV4;
  readonly controller?: AbortController;
  readonly policy?: Partial<GenerationPolicy>;
  readonly settle?: Settle;
  readonly existingOwner?: boolean;
  readonly hooks?: Hooks;
  readonly stripProviderOptions?: boolean;
  readonly now?: () => number;
  readonly deadlineMs?: number;
  readonly limits?: Record<string, number>;
  readonly userInput?: string;
  readonly mission?: string;
}
export interface TurnRun {
  readonly opened: ProposalLaneOpen<ModelMessage, unknown>['kind'];
  /** Undefined when the lane gave no owner (no turn was run). */
  readonly outcome: TurnOutcome | undefined;
  readonly wire: { readonly posts: number; readonly bodies: readonly Json[]; readonly urls: readonly string[] } | undefined;
  readonly record: PortRecord;
  readonly attempts: readonly ToolAttempt[];
  readonly requests: readonly StepRequest[];
  readonly observations: readonly StepObservation[];
  readonly closed: string | undefined;
  readonly effects: { readonly known: readonly string[]; readonly unresolved: readonly string[] } | undefined;
  readonly counters: {
    readonly research?: ResearchWorld['counters'];
    readonly editing?: EditingWorld['counters'];
    readonly catalog: Readonly<Record<string, number>>;
    readonly network: number;
    readonly nativeInvokes: number;
  };
}
export async function runOne(options: RunOptions): Promise<TurnRun> {
  const { agent } = options;
  const model = options.model ?? options.wire?.model;
  if (model === undefined) throw new Error('runOne needs a wire or a model');
  const controller = options.controller ?? new AbortController();
  const record = createPortRecord(model, {
    ...(options.policy === undefined ? {} : { policy: options.policy }),
    ...(options.settle === undefined ? {} : { settle: options.settle }),
    ...(options.existingOwner === undefined ? {} : { existingOwner: options.existingOwner }),
    selectTools: (exposure) => {
      try {
        return agent.bindings.toolsFor(exposure) as ToolSet;
      } catch {
        return undefined;
      }
    },
  });
  const opened = await openProposalLane(TASK_ID, record.recorded, record.ports, EXECUTOR, controller.signal);
  const wire = (): TurnRun['wire'] =>
    options.wire === undefined
      ? undefined
      : { posts: options.wire.posts(), bodies: options.wire.bodies, urls: options.wire.urls };
  const counters = (): TurnRun['counters'] => ({
    ...(agent.research === undefined ? {} : { research: { ...agent.research.counters } }),
    ...(agent.editing === undefined ? {} : { editing: { ...agent.editing.counters } }),
    catalog: { ...agent.catalog },
    network: unexpectedNetworkAttempts,
    nativeInvokes: record.log.invokes,
  });
  if (opened.kind !== 'owner') {
    return {
      opened: opened.kind,
      outcome: undefined,
      wire: wire(),
      record,
      attempts: [],
      requests: [],
      observations: [],
      closed: undefined,
      effects: undefined,
      counters: counters(),
    };
  }
  const adapter = createTurnPorts({
    owner: opened,
    agent,
    signal: controller.signal,
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.hooks === undefined ? {} : { hooks: options.hooks }),
    ...(options.stripProviderOptions === undefined ? {} : { stripProviderOptions: options.stripProviderOptions }),
  });
  const deadlineAt = (options.now ?? (() => Date.now()))() + (options.deadlineMs ?? 15_000);
  const outcome = await runTurn(
    { manifest: agent.manifest, instructions: agent.instructions },
    {
      taskId: TASK_ID,
      runId: 'run-1',
      turnId: 'turn-1',
      mission: options.mission ?? 'Complete the requested synthetic task.',
      userInput: options.userInput ?? 'Please proceed.',
      scopeRef: 'scope-1',
      limits: { ...fixtureTurnLimits(deadlineAt), ...options.limits },
    },
    adapter.ports,
  );
  const closed = await opened.close();
  return {
    opened: 'owner',
    outcome,
    wire: wire(),
    record,
    attempts: adapter.attempts,
    requests: adapter.requests,
    observations: adapter.observations,
    closed,
    effects: { known: outcome.effects.knownEffectIds, unresolved: outcome.effects.unresolvedEffectRefs },
    counters: counters(),
  };
}

// ---- scripted scenarios used by T02 (and the smoke) ---------------------------------------------------------
/** AGT 9b research route: 4 requests, 4 attempts, 1 activation, 2 reads (plus 1 skill resource read). */
export const researchFrames = (): FixtureStep[] => [
  calls(['c1', 'load_skill_v1', '{"name":"evidence-review"}']),
  calls(['c2', 'read_skill_resource_v1', '{"name":"evidence-review","path":"references/rubric.md"}']),
  calls(['c3', 'read_record_v1', '{"id":"rec-a"}'], ['c4', 'read_record_v1', '{"id":"rec-b"}']),
  text('Alpha holds; beta is inconclusive (rec-a, rec-b).'),
];
