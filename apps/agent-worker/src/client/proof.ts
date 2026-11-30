/**
 * Trusted in-Pod proof client (WR-E1-06). Child side of the framed burst
 * protocol v1: UTF-8 newline-delimited JSON on stdin/stdout, strict frames,
 * one Temporal connection, five ordered starts each gated by a host confirm,
 * result consumption only after all five confirms. A separate fixed
 * `malformed-begin` mode submits one allowlisted malformed Workflow argument. A
 * third read-only `history-begin` mode returns the exact-run history of one
 * already-acknowledged mission as replay-compatible proto-JSON (no start, no
 * retry, bounded by the frame size; oversized history refuses, never truncates).
 * stderr carries one bounded static failure code only. No server cancel or
 * terminate, no retry, no arbitrary arguments, no daemon control.
 */
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { missionWorkflowId, type MissionV1 } from '@offscreen/agent-core';
import { defaultPayloadConverter } from '@temporalio/common';
import { historyToJSON } from '@temporalio/common/lib/proto-utils.js';
import { verifyBundle, verifyNamespace } from '../admission.js';
import { parseConfig, type AgentConfig } from '../config.js';
import { classify, Refusal } from '../diagnostics.js';
import { DEFINITION_ID, parseMission, parseResult } from '../workloads/storyteller/profile.js';
import { connectNative, type ConnectedClient } from './main.js';
import { isRunId, observeExact, startRaw, WORKFLOW_TYPE, type ExecClient, type ExecOptions } from './execution.js';

export const PROTOCOL_VERSION = 1;
export const MAX_FRAME_BYTES = 128 * 1024;
export const MAX_FRAMES = 16;
export const BURST_SIZE = 5;
export const CONFIRM_MS = 5000;
export const TOTAL_MS = 80_000;
export const FIRST_FRAME_MS = 30_000;
export const CLOSE_MS = 5000;
/** Fixed proof-only malformed cases. No other case or argument is reachable. */
export const MALFORMED_CASES = Object.freeze(['max-steps-2', 'tools-nonempty'] as const);
export type MalformedCase = (typeof MALFORMED_CASES)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MALFORMED_INPUT = 'synthetic malformed proof';
const ACTIVITY_SCHEDULED = 10;
const ACTIVITY_SCHEDULED_NAME = 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED';

export type Frame = Readonly<Record<string, unknown>>;

// ---------------------------------------------------------------- strict JSON

/** JSON parser that refuses duplicate object keys (JSON.parse silently keeps the last). */
export function parseStrictJson(text: string): unknown {
  let i = 0;
  const fail = (): never => {
    throw new Refusal('frame-malformed');
  };
  const ws = (): void => {
    while (i < text.length && (text[i] === ' ' || text[i] === '\t' || text[i] === '\r' || text[i] === '\n')) i += 1;
  };
  const str = (): string => {
    const start = i;
    i += 1;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    if (i >= text.length) fail();
    i += 1;
    try {
      return JSON.parse(text.slice(start, i)) as string;
    } catch {
      return fail();
    }
  };
  const value = (depth: number): unknown => {
    if (depth > 8) fail();
    ws();
    const c = text[i];
    if (c === '{') {
      i += 1;
      const out: Record<string, unknown> = {};
      const seen = new Set<string>();
      ws();
      if (text[i] === '}') {
        i += 1;
        return out;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        const key = str();
        if (seen.has(key)) fail();
        seen.add(key);
        ws();
        if (text[i] !== ':') fail();
        i += 1;
        Object.defineProperty(out, key, { value: value(depth + 1), enumerable: true, writable: true, configurable: true });
        ws();
        if (text[i] === ',') {
          i += 1;
          continue;
        }
        if (text[i] === '}') {
          i += 1;
          return out;
        }
        fail();
      }
    }
    if (c === '[') {
      i += 1;
      const out: unknown[] = [];
      ws();
      if (text[i] === ']') {
        i += 1;
        return out;
      }
      for (;;) {
        out.push(value(depth + 1));
        ws();
        if (text[i] === ',') {
          i += 1;
          continue;
        }
        if (text[i] === ']') {
          i += 1;
          return out;
        }
        fail();
      }
    }
    if (c === '"') return str();
    const m = /^(?:-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|true|false|null)/.exec(text.slice(i, i + 40));
    if (m === null) return fail();
    i += m[0].length;
    return JSON.parse(m[0]) as unknown;
  };
  const result = value(0);
  ws();
  if (i !== text.length) fail();
  return result;
}

// ------------------------------------------------------------------ framing

/** Line reader with frame size and count limits; a partial trailing line is truncation. */
export class FrameReader {
  private readonly iterator: AsyncIterator<Uint8Array | string>;
  private buffer = Buffer.alloc(0);
  private pending: Promise<IteratorResult<Uint8Array | string>> | undefined;
  private eof = false;
  private count = 0;

  constructor(
    source: AsyncIterable<Uint8Array | string>,
    private readonly maxFrames = MAX_FRAMES,
  ) {
    this.iterator = source[Symbol.asyncIterator]();
  }

  /** True when unread bytes remain (an extra or partial frame). */
  get leftover(): boolean {
    return this.buffer.length > 0;
  }

  private takeLine(): string | null {
    const nl = this.buffer.indexOf(0x0a);
    if (nl < 0) {
      if (this.buffer.length > MAX_FRAME_BYTES) throw new Refusal('frame-too-large');
      return null;
    }
    if (nl > MAX_FRAME_BYTES) throw new Refusal('frame-too-large');
    const line = this.buffer.subarray(0, nl);
    this.buffer = this.buffer.subarray(nl + 1);
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(line);
    } catch {
      throw new Refusal('frame-malformed');
    }
  }

  private async fill(ms: number): Promise<void> {
    if (this.eof) return;
    this.pending ??= this.iterator.next();
    let timer: NodeJS.Timeout | undefined;
    const expiry = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), ms);
    });
    try {
      const got = await Promise.race([this.pending, expiry]);
      if (got === 'timeout') throw new Refusal('frame-timeout');
      this.pending = undefined;
      if (got.done === true) {
        this.eof = true;
        return;
      }
      const chunk = typeof got.value === 'string' ? Buffer.from(got.value, 'utf8') : Buffer.from(got.value);
      this.buffer = Buffer.concat([this.buffer, chunk]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /** Next frame: a plain object with v:1, canonical runId string and kind string. */
  async next(ms: number): Promise<Frame> {
    for (;;) {
      const line = this.takeLine();
      if (line !== null) {
        this.count += 1;
        if (this.count > this.maxFrames) throw new Refusal('frame-count');
        const parsed = parseStrictJson(line);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Refusal('frame-malformed');
        const frame = parsed as Frame;
        if (frame.v !== PROTOCOL_VERSION || typeof frame.kind !== 'string' || typeof frame.runId !== 'string') {
          throw new Refusal('frame-malformed');
        }
        return frame;
      }
      if (this.eof) throw new Refusal(this.buffer.length > 0 ? 'frame-truncated' : 'stdin-eof');
      await this.fill(ms);
    }
  }

  /** Never resolves; rejects if any extra frame (or partial data) arrives. EOF is benign. */
  async watchExtra(): Promise<never> {
    for (;;) {
      if (this.buffer.length > 0) throw new Refusal('frame-extra');
      if (this.eof) return new Promise<never>(() => undefined);
      this.pending ??= this.iterator.next();
      const got = await this.pending;
      this.pending = undefined;
      if (got.done === true) {
        this.eof = true;
        continue;
      }
      const chunk = typeof got.value === 'string' ? Buffer.from(got.value, 'utf8') : Buffer.from(got.value);
      if (chunk.length > 0) this.buffer = Buffer.concat([this.buffer, chunk]);
    }
  }
}

class FrameWriter {
  private count = 0;
  constructor(
    private readonly write: (text: string) => void,
    private readonly runId: string,
  ) {}
  send(kind: string, fields: Record<string, unknown> = {}): void {
    this.count += 1;
    if (this.count > MAX_FRAMES) throw new Refusal('frame-count');
    const line = `${JSON.stringify({ v: PROTOCOL_VERSION, runId: this.runId, kind, ...fields })}\n`;
    if (Buffer.byteLength(line) > MAX_FRAME_BYTES) throw new Refusal('frame-too-large');
    this.write(line);
  }
}

function exactKeys(frame: Frame, keys: readonly string[]): boolean {
  const own = Object.keys(frame);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(frame, key));
}

// ------------------------------------------------------------------ session

export interface ProofIo {
  readonly stdin: AsyncIterable<Uint8Array | string>;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

export interface ProofDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  connect(config: AgentConfig): Promise<ConnectedClient>;
  /** Defaults to admission.verifyBundle against this module's dist directory. */
  verifyBundle?(config: AgentConfig): Promise<unknown>;
  readonly rpcMs?: number;
  readonly windowMs?: number;
  readonly graceMs?: number;
  readonly confirmMs?: number;
  readonly totalMs?: number;
  readonly firstFrameMs?: number;
  readonly closeMs?: number;
  /**
   * Child-enforced history-only identity (argv `--history-only <missionId> <temporalRunId>`).
   * When set, the first frame must be the exact matching `history-begin`; anything else
   * refuses before config, bundle verification, connection or any start.
   */
  readonly historyOnly?: HistoryOnlyIdentity;
}

export interface HistoryOnlyIdentity {
  readonly missionId: string;
  readonly temporalRunId: string;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Fixed argv grammar: exactly `--history-only <missionId> <temporalRunId>` or no arguments. */
export function parseProofArgv(args: readonly string[]): HistoryOnlyIdentity | undefined {
  if (args.length === 0) return undefined;
  const [flag, missionId, temporalRunId] = args;
  if (
    args.length !== 3 ||
    flag !== '--history-only' ||
    typeof missionId !== 'string' ||
    !UUID_V4.test(missionId) ||
    typeof temporalRunId !== 'string' ||
    !UUID_V4.test(temporalRunId) ||
    !isRunId(temporalRunId)
  ) {
    throw new Refusal('usage');
  }
  return { missionId, temporalRunId };
}

function defaultDistDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

function rec(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function validateBegin(frame: Frame): MissionV1[] {
  if (!exactKeys(frame, ['v', 'runId', 'kind', 'missions']) || !UUID.test(frame.runId as string)) {
    throw new Refusal('begin-invalid');
  }
  const raw = frame.missions;
  if (!Array.isArray(raw) || raw.length !== BURST_SIZE) throw new Refusal('begin-invalid');
  const missions: MissionV1[] = [];
  const ids = new Set<string>();
  for (const item of raw) {
    const mission = parseMission(item);
    if (mission === null || !isDeepStrictEqual(mission, item)) throw new Refusal('mission-invalid');
    if (ids.has(mission.missionId)) throw new Refusal('mission-duplicate');
    ids.add(mission.missionId);
    missions.push(mission);
  }
  return missions;
}

function malformedArgument(caseId: MalformedCase, missionId: string): Record<string, unknown> {
  return {
    version: 1,
    missionId,
    definitionId: DEFINITION_ID,
    definitionVersion: 1,
    input: MALFORMED_INPUT,
    requestedTools: caseId === 'tools-nonempty' ? ['echo'] : [],
    maxSteps: caseId === 'max-steps-2' ? 2 : 1,
  };
}

function validateMalformedBegin(frame: Frame): { caseId: MalformedCase; missionId: string } {
  if (!exactKeys(frame, ['v', 'runId', 'kind', 'caseId', 'missionId']) || !UUID.test(frame.runId as string)) {
    throw new Refusal('begin-invalid');
  }
  const { caseId, missionId } = frame;
  if (typeof caseId !== 'string' || !(MALFORMED_CASES as readonly string[]).includes(caseId)) {
    throw new Refusal('malformed-case-refused');
  }
  if (typeof missionId !== 'string' || parseMission({ ...malformedArgument('max-steps-2', missionId), maxSteps: 1 }) === null) {
    throw new Refusal('mission-invalid');
  }
  return { caseId: caseId as MalformedCase, missionId };
}

function validateHistoryBegin(frame: Frame): { missionId: string; temporalRunId: string } {
  if (!exactKeys(frame, ['v', 'runId', 'kind', 'missionId', 'temporalRunId']) || !UUID.test(frame.runId as string)) {
    throw new Refusal('begin-invalid');
  }
  const { missionId, temporalRunId } = frame;
  if (typeof missionId !== 'string' || !UUID.test(missionId)) throw new Refusal('mission-invalid');
  if (typeof temporalRunId !== 'string' || !isRunId(temporalRunId)) throw new Refusal('run-id-invalid');
  return { missionId, temporalRunId };
}

/** Exact-run history as proto-JSON; the describe must match the exact identity first. */
async function readExactHistory(
  client: ExecClient,
  options: { queue: string; rpcMs: number },
  workflowId: string,
  runId: string,
): Promise<{ json: string; events: number }> {
  const handle = client.workflow.getHandle(workflowId, runId, { followRuns: false });
  const description = rec(await bounded(client, options.rpcMs, 'rpc-deadline', () => handle.describe()));
  if (
    description === null ||
    description.workflowId !== workflowId ||
    description.runId !== runId ||
    description.type !== WORKFLOW_TYPE ||
    description.taskQueue !== options.queue
  ) {
    throw new Refusal('mismatch-describe');
  }
  const history = await bounded(client, options.rpcMs, 'rpc-deadline', () => handle.fetchHistory());
  const events = rec(history)?.events;
  if (!Array.isArray(events) || events.length === 0) throw new Refusal('history-malformed');
  let json: string;
  try {
    json = historyToJSON(history as never);
  } catch {
    throw new Refusal('history-malformed');
  }
  return { json, events: events.length };
}

function isActivityScheduled(event: unknown): boolean {
  const type = rec(event)?.eventType;
  return type === ACTIVITY_SCHEDULED || type === ACTIVITY_SCHEDULED_NAME;
}

/** Bounded call: connection deadline plus local timer; never leaves the caller waiting. */
async function bounded<T>(client: ExecClient, ms: number, code: string, fn: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Refusal(code)), ms);
  });
  const call = client.connection.withDeadline(Date.now() + ms, fn);
  call.catch(() => undefined);
  try {
    return await Promise.race([call, expiry]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

interface MalformedFacts {
  readonly classification: string;
  readonly code: string | null;
  readonly steps: number | null;
  readonly toolCalls: number | null;
  readonly activitySchedules: number;
  readonly historyEvents: number;
}

async function observeMalformed(
  client: ExecClient,
  options: { queue: string; rpcMs: number; windowMs: number },
  workflowId: string,
  runId: string,
  argument: unknown,
): Promise<MalformedFacts> {
  const handle = client.workflow.getHandle(workflowId, runId, { followRuns: false });
  const description = rec(await bounded(client, options.rpcMs, 'rpc-deadline', () => handle.describe()));
  if (
    description === null ||
    description.workflowId !== workflowId ||
    description.runId !== runId ||
    description.type !== WORKFLOW_TYPE ||
    description.taskQueue !== options.queue
  ) {
    throw new Refusal('mismatch-describe');
  }
  const events = rec(await bounded(client, options.rpcMs, 'rpc-deadline', () => handle.fetchHistory()))?.events;
  if (!Array.isArray(events) || events.length === 0) throw new Refusal('history-malformed');
  const attributes = rec(rec(events[0])?.workflowExecutionStartedEventAttributes);
  const payloads = rec(attributes?.input)?.payloads;
  if (attributes === null || rec(attributes.workflowType)?.name !== WORKFLOW_TYPE) throw new Refusal('mismatch-type');
  if (rec(attributes.taskQueue)?.name !== options.queue) throw new Refusal('mismatch-queue');
  if (!Array.isArray(payloads) || payloads.length !== 1) throw new Refusal('mismatch-payload');
  let decoded: unknown;
  try {
    decoded = defaultPayloadConverter.fromPayload(payloads[0] as never);
  } catch {
    throw new Refusal('mismatch-payload');
  }
  if (!isDeepStrictEqual(decoded, argument)) throw new Refusal('mismatch-request');
  let classification = 'unknown';
  let code: string | null = null;
  let steps: number | null = null;
  let toolCalls: number | null = null;
  try {
    const raw = await bounded(client, options.windowMs, 'observation-deadline', () => handle.result());
    const outcome = parseResult(raw);
    if (outcome === null) {
      classification = 'mismatch';
    } else {
      classification = outcome.status;
      steps = outcome.steps;
      toolCalls = outcome.toolCalls;
      code = outcome.status === 'denied' ? outcome.code : null;
    }
  } catch (error) {
    if (error instanceof Refusal) classification = 'observation-timeout';
    else classification = rec(error)?.name === 'WorkflowFailedError' ? 'workflow-failed' : 'transport-uncertain';
  }
  // History after the terminal result so the schedule count is complete.
  const finalEvents = rec(await bounded(client, options.rpcMs, 'rpc-deadline', () => handle.fetchHistory()))?.events;
  if (!Array.isArray(finalEvents)) throw new Refusal('history-malformed');
  return {
    classification,
    code,
    steps,
    toolCalls,
    activitySchedules: finalEvents.filter(isActivityScheduled).length,
    historyEvents: finalEvents.length,
  };
}

/** Exit code 0 only after a complete, valid protocol run. Failure code goes to stderr. */
export async function runProofSession(io: ProofIo, deps: ProofDeps): Promise<number> {
  const reader = new FrameReader(io.stdin);
  const confirmMs = deps.confirmMs ?? CONFIRM_MS;
  let connected: ConnectedClient | undefined;
  let finished = false;
  let deadlineTimer: NodeJS.Timeout | undefined;
  let deadline: Promise<never> = new Promise<never>(() => undefined);
  const guard = <T>(promise: Promise<T>): Promise<T> => Promise.race([promise, deadline]);
  let code = 0;
  try {
    const first = await reader.next(deps.firstFrameMs ?? FIRST_FRAME_MS);
    deadline = new Promise<never>((_, reject) => {
      deadlineTimer = setTimeout(() => reject(new Refusal('session-deadline')), deps.totalMs ?? TOTAL_MS);
    });
    deadline.catch(() => undefined);
    const writer = new FrameWriter(io.stdout, first.runId as string);
    let missions: MissionV1[] = [];
    let malformed: { caseId: MalformedCase; missionId: string } | undefined;
    let history: { missionId: string; temporalRunId: string } | undefined;
    if (first.kind === 'begin') missions = validateBegin(first);
    else if (first.kind === 'malformed-begin') malformed = validateMalformedBegin(first);
    else if (first.kind === 'history-begin') history = validateHistoryBegin(first);
    else throw new Refusal('frame-unexpected');
    if (deps.historyOnly !== undefined) {
      if (history === undefined) throw new Refusal('history-only-refused');
      if (history.missionId !== deps.historyOnly.missionId || history.temporalRunId !== deps.historyOnly.temporalRunId) {
        throw new Refusal('history-only-mismatch');
      }
    }

    const config = parseConfig(deps.env);
    await guard(deps.verifyBundle === undefined ? verifyBundle(config, defaultDistDir()) : deps.verifyBundle(config));
    const pending = deps.connect(config);
    pending.then(
      (late) => {
        if (finished && connected === undefined) void late.close().catch(() => undefined);
      },
      () => undefined,
    );
    connected = await guard(pending);
    const client = connected.client;
    await guard(verifyNamespace(client, config));
    const execOptions: ExecOptions = {
      queue: config.queue,
      ...(deps.rpcMs === undefined ? {} : { rpcMs: deps.rpcMs }),
      ...(deps.windowMs === undefined ? {} : { windowMs: deps.windowMs }),
      ...(deps.graceMs === undefined ? {} : { graceMs: deps.graceMs }),
    };

    const runIds = new Set<string>();
    /** Ack the native run, then require the exact matching confirm before anything else. */
    const ackAndConfirm = async (seq: number, missionId: string, temporalRunId: string): Promise<void> => {
      if (!isRunId(temporalRunId) || runIds.has(temporalRunId)) throw new Refusal('run-id-invalid');
      runIds.add(temporalRunId);
      writer.send('ack', { seq, missionId, temporalRunId });
      const confirm = await guard(reader.next(confirmMs));
      if (
        confirm.kind !== 'confirm' ||
        confirm.runId !== first.runId ||
        !exactKeys(confirm, ['v', 'runId', 'kind', 'seq', 'missionId', 'temporalRunId']) ||
        confirm.seq !== seq ||
        confirm.missionId !== missionId ||
        confirm.temporalRunId !== temporalRunId
      ) {
        throw new Refusal('confirm-mismatch');
      }
    };

    if (history !== undefined) {
      // Read-only: no start, no ack/confirm. Exactly one history frame, then end.
      const workflowId = missionWorkflowId(history.missionId);
      const read = await guard(
        readExactHistory(client as unknown as ExecClient, { queue: config.queue, rpcMs: deps.rpcMs ?? 5000 }, workflowId, history.temporalRunId),
      );
      writer.send('history-result', {
        missionId: history.missionId,
        temporalRunId: history.temporalRunId,
        historyEvents: read.events,
        historyJson: read.json,
      });
      writer.send('end');
    } else if (malformed !== undefined) {
      const argument = malformedArgument(malformed.caseId, malformed.missionId);
      const workflowId = missionWorkflowId(malformed.missionId);
      const started = await guard(startRaw(client, workflowId, argument, execOptions));
      if (!started.ok) throw new Refusal(`start-${started.result.classification}`);
      await ackAndConfirm(1, malformed.missionId, started.runId);
      const extra = reader.watchExtra();
      extra.catch(() => undefined);
      const facts = await guard(
        Promise.race([
          observeMalformed(
            client as unknown as ExecClient,
            { queue: config.queue, rpcMs: deps.rpcMs ?? 5000, windowMs: deps.windowMs ?? 30_000 },
            workflowId,
            started.runId,
            argument,
          ),
          extra,
        ]),
      );
      if (reader.leftover) throw new Refusal('frame-extra');
      writer.send('malformed-result', {
        caseId: malformed.caseId,
        missionId: malformed.missionId,
        temporalRunId: started.runId,
        ...facts,
      });
      writer.send('end');
    } else {
      const started: { mission: MissionV1; workflowId: string; runId: string }[] = [];
      for (let index = 0; index < BURST_SIZE; index += 1) {
        const mission = missions[index] as MissionV1;
        const workflowId = missionWorkflowId(mission.missionId);
        const result = await guard(startRaw(client, workflowId, mission, execOptions));
        if (!result.ok) throw new Refusal(`start-${result.result.classification}`);
        await ackAndConfirm(index + 1, mission.missionId, result.runId);
        started.push({ mission, workflowId, runId: result.runId });
      }
      // All five confirmed: only now may any result or history call happen.
      const extra = reader.watchExtra();
      extra.catch(() => undefined);
      const results = await guard(
        Promise.race([
          Promise.all(started.map((s) => observeExact(client as unknown as ExecClient, execOptions, s.workflowId, s.runId, s.mission))),
          extra,
        ]),
      );
      if (reader.leftover) throw new Refusal('frame-extra');
      results.forEach((result, index) => {
        const s = started[index] as (typeof started)[number];
        writer.send('outcome', {
          seq: index + 1,
          missionId: s.mission.missionId,
          temporalRunId: s.runId,
          classification: result.classification,
        });
      });
      writer.send('end');
    }
  } catch (error) {
    code = 1;
    try {
      io.stderr(`${JSON.stringify({ proof: 'failed', code: classify(error, 'proof-error') })}\n`);
    } catch {
      // stderr failure never changes the exit decision.
    }
  } finally {
    finished = true;
    if (deadlineTimer !== undefined) clearTimeout(deadlineTimer);
    if (connected !== undefined) {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          connected.close(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Refusal('close-timeout')), deps.closeMs ?? CLOSE_MS);
          }),
        ]);
      } catch {
        code = 1;
        try {
          io.stderr(`${JSON.stringify({ proof: 'failed', code: 'cleanup-failed' })}\n`);
        } catch {
          // ignored
        }
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }
  }
  return code;
}

const entry = process.argv[1];
if (entry !== undefined && realpathSync(entry) === fileURLToPath(import.meta.url)) {
  let historyOnly: HistoryOnlyIdentity | undefined;
  try {
    historyOnly = parseProofArgv(process.argv.slice(2));
  } catch {
    process.stderr.write(`${JSON.stringify({ proof: 'failed', code: 'usage' })}\n`);
    process.exit(2);
  }
  runProofSession(
    {
      stdin: process.stdin,
      stdout: (text) => void process.stdout.write(text),
      stderr: (text) => void process.stderr.write(text),
    },
    { env: process.env, connect: connectNative, ...(historyOnly === undefined ? {} : { historyOnly }) },
  ).then(
    (code) => {
      // Flush stdout before exiting.
      process.stdout.write('', () => process.exit(code));
    },
    () => process.exit(1),
  );
}
