// AGF-06 T02: the durable specimen's Activities (E1-B). Thin adapters over the AGF-01 lane, the Agents composition
// and the fixture server. Each Activity derives the exact-Run executor from its OWN `Context.current().info`; no
// executor identity is read from Activity input (a planted `executor` is compared with Info and refused on
// mismatch). Nothing here is a production Worker, and the modeled Usage port is not money evidence.
// Turn-local agent state (skill activation) is cached per (Temporal Run, operationRef) in the Worker process and is
// NOT reconstructed after a Worker change: a skill loaded by Worker A is not active on Worker B (limitation).
// Erasable TypeScript only. Not imported by the Workflow bundle (type-only import there).
import path from 'node:path';
import type { Info } from '@temporalio/activity';
import { Context } from '@temporalio/activity';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import type { JSONValue, ModelMessage, OutputInterface, ToolSet } from 'ai';
import { APICallError, generateText, isStepCount, NoObjectGeneratedError, Output } from 'ai';
import { z } from 'zod';
import type {
  AgentBindings,
  AssembleInput,
  Contribution,
  InvocationResult,
  LocalToolBinding,
  SkillTools,
} from '@offscreen/agents/composition';
import {
  assembleAgent,
  bindLocalTool,
  createDirectorySkillSource,
  LocalToolRefusal,
  resolveBindings,
  skillTools,
} from '@offscreen/agents/composition';
import type { AgentManifest, StepObservation, StepRequest, ToolOutcome } from '@offscreen/agents/turn';
import { SKILL_CONTROL_TOOLS } from '@offscreen/agents/turn';
import type {
  GenerationClock,
  LaneExecutor,
  LaneNativeRequest,
  LaneNativeResult,
  ProposalLanePorts,
} from '../../../dist/execution/execute-generation.js';
import { stepOperation } from '../../../dist/execution/execute-generation.js';
import { costFromMetadata, laneContent, laneToolCalls, quantityFromUsage } from '../proposal-lane/native.ts';
import { callFixtureTool, createUsagePorts, defaultPolicy, MODEL } from './fixture-server.ts';

// ---- executor identity (the exact-Run owner) -----------------------------------------------------------------
export type RunExecutor = Required<LaneExecutor>;
/** The part of Activity `Info` the owner fence reads. The deprecated `workflowNamespace` is never read. */
export type ExecutorInfo = {
  readonly namespace?: string | undefined;
  readonly workflowExecution?: { readonly workflowId?: string | undefined; readonly runId?: string | undefined } | undefined;
};

/** Refuses (throws) a missing `workflowExecution`, an empty or missing namespace, workflowId or runId. */
export function executorFromActivityInfo(info: ExecutorInfo): RunExecutor {
  const namespace = info.namespace;
  const workflowId = info.workflowExecution?.workflowId;
  const runId = info.workflowExecution?.runId;
  if (!namespace || !workflowId || !runId) throw new Error('EXECUTOR_IDENTITY_REFUSED');
  return { namespace, workflowId, runId };
}
const currentExecutor = (): RunExecutor => executorFromActivityInfo(Context.current().info as Info);

const sameExecutor = (a: LaneExecutor, b: RunExecutor): boolean =>
  a.namespace === b.namespace && a.workflowId === b.workflowId && a.runId === b.runId;

// ---- DTOs (JSON through history; no executor identity, permit, credential or closure) -----------------------
export type AgentKind = 'research' | 'editing';
export interface AgentSpec {
  readonly kind: AgentKind;
  readonly terminal?: 'text' | 'object';
  readonly limits?: { readonly maxSteps: number; readonly maxToolCalls: number };
}
export interface OpenAgentTaskInput {
  readonly taskId: string;
}
export interface GenerateAgentStepInput {
  readonly taskId: string;
  readonly operationId: string;
  readonly agent: AgentSpec;
  readonly request: StepRequest;
  /** TEST ONLY (D7e): a planted identity is never used; a mismatch with Info is refused. */
  readonly executor?: LaneExecutor;
}
export interface ExecuteAgentToolInput {
  readonly taskId: string;
  readonly operationRef: string;
  readonly agent: AgentSpec;
  readonly call: {
    readonly ordinal: number;
    readonly effectKey: string;
    readonly toolName: string;
    readonly toolCallId: string;
    readonly input: JSONValue;
  };
  /** TEST ONLY (D7e), as above. */
  readonly executor?: LaneExecutor;
}
export interface ReadbackAgentToolInput {
  readonly taskId: string;
  readonly toolName: string;
  readonly input: JSONValue;
}
export type ReadbackResult =
  | { readonly state: 'applied'; readonly recordId: string; readonly revision: number; readonly label: string }
  | { readonly state: 'absent' | 'unknown' };
export interface CloseAgentOperationInput {
  readonly taskId: string;
  readonly reason: string;
}
export type OpenAgentTaskResult = { readonly kind: string; readonly operationId?: string };
export type AgentActivities = ReturnType<typeof createActivities>;

// ---- agent assembly (copied from the AGF-05 fixtures; editing tools are backed by the fixture server) ---------
const SKILLS_ROOT = path.resolve(import.meta.dirname, '../../../../agents/test/fixtures/skills');
const SKILL_NAMES = { research: 'evidence-review', editing: 'scoped-revision' } as const;
const idSchema = z.string().regex(/^[a-z0-9_-]{1,48}$/);
const projection = z.strictObject({
  recordId: idSchema,
  revision: z.number().int().min(0).max(1_000_001),
  label: z.string().max(120),
});
const fixtureRecord = z.object({ state: z.literal('ok'), recordId: idSchema, revision: z.number(), label: z.string() });
const fixtureWrite = z.discriminatedUnion('state', [
  z.object({ state: z.literal('applied'), recordId: idSchema, revision: z.number(), label: z.string() }),
  z.object({ state: z.literal('rejected'), code: z.string() }),
]);
const RESEARCH_RECORDS: ReadonlyMap<string, { title: string; excerpt: string }> = new Map([
  ['rec-a', { title: 'Alpha findings', excerpt: 'Observed: alpha holds.' }],
  ['rec-b', { title: 'Beta findings', excerpt: 'Observed: beta is inconclusive.' }],
]);

/** Re-declared from the TOOL research specimen: deterministic, in-process, read-only. */
function researchBindings(): LocalToolBinding[] {
  const read = bindLocalTool(
    {
      name: 'read_record_v1',
      description: 'Read one record from the actor collection.',
      kind: 'read',
      inputSchema: z.strictObject({ id: idSchema }),
      outputSchema: z.strictObject({ id: idSchema, title: z.string().max(96), excerpt: z.string().max(512) }),
    },
    async ({ id }) => {
      const record = RESEARCH_RECORDS.get(id);
      if (record === undefined) throw new LocalToolRefusal('recoverable', 'not-available');
      return { id, title: record.title, excerpt: record.excerpt };
    },
  );
  const search = bindLocalTool(
    {
      name: 'search_records_v1',
      description: 'Search visible record titles.',
      kind: 'read',
      inputSchema: z.strictObject({ query: z.string().min(1).max(128), limit: z.number().int().min(1).max(5) }),
      outputSchema: z.strictObject({ hits: z.array(z.strictObject({ id: idSchema, title: z.string().max(96) })).max(5) }),
    },
    async ({ query, limit }) => {
      const hits: { id: string; title: string }[] = [];
      for (const [id, record] of RESEARCH_RECORDS) {
        if (hits.length >= limit) break;
        if (record.title.includes(query)) hits.push({ id, title: record.title });
      }
      return { hits };
    },
  );
  return [read, search];
}

/**
 * The editing specimen over the fixture server's tool slot. The intent id is the domain business intent
 * (`intent:<recordId>`), independent of the call and the Activity attempt. A transport failure or abort leaves the
 * effect unobserved, so `bindLocalTool` classifies it `unknown` (never known no-effect).
 */
function editingBindings(fixtureUrl: string): LocalToolBinding[] {
  const read = bindLocalTool(
    {
      name: 'read_editable_v1',
      description: 'Read the editable target label and revision.',
      kind: 'read',
      inputSchema: z.strictObject({ recordId: idSchema }),
      outputSchema: projection,
    },
    async ({ recordId }, signal) => {
      const parsed = fixtureRecord.safeParse(await callFixtureTool(fixtureUrl, 'read', { recordId }, signal));
      if (!parsed.success) throw new LocalToolRefusal('recoverable', 'not-available');
      return { recordId: parsed.data.recordId, revision: parsed.data.revision, label: parsed.data.label };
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
    async (input, signal, observe) => {
      const intentId = `intent:${input.recordId}`;
      const executor = currentExecutor();
      const raw = await callFixtureTool(fixtureUrl, 'write', { intentId, ...input, executor }, signal);
      const parsed = fixtureWrite.safeParse(raw);
      if (!parsed.success) throw new Error('unrecognized write reply'); // no owner fact: unknown
      if (parsed.data.state === 'rejected') {
        observe({ kind: 'known-no-effect' }); // the fixture owner positively reports no mutation
        throw new LocalToolRefusal('recoverable', parsed.data.code);
      }
      observe({ kind: 'known-applied', receiptRef: `receipt:${intentId}` });
      return { recordId: parsed.data.recordId, revision: parsed.data.revision, label: parsed.data.label };
    },
  );
  return [read, replace];
}

export interface Agent {
  readonly spec: AgentSpec;
  readonly manifest: AgentManifest;
  readonly bindings: AgentBindings;
  readonly skills: SkillTools;
  readonly instructions: string;
}
const BASE_REF = { id: 'agent-base', version: '1.0.0' };
const RESEARCH_REF = { id: 'research-env', version: '1.0.0' };
const EDITING_REF = { id: 'editing-env', version: '1.0.0' };

/** Builds one agent through `assembleAgent` then `resolveBindings`. Turn-local: skill state lives in `skills`. */
export async function buildAgent(spec: AgentSpec, taskId: string, fixtureUrl: string): Promise<Agent> {
  const created = await createDirectorySkillSource([path.join(SKILLS_ROOT, SKILL_NAMES[spec.kind])]);
  if (!created.ok) throw new Error(`skill source: ${created.code}`);
  const { source } = created;
  const [ref] = source.list().map((bundle) => bundle.ref);
  if (ref === undefined) throw new Error('skill specimen missing');
  const skills = skillTools({ source, eligible: [ref] });
  const skill = { id: ref.name, version: '1.1', digest: ref.digest };
  const env: Contribution =
    spec.kind === 'research'
      ? { ref: RESEARCH_REF, tools: researchBindings().map((binding) => ({ binding, version: '1.0.0' })), skills: [skill] }
      : { ref: EDITING_REF, tools: editingBindings(fixtureUrl).map((binding) => ({ binding, version: '1.0.0' })), skills: [skill] };
  const base: Contribution = { ref: BASE_REF, tools: skills.bindings.map((binding) => ({ binding, version: '1.0.0' })) };
  const input: AssembleInput = {
    definition: {
      ref: { id: `${spec.kind}-agent`, version: '1.0.0' },
      attachments: [base.ref, env.ref],
      modelPolicy: { id: 'policy-fixture', version: '1' },
      limits: spec.limits ?? { maxSteps: 4, maxToolCalls: 4 },
      terminal: spec.terminal ?? 'text',
    },
    admittedTask: { taskId },
    contributions: [base, env],
  };
  const assembled = assembleAgent(input);
  if (!assembled.ok) throw new Error(`assemble: ${assembled.code} ${assembled.detail}`);
  const resolved = resolveBindings(assembled.manifest, input);
  if (!resolved.ok) throw new Error(`resolve: ${resolved.code} ${resolved.detail}`);
  const role = spec.kind === 'research' ? 'a bounded research agent' : 'a bounded record-editing agent';
  const summaries = skills.summaries().map((s) => `- ${s.name}: ${s.description}`).join('\n');
  return {
    spec,
    manifest: resolved.manifest,
    bindings: resolved.bindings,
    skills,
    instructions: `You are ${role}. Use only the tools offered.\nAvailable skills:\n${summaries}`,
  };
}

/** What the test parent hands the Workflow as input: the validated manifest and the trusted instructions. */
export async function describeAgent(
  spec: AgentSpec,
  taskId: string,
): Promise<{ readonly manifest: AgentManifest; readonly instructions: string }> {
  const { manifest, instructions } = await buildAgent(spec, taskId, 'http://127.0.0.1:0');
  return { manifest, instructions };
}

// ---- lane composition (clock and native invocation copied from the AGF-05 fixtures) --------------------------
const clock: GenerationClock = {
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
const ROUTING = { only: ['openai'], allow_fallbacks: false, require_parameters: true, data_collection: 'deny' as const, zdr: true };
type LaneNative = LaneNativeResult<ModelMessage, unknown>;
type NativeRequest = LaneNativeRequest<ModelMessage, ToolSet, OutputInterface>;
const LabelSchema = z.strictObject({ label: z.string().min(1).max(120) });
const labelOutput: OutputInterface = Output.object({ schema: LabelSchema });

function nativeFailure(error: unknown): LaneNative {
  if (NoObjectGeneratedError.isInstance(error) && error.usage !== undefined)
    return { kind: 'error', transient: false, quantity: quantityFromUsage(error.usage), cost: { state: 'absent' }, cleanup: 'confirmed' };
  return {
    kind: 'error',
    transient: APICallError.isInstance(error) && error.isRetryable,
    quantity: { state: 'absent' },
    cost: { state: 'absent' },
    cleanup: 'confirmed',
  };
}
/** One physical send per logical step (port contract M2): `isStepCount(1)`, `maxRetries: 0`, no executable tool. */
async function invokeNative(model: LanguageModelV4, request: NativeRequest): Promise<LaneNative> {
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

const HEARTBEAT_MS = 500;
/** Heartbeats while `body` runs so a cancellation request reaches `signal` (and a dead Worker is detected). */
async function heartbeating<T>(body: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const context = Context.current();
  context.heartbeat();
  const timer = setInterval(() => context.heartbeat(), HEARTBEAT_MS);
  try {
    return await body(context.cancellationSignal);
  } finally {
    clearInterval(timer);
  }
}

export interface ActivityConfig {
  /** `http://127.0.0.1:<port>` of the parent's fixture server. */
  readonly fixtureUrl: string;
  /** TEST ONLY: the readback Activity throws (a failed readback proves nothing). */
  readonly failReadback?: boolean;
}
const isSkillControl = (name: string): boolean => (SKILL_CONTROL_TOOLS as readonly string[]).includes(name);

/** The Activity set for one Worker process. All fixture state lives in the parent; only agent turn-state is cached. */
export function createActivities(config: ActivityConfig) {
  const baseURL = `${config.fixtureUrl}/api/v1`;
  const agents = new Map<string, Promise<Agent>>();
  const agentFor = (spec: AgentSpec, taskId: string, operationRef: string, executor: RunExecutor): Promise<Agent> => {
    const key = `${executor.runId}|${operationRef}|${spec.kind}|${spec.terminal ?? 'text'}`;
    let agent = agents.get(key);
    if (agent === undefined) {
      agent = buildAgent(spec, taskId, config.fixtureUrl);
      agents.set(key, agent);
    }
    return agent;
  };
  /** Info is authoritative; a planted identity that differs is refused (D7e). */
  const refusedPlant = (planted: LaneExecutor | undefined, executor: RunExecutor): boolean =>
    planted !== undefined && !sameExecutor(planted, executor);

  return {
    /** Opens (or finds) the task; the open Activity's Info identity is what the fixture records as the owner. */
    async openAgentTask(input: OpenAgentTaskInput): Promise<OpenAgentTaskResult> {
      const executor = currentExecutor();
      const result = await createUsagePorts(config.fixtureUrl, input.taskId, executor).openTask();
      return 'operationId' in result && result.operationId !== undefined
        ? { kind: result.kind, operationId: result.operationId }
        : { kind: result.kind };
    },

    async generateAgentStep(input: GenerateAgentStepInput): Promise<StepObservation> {
      const executor = currentExecutor();
      if (refusedPlant(input.executor, executor)) return { kind: 'refused', code: 'executor-mismatch' };
      const agent = await agentFor(input.agent, input.taskId, input.request.operationRef, executor);
      return heartbeating(async (signal) => {
        const provider = createOpenRouter({ apiKey: 'fixture-only-not-a-real-key', baseURL, compatibility: 'strict' });
        const model = provider.chat(MODEL, { provider: ROUTING, usage: { include: true } });
        const ports: ProposalLanePorts<ModelMessage, ToolSet, OutputInterface, unknown> = {
          ...createUsagePorts(config.fixtureUrl, input.taskId, executor),
          clock,
          outputSpec: labelOutput,
          selectTools: (exposure) => {
            try {
              return agent.bindings.toolsFor(exposure) as ToolSet;
            } catch {
              return undefined;
            }
          },
          invokeNative: (request) => invokeNative(model, request),
        };
        const observed = await stepOperation(input.operationId, executor, input.request, defaultPolicy(), ports, signal);
        return observed as unknown as StepObservation;
      });
    },

    async executeAgentTool(input: ExecuteAgentToolInput): Promise<ToolOutcome> {
      const executor = currentExecutor();
      if (refusedPlant(input.executor, executor))
        return { kind: 'denied', code: 'executor-mismatch', effect: 'none' };
      const agent = await agentFor(input.agent, input.taskId, input.operationRef, executor);
      const { call } = input;
      return heartbeating(async (signal) => {
        const invocation = { effectKey: call.effectKey, signal };
        let result: InvocationResult;
        if (isSkillControl(call.toolName)) {
          const binding = agent.skills.bindings.find((b) => b.name === call.toolName);
          if (binding === undefined) throw new Error('skill binding missing');
          result = await binding.invoke(call.input, invocation);
          const name = (call.input as { name?: unknown } | null)?.name;
          if (call.toolName === SKILL_CONTROL_TOOLS[0] && typeof name === 'string') {
            if (result.outcome.kind === 'ok') agent.skills.commit(name);
            else agent.skills.release(name);
          }
        } else {
          result = await agent.bindings.invoke(call.toolName, call.input, invocation);
        }
        return result.outcome;
      });
    },

    /** Reads the fixture's commit evidence for the tool's intent. Transport failure is `unknown`, never `absent`. */
    async readbackAgentTool(input: ReadbackAgentToolInput): Promise<ReadbackResult> {
      if (config.failReadback === true) throw new Error('READBACK_FAILED');
      const recordId = (input.input as { recordId?: unknown } | null)?.recordId;
      if (typeof recordId !== 'string') return { state: 'unknown' };
      try {
        const raw = z
          .discriminatedUnion('state', [
            z.object({ state: z.literal('applied'), recordId: idSchema, revision: z.number(), label: z.string() }),
            z.object({ state: z.enum(['absent', 'unknown']) }),
          ])
          .safeParse(await callFixtureTool(config.fixtureUrl, 'readback', { intentId: `intent:${recordId}` }));
        return raw.success ? raw.data : { state: 'unknown' };
      } catch {
        return { state: 'unknown' };
      }
    },

    async closeAgentOperation(input: CloseAgentOperationInput): Promise<'closed' | 'conflict' | 'unknown'> {
      const executor = currentExecutor();
      return createUsagePorts(config.fixtureUrl, input.taskId, executor).closeTask(input.reason);
    },
  };
}
