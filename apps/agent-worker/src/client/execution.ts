/**
 * Trusted exact-run client logic. Pure of process concerns and of any Worker
 * import: submit, reconcile and get against an injected Temporal client.
 * Never auto-cancels, retries, replaces the caller UUID or follows the run
 * chain; every result is bound to an explicit Run ID.
 */
import { missionWorkflowId, type MissionV1 } from '@offscreen/agent-core';
import { defaultPayloadConverter } from '@temporalio/common';
import { Refusal } from '../diagnostics.js';
import {
  createMission,
  DEFINITION_ID,
  parseMission,
  parseResult,
  type StorytellerResultV1,
} from '../workloads/storyteller/profile.js';

export const WORKFLOW_TYPE = 'storytellerDeveloperMissionV1';
export const RPC_DEADLINE_MS = 5000;
export const WINDOW_MS = 30_000;
export const GRACE_MS = 1000;
export const WORKFLOW_EXECUTION_TIMEOUT = '120s';
export const MAX_STDIN_BYTES = 16 * 1024;
const STARTED_EVENT = 1;
const STARTED_EVENT_NAME = 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED';

export type Classification =
  | 'completed'
  | 'denied'
  | 'workflow-failed'
  | 'cancelled'
  | 'terminated'
  | 'timed-out'
  | 'duplicate'
  | 'ambiguous-start'
  | 'unknown'
  | 'mismatch'
  | 'refused'
  | 'observation-timeout'
  | 'transport-uncertain'
  | 'usage';

export interface ExecutionResult {
  readonly classification: Classification;
  readonly code?: string;
  readonly workflowId?: string;
  readonly runId?: string;
  readonly outcome?: StorytellerResultV1;
}

export interface ExecHandle {
  readonly firstExecutionRunId?: string;
  describe(): Promise<unknown>;
  fetchHistory(): Promise<unknown>;
  result(): Promise<unknown>;
}

export interface ExecClient {
  readonly connection: {
    withDeadline<T>(deadline: number | Date, fn: () => Promise<T>): Promise<T>;
    withAbortSignal<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T>;
  };
  readonly workflow: {
    start(workflowType: string, options: Record<string, unknown>): Promise<ExecHandle & { readonly firstExecutionRunId: string }>;
    getHandle(workflowId: string, runId?: string, options?: { followRuns?: boolean }): ExecHandle;
  };
}

export interface ExecOptions {
  readonly queue: string;
  readonly rpcMs?: number;
  readonly windowMs?: number;
  readonly graceMs?: number;
  readonly now?: () => number;
  /** Receives safe identifiers only (UUIDs / Run IDs). */
  readonly record?: (receipt: { receipt: 'recorded' | 'started'; uuid: string; workflowId: string; runId?: string }) => void;
}

function rec(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isRunId = (value: string): boolean => RUN_ID.test(value);

function errorName(error: unknown): string {
  const name = rec(error)?.name;
  return typeof name === 'string' ? name : '';
}

function isNotFound(error: unknown): boolean {
  return errorName(error) === 'WorkflowNotFoundError' || rec(error)?.code === 5;
}

/** Scoped call: connection deadline + abort signal, abort on timeout, observe the rejection. */
async function scoped<T>(
  client: ExecClient,
  ms: number,
  graceMs: number,
  code: string,
  fn: () => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const call = client.connection.withAbortSignal(controller.signal, () =>
    client.connection.withDeadline(Date.now() + ms, fn),
  );
  let timer: NodeJS.Timeout | undefined;
  let expired = false;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      controller.abort();
      reject(new Refusal(code));
    }, ms);
  });
  try {
    return await Promise.race([call, expiry]);
  } catch (error) {
    // An abort caused by our own deadline is a deadline, not a transport failure.
    if (expired) throw new Refusal(code);
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (controller.signal.aborted) {
      // Observe the aborted call's settlement (bounded) before the caller closes.
      let grace: NodeJS.Timeout | undefined;
      await Promise.race([
        call.then(
          () => undefined,
          () => undefined,
        ),
        new Promise<void>((resolve) => {
          grace = setTimeout(resolve, graceMs);
        }),
      ]);
      if (grace !== undefined) clearTimeout(grace);
    } else {
      call.catch(() => undefined);
    }
  }
}

class Window {
  constructor(
    private readonly client: ExecClient,
    private readonly opts: Required<Pick<ExecOptions, 'rpcMs' | 'windowMs' | 'graceMs' | 'now'>>,
  ) {
    this.started = opts.now();
  }
  private readonly started: number;
  private remaining(): number {
    return Math.max(1, this.opts.windowMs - (this.opts.now() - this.started));
  }
  rpc<T>(fn: () => Promise<T>): Promise<T> {
    return scoped(this.client, Math.min(this.opts.rpcMs, this.remaining()), this.opts.graceMs, 'rpc-deadline', fn);
  }
  wait<T>(fn: () => Promise<T>): Promise<T> {
    return scoped(this.client, this.remaining(), this.opts.graceMs, 'observation-deadline', fn);
  }
}

function resolveOptions(options: ExecOptions): Required<Pick<ExecOptions, 'rpcMs' | 'windowMs' | 'graceMs' | 'now'>> {
  return {
    rpcMs: options.rpcMs ?? RPC_DEADLINE_MS,
    windowMs: options.windowMs ?? WINDOW_MS,
    graceMs: options.graceMs ?? GRACE_MS,
    now: options.now ?? (() => Date.now()),
  };
}

function result(classification: Classification, code: string | undefined, workflowId?: string, runId?: string, outcome?: StorytellerResultV1): ExecutionResult {
  return {
    classification,
    ...(code === undefined ? {} : { code }),
    ...(workflowId === undefined ? {} : { workflowId }),
    ...(runId === undefined ? {} : { runId }),
    ...(outcome === undefined ? {} : { outcome }),
  };
}

function sameMission(a: MissionV1, b: MissionV1): boolean {
  return (
    a.version === b.version &&
    a.missionId === b.missionId &&
    a.definitionId === b.definitionId &&
    a.definitionVersion === b.definitionVersion &&
    a.input === b.input &&
    a.requestedTools.length === b.requestedTools.length &&
    a.maxSteps === b.maxSteps
  );
}

/**
 * Uniform exact-Run verification (also queue). Throws Refusal('mismatch-*' |
 * 'history-malformed' | 'unknown-run') or lets transport errors through.
 */
async function verifyExact(
  win: Window,
  handle: ExecHandle,
  identity: { readonly queue: string; readonly workflowId: string; readonly runId: string },
  expected: MissionV1 | null,
): Promise<MissionV1> {
  const description = rec(await win.rpc(() => handle.describe()));
  if (
    description === null ||
    description.workflowId !== identity.workflowId ||
    description.runId !== identity.runId ||
    description.type !== WORKFLOW_TYPE ||
    description.taskQueue !== identity.queue
  ) {
    throw new Refusal('mismatch-describe');
  }
  const history = rec(await win.rpc(() => handle.fetchHistory()));
  const events = history?.events;
  if (!Array.isArray(events) || events.length === 0) throw new Refusal('history-malformed');
  const first = rec(events[0]);
  if (first === null || (first.eventType !== STARTED_EVENT && first.eventType !== STARTED_EVENT_NAME)) {
    throw new Refusal('history-malformed');
  }
  const attributes = rec(first.workflowExecutionStartedEventAttributes);
  if (attributes === null) throw new Refusal('history-malformed');
  if (rec(attributes.workflowType)?.name !== WORKFLOW_TYPE) throw new Refusal('mismatch-type');
  if (rec(attributes.taskQueue)?.name !== identity.queue) throw new Refusal('mismatch-queue');
  const payloads = rec(attributes.input)?.payloads;
  if (!Array.isArray(payloads) || payloads.length !== 1) throw new Refusal('mismatch-payload');
  let decoded: unknown;
  try {
    decoded = defaultPayloadConverter.fromPayload(payloads[0] as never);
  } catch {
    throw new Refusal('mismatch-payload');
  }
  const mission = parseMission(decoded);
  if (mission === null || mission.definitionId !== DEFINITION_ID) throw new Refusal('mismatch-profile');
  if (missionWorkflowId(mission.missionId) !== identity.workflowId) throw new Refusal('mismatch-identity');
  if (expected !== null && !sameMission(mission, expected)) throw new Refusal('mismatch-request');
  return mission;
}

function failureClass(error: unknown): { classification: Classification; code: string } | null {
  if (errorName(error) !== 'WorkflowFailedError') return null;
  switch (errorName(rec(error)?.cause)) {
    case 'TimeoutFailure':
      return { classification: 'timed-out', code: 'workflow-timed-out' };
    case 'CancelledFailure':
      return { classification: 'cancelled', code: 'workflow-cancelled' };
    case 'TerminatedFailure':
      return { classification: 'terminated', code: 'workflow-terminated' };
    default:
      return { classification: 'workflow-failed', code: 'workflow-failed' };
  }
}

/** Verify the exact Run, then wait for its typed outcome. Never starts anything. */
async function observe(
  win: Window,
  client: ExecClient,
  options: ExecOptions,
  workflowId: string,
  runId: string,
  expected: MissionV1 | null,
): Promise<ExecutionResult> {
  const handle = client.workflow.getHandle(workflowId, runId, { followRuns: false });
  try {
    await verifyExact(win, handle, { queue: options.queue, workflowId, runId }, expected);
  } catch (error) {
    if (error instanceof Refusal) {
      if (error.code === 'rpc-deadline') return result('transport-uncertain', 'describe-deadline', workflowId, runId);
      if (error.code === 'history-malformed') return result('mismatch', error.code, workflowId, runId);
      return result('mismatch', error.code, workflowId, runId);
    }
    if (isNotFound(error)) return result('unknown', 'run-not-found', workflowId, runId);
    return result('transport-uncertain', 'read-failed', workflowId, runId);
  }
  try {
    const raw = await win.wait(() => handle.result());
    const outcome = parseResult(raw);
    if (outcome === null) return result('mismatch', 'result-malformed', workflowId, runId);
    return result(outcome.status === 'completed' ? 'completed' : 'denied', undefined, workflowId, runId, outcome);
  } catch (error) {
    if (error instanceof Refusal) return result('observation-timeout', error.code, workflowId, runId);
    const failed = failureClass(error);
    if (failed !== null) return result(failed.classification, failed.code, workflowId, runId);
    if (isNotFound(error)) return result('unknown', 'run-not-found', workflowId, runId);
    return result('transport-uncertain', 'result-failed', workflowId, runId);
  }
}

export type StartOutcome =
  | { readonly ok: true; readonly workflowId: string; readonly runId: string }
  | { readonly ok: false; readonly result: ExecutionResult };

/**
 * Start exactly once with the fixed 03 start policy and an explicit (possibly
 * proof-only malformed) argument. Never retries and never observes the result.
 */
export async function startRaw(
  client: ExecClient,
  workflowId: string,
  arg: unknown,
  options: ExecOptions,
): Promise<StartOutcome> {
  const resolved = resolveOptions(options);
  let started: ExecHandle & { readonly firstExecutionRunId: string };
  try {
    started = await scoped(client, resolved.rpcMs, resolved.graceMs, 'start-deadline', () =>
      client.workflow.start(WORKFLOW_TYPE, {
        workflowId,
        taskQueue: options.queue,
        args: [arg],
        workflowIdReusePolicy: 'REJECT_DUPLICATE',
        workflowIdConflictPolicy: 'FAIL',
        followRuns: false,
        workflowExecutionTimeout: WORKFLOW_EXECUTION_TIMEOUT,
        retry: { maximumAttempts: 1 },
      }),
    );
  } catch (error) {
    if (errorName(error) === 'WorkflowExecutionAlreadyStartedError') {
      return { ok: false, result: result('duplicate', 'already-started', workflowId) };
    }
    return {
      ok: false,
      result: result('ambiguous-start', error instanceof Refusal ? error.code : 'start-failed', workflowId),
    };
  }
  const runId = started.firstExecutionRunId;
  if (typeof runId !== 'string' || !isRunId(runId)) {
    return { ok: false, result: result('ambiguous-start', 'run-id-missing', workflowId) };
  }
  return { ok: true, workflowId, runId };
}

/** Verify and observe one explicit Run of a canonical mission. Never starts. */
export function observeExact(
  client: ExecClient,
  options: ExecOptions,
  workflowId: string,
  runId: string,
  expected: MissionV1,
): Promise<ExecutionResult> {
  return observe(new Window(client, resolveOptions(options)), client, options, workflowId, runId, expected);
}

/** Start exactly once with the caller UUID; never replaces the UUID or retries. */
export async function submit(
  client: ExecClient,
  uuid: string,
  input: string,
  options: ExecOptions,
): Promise<ExecutionResult> {
  let mission: MissionV1;
  try {
    mission = createMission(uuid, input);
  } catch {
    return result('refused', 'request-invalid');
  }
  const workflowId = missionWorkflowId(mission.missionId);
  options.record?.({ receipt: 'recorded', uuid, workflowId });
  const started = await startRaw(client, workflowId, mission, options);
  if (!started.ok) return started.result;
  options.record?.({ receipt: 'started', uuid, workflowId, runId: started.runId });
  return observe(new Window(client, resolveOptions(options)), client, options, workflowId, started.runId, mission);
}

/** Resolve the UUID to its current exact Run, then verify and observe it. Never starts. */
export async function reconcile(
  client: ExecClient,
  uuid: string,
  input: string,
  options: ExecOptions,
): Promise<ExecutionResult> {
  let mission: MissionV1;
  try {
    mission = createMission(uuid, input);
  } catch {
    return result('refused', 'request-invalid');
  }
  const workflowId = missionWorkflowId(mission.missionId);
  const win = new Window(client, resolveOptions(options));
  let runId: unknown;
  try {
    const description = rec(await win.rpc(() => client.workflow.getHandle(workflowId, undefined, { followRuns: false }).describe()));
    runId = description?.runId;
  } catch (error) {
    if (isNotFound(error)) return result('unknown', 'workflow-not-found', workflowId);
    return result('transport-uncertain', error instanceof Refusal ? error.code : 'describe-failed', workflowId);
  }
  if (typeof runId !== 'string' || !isRunId(runId)) return result('mismatch', 'run-id-invalid', workflowId);
  return observe(win, client, options, workflowId, runId, mission);
}

/** Exact lookup by UUID and Run ID with the same verification. Never starts. */
export async function get(
  client: ExecClient,
  uuid: string,
  runId: string,
  options: ExecOptions,
): Promise<ExecutionResult> {
  if (!isRunId(runId)) return result('refused', 'request-invalid');
  let workflowId: string;
  try {
    workflowId = missionWorkflowId(createMission(uuid, 'x').missionId);
  } catch {
    return result('refused', 'request-invalid');
  }
  return observe(new Window(client, resolveOptions(options)), client, options, workflowId, runId, null);
}

/** Bounded UTF-8 text from a stream. Rejects oversize and invalid UTF-8; never trims. */
export async function readBoundedText(source: AsyncIterable<Uint8Array | string>, maxBytes = MAX_STDIN_BYTES): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of source) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new Refusal('stdin-too-large');
    chunks.push(buffer);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new Refusal('stdin-invalid-utf8');
  }
}
