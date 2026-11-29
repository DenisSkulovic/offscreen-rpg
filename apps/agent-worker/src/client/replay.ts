/**
 * Isolated replay helper (WR-E1-06). Reads one exact history JSON from stdin,
 * verifies the frozen app bundle bytes against dist/bundle-receipt.json, and
 * replays with the app's real AiSdkPlugin through Worker.runReplayHistory under
 * the actual history Workflow ID. A synthetic observation sink counts physical
 * model invocations; any nonzero count fails. No network, no Temporal server,
 * no production model effect. One JSON result line on stdout; nonzero exit on
 * failure; bounded 60s self-deadline.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { missionWorkflowId } from '@offscreen/agent-core';
import { defaultPayloadConverter } from '@temporalio/common';
import { Worker, type ReplayWorkerOptions } from '@temporalio/worker';
import { classify, Refusal } from '../diagnostics.js';
import { createSyntheticPlugin, type SyntheticObserver } from '../models/synthetic.js';
import { parseMission } from '../workloads/storyteller/profile.js';
import { WORKFLOW_TYPE } from './execution.js';
import { TASK_QUEUE } from '../config.js';

export const MAX_HISTORY_BYTES = 8 * 1024 * 1024;
export const REPLAY_DEADLINE_MS = 60_000;
const STARTED = 1;
const STARTED_NAME = 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED';
const SHA256 = /^[0-9a-f]{64}$/;

export type ReplayResult =
  | {
      readonly ok: true;
      readonly workflowId: string;
      readonly bundleSha256: string;
      readonly physicalInvocations: 0;
      readonly historyEvents: number;
    }
  | { readonly ok: false; readonly code: string };

export interface ReplayDeps {
  readonly stdin: AsyncIterable<Uint8Array | string>;
  readonly distDir: string;
  /** Optional exact bundle SHA the caller expects (the admitted image's receipt). */
  readonly expectBundleSha256?: string;
  readonly readFile?: (file: string) => Promise<Uint8Array>;
  readonly createPlugin?: (observe: SyntheticObserver) => NonNullable<ReplayWorkerOptions['plugins']>[number];
  readonly replay?: (options: ReplayWorkerOptions, history: unknown, workflowId: string) => Promise<void>;
  readonly deadlineMs?: number;
}

function rec(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

async function readBounded(source: AsyncIterable<Uint8Array | string>): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of source) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_HISTORY_BYTES) throw new Refusal('history-too-large');
    chunks.push(buffer);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new Refusal('history-invalid-utf8');
  }
}

function bytesOf(value: unknown): Uint8Array | undefined {
  if (value instanceof Uint8Array) return value;
  if (typeof value === 'string') return Buffer.from(value, 'base64');
  return undefined;
}

/** Payload from either live (Uint8Array) or proto-JSON (base64 string) history form. */
function decodePayload(payload: unknown): unknown {
  const p = rec(payload);
  const metadata = rec(p?.metadata);
  if (p === null || metadata === null) throw new Refusal('history-malformed');
  const fixed: Record<string, Uint8Array> = {};
  for (const [key, value] of Object.entries(metadata)) {
    const bytes = bytesOf(value);
    if (bytes === undefined) throw new Refusal('history-malformed');
    fixed[key] = bytes;
  }
  const data = bytesOf(p.data);
  if (data === undefined) throw new Refusal('history-malformed');
  try {
    return defaultPayloadConverter.fromPayload({ metadata: fixed, data } as never);
  } catch {
    throw new Refusal('history-malformed');
  }
}

/** Workflow ID the history was actually produced under, derived from its started event. */
export function historyWorkflowId(history: unknown): string {
  const events = rec(history)?.events;
  if (!Array.isArray(events) || events.length === 0) throw new Refusal('history-malformed');
  const first = rec(events[0]);
  if (first?.eventType !== STARTED && first?.eventType !== STARTED_NAME) throw new Refusal('history-malformed');
  const attributes = rec(first.workflowExecutionStartedEventAttributes);
  if (attributes === null) throw new Refusal('history-malformed');
  if (rec(attributes.workflowType)?.name !== WORKFLOW_TYPE) throw new Refusal('mismatch-type');
  if (rec(attributes.taskQueue)?.name !== TASK_QUEUE) throw new Refusal('mismatch-queue');
  const payloads = rec(attributes.input)?.payloads;
  if (!Array.isArray(payloads) || payloads.length !== 1) throw new Refusal('mismatch-payload');
  const mission = parseMission(decodePayload(payloads[0]));
  if (mission === null) throw new Refusal('mismatch-profile');
  return missionWorkflowId(mission.missionId);
}

async function verifyFrozenBundle(
  distDir: string,
  expected: string | undefined,
  read: (file: string) => Promise<Uint8Array>,
): Promise<{ code: string; sha256: string }> {
  let bytes: Uint8Array;
  let receipt: Record<string, unknown> | null;
  try {
    bytes = await read(path.join(distDir, 'workflow-bundle.js'));
    const receiptBytes = await read(path.join(distDir, 'bundle-receipt.json'));
    if (receiptBytes.length > 65536) throw new Error('size');
    receipt = rec(JSON.parse(Buffer.from(receiptBytes).toString('utf8')));
  } catch {
    throw new Refusal('bundle-unreadable');
  }
  if (receipt === null || receipt.format !== 1) throw new Refusal('bundle-receipt-invalid');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (receipt.bundleSha256 !== sha256 || receipt.bundleBytes !== bytes.length) throw new Refusal('bundle-hash-mismatch');
  if (expected !== undefined && (!SHA256.test(expected) || expected !== sha256)) throw new Refusal('bundle-hash-mismatch');
  return { code: Buffer.from(bytes).toString('utf8'), sha256 };
}

/** Never throws; returns a typed result. */
export async function runReplay(deps: ReplayDeps): Promise<ReplayResult> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Refusal('replay-deadline')), deps.deadlineMs ?? REPLAY_DEADLINE_MS);
  });
  deadline.catch(() => undefined);
  const work = (async (): Promise<ReplayResult> => {
    const text = await readBounded(deps.stdin);
    let history: unknown;
    try {
      history = JSON.parse(text);
    } catch {
      throw new Refusal('history-malformed');
    }
    const workflowId = historyWorkflowId(history);
    const bundle = await verifyFrozenBundle(deps.distDir, deps.expectBundleSha256, deps.readFile ?? readFile);
    let physical = 0;
    const observe: SyntheticObserver = () => {
      physical += 1;
    };
    const plugin = (deps.createPlugin ?? createSyntheticPlugin)(observe);
    const options: ReplayWorkerOptions = {
      workflowBundle: { code: bundle.code },
      plugins: [plugin],
      workflowThreadPoolSize: 1,
      reuseV8Context: true,
    };
    const replay =
      deps.replay ?? ((o: ReplayWorkerOptions, h: unknown, id: string) => Worker.runReplayHistory(o, h, id));
    await replay(options, history, workflowId);
    if (physical !== 0) throw new Refusal('physical-invocation');
    const events = rec(history)?.events;
    return {
      ok: true,
      workflowId,
      bundleSha256: bundle.sha256,
      physicalInvocations: 0,
      historyEvents: Array.isArray(events) ? events.length : 0,
    };
  })();
  work.catch(() => undefined);
  try {
    return await Promise.race([work, deadline]);
  } catch (error) {
    return { ok: false, code: classify(error, 'replay-failed') };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const entry = process.argv[1];
if (entry !== undefined && realpathSync(entry) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const expect = args.length === 2 && args[0] === '--expect-bundle-sha256' ? args[1] : undefined;
  if (args.length !== 0 && expect === undefined) {
    process.stdout.write(`${JSON.stringify({ ok: false, code: 'usage' })}\n`);
    process.exit(2);
  }
  runReplay({
    stdin: process.stdin,
    distDir: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    ...(expect === undefined ? {} : { expectBundleSha256: expect }),
  }).then(
    (result) => {
      process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(result.ok ? 0 : 1));
    },
    () => process.exit(1),
  );
}
