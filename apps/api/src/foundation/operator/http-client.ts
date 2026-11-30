/**
 * Fixed operator helper executed inside the API pod
 * (`node /app/apps/api/dist/src/foundation/operator/http-client.js`).
 *
 * Reads exactly one bounded newline-terminated JSON frame from stdin, performs
 * the framed private developer-mission calls against 127.0.0.1:3004 with the
 * native http client (no redirect/proxy/credentials/retry/remote cancel) and
 * prints exactly one bounded JSON line per item: `{opId, reply}` where reply is
 * a validated `{status, body}` or a static `{uncertain: code}`. Raw errors,
 * input and response text are never printed. A rejected frame prints nothing
 * and exits 2 (the owner treats missing output as unknown).
 */
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import {
  COMPLETED_TEXT,
  WIRE_ERROR_STATUS,
  isMissionId,
  isRunId,
  parseSubmitBody,
  projectMissionReply,
  type WireErrorCode,
} from '../developer-missions/wire.js';

export const FRAME_LIMIT = 65536;
export const ITEM_RESPONSE_CAP = 4096;
export const TOTAL_RESPONSE_CAP = 16384;
export const ITEM_DEADLINE_MS = 18000;
export const STDIN_DEADLINE_MS = 5000;
export const TARGET_HOST = '127.0.0.1'; // = lifecycle LISTEN_HOST
export const TARGET_PORT = 3004; // = lifecycle LISTEN_PORT

export type Verb = 'submit' | 'reconcile' | 'get';
export type UncertainCode = 'transport-failed' | 'deadline' | 'response-too-large' | 'response-invalid';

export interface OperatorItem {
  readonly opId: string;
  readonly verb: Verb;
  readonly missionId: string;
  readonly runId?: string;
  readonly input?: string;
}

export type ItemReply =
  | { readonly status: number; readonly body: Readonly<Record<string, unknown>> }
  | { readonly uncertain: UncertainCode };

export interface OperatorHelperDeps {
  readonly stdin: AsyncIterable<Uint8Array | string>;
  readonly stdout: { write(line: string): unknown };
  /** Injectable native http port (defaults to node:http `request`). */
  readonly httpRequest?: typeof http.request;
  readonly itemDeadlineMs?: number;
  readonly stdinDeadlineMs?: number;
}

const OP_ID = /^[A-Za-z0-9._-]{1,64}$/;

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((k) => Object.hasOwn(value, k));
}

// ---- frame ---------------------------------------------------------------

async function readFrameBytes(stdin: AsyncIterable<Uint8Array | string>, deadlineMs: number): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), deadlineMs);
  });
  const read = (async (): Promise<Uint8Array | null> => {
    for await (const chunk of stdin) {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      total += bytes.length;
      if (total > FRAME_LIMIT) return null;
      chunks.push(bytes);
    }
    const all = Buffer.concat(chunks);
    // exactly one newline, and it is the final byte (no trailing frame or bytes)
    if (all.length < 2 || all[all.length - 1] !== 0x0a || all.indexOf(0x0a) !== all.length - 1) return null;
    return all.subarray(0, all.length - 1);
  })();
  try {
    return await Promise.race([read, timeout]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseItem(raw: unknown): OperatorItem | null {
  if (!isPlain(raw)) return null;
  const { opId, verb, missionId } = raw;
  if (typeof opId !== 'string' || !OP_ID.test(opId) || !isMissionId(missionId)) return null;
  if (verb === 'submit' || verb === 'reconcile') {
    if (!exactKeys(raw, ['opId', 'verb', 'missionId', 'input'])) return null;
    const body = parseSubmitBody({ input: raw.input });
    return body ? { opId, verb, missionId, input: body.input } : null;
  }
  if (verb === 'get') {
    if (!exactKeys(raw, ['opId', 'verb', 'missionId', 'runId'])) return null;
    return isRunId(raw.runId) ? { opId, verb, missionId, runId: raw.runId } : null;
  }
  return null;
}

/** Pure frame validation; null on any violation. Exported for T04. */
export function parseFrame(bytes: Uint8Array): readonly OperatorItem[] | null {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlain(raw) || !exactKeys(raw, ['v', 'items']) || raw.v !== 1 || !Array.isArray(raw.items)) return null;
  if (raw.items.length < 1 || raw.items.length > 2) return null;
  const items: OperatorItem[] = [];
  for (const entry of raw.items) {
    const item = parseItem(entry);
    if (!item) return null;
    items.push(item);
  }
  if (items.length === 2) {
    const [a, b] = items as [OperatorItem, OperatorItem];
    if (a.verb !== 'submit' || b.verb !== 'submit' || a.missionId === b.missionId || a.opId === b.opId) return null;
  }
  return items;
}

// ---- response validation -------------------------------------------------

function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && jsonEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

const GATE_CODES: readonly WireErrorCode[] = ['invalid-request', 'body-too-large', 'unsupported-media', 'admission-busy'];
const ALLOWED_ERRORS: Readonly<Record<Verb, readonly WireErrorCode[]>> = {
  submit: [...GATE_CODES, 'not-ready', 'already-started', 'start-uncertain'],
  reconcile: [...GATE_CODES, 'execution-mismatch', 'execution-unknown', 'observation-unavailable'],
  get: [...GATE_CODES, 'execution-mismatch', 'execution-unknown', 'observation-unavailable'],
};

/** Validate exact status/body schema and ID agreement; null when not exactly the contract. */
export function validateResponse(item: OperatorItem, status: number, body: unknown): ItemReply | null {
  if (!isPlain(body)) return null;
  if (status !== 200 && status !== 202) {
    if (!exactKeys(body, ['code'])) return null;
    const code = body.code;
    if (typeof code !== 'string' || !Object.hasOwn(WIRE_ERROR_STATUS, code)) return null;
    if (!ALLOWED_ERRORS[item.verb].includes(code as WireErrorCode)) return null;
    return WIRE_ERROR_STATUS[code as WireErrorCode] === status ? { status, body: { code } } : null;
  }
  const { missionId, workflowId, runId, state } = body;
  if (missionId !== item.missionId || workflowId !== `agent-core-e1-${item.missionId}` || !isRunId(runId)) return null;
  if (item.verb === 'get' && runId !== item.runId) return null;
  // Rebuild the typed reply the server projected from, and require exact equality with the projection.
  const outcome = isPlain(body.outcome) ? body.outcome : undefined;
  let reply: Record<string, unknown>;
  if (item.verb === 'submit') {
    reply = { ok: true, missionId, workflowId, runId, status: state };
  } else if (state === 'denied') {
    reply = { ok: true, missionId, workflowId, runId, status: state, code: outcome?.code };
  } else if (state === 'completed' || state === 'running') {
    reply = { ok: true, missionId, workflowId, runId, status: state, text: COMPLETED_TEXT };
  } else {
    reply = { ok: true, missionId, workflowId, runId, status: state, code: body.code };
  }
  const expected = projectMissionReply(item.verb, reply);
  if (expected.status !== status || !jsonEqual(expected.body, body)) return null;
  return { status, body: expected.body };
}

// ---- transport -----------------------------------------------------------

function callItem(
  item: OperatorItem,
  req: typeof http.request,
  deadlineMs: number,
  budget: { remaining: number },
): Promise<ItemReply> {
  return new Promise<ItemReply>((resolve) => {
    let settled = false;
    let request: http.ClientRequest | undefined;
    let timer: NodeJS.Timeout | undefined;
    const done = (reply: ItemReply, destroy: boolean): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (destroy) request?.destroy();
      resolve(reply);
    };
    const bad = (code: UncertainCode): void => done({ uncertain: code }, true);
    timer = setTimeout(() => bad('deadline'), deadlineMs);

    const base = `/api/developer/v1/missions/${item.missionId}`;
    const isGet = item.verb === 'get';
    const payload = isGet ? undefined : Buffer.from(JSON.stringify({ input: item.input }), 'utf8');
    const path = isGet ? `${base}/runs/${item.runId}` : `${base}/${item.verb}`;
    const headers: Record<string, string | number> = payload
      ? { 'content-type': 'application/json', 'content-length': payload.length }
      : {};
    try {
      request = req(
        { host: TARGET_HOST, port: TARGET_PORT, method: isGet ? 'GET' : 'POST', path, headers, agent: false, timeout: deadlineMs },
        (res) => {
          const parts: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            budget.remaining -= chunk.length;
            if (size > ITEM_RESPONSE_CAP || budget.remaining < 0) {
              bad('response-too-large');
              return;
            }
            parts.push(chunk);
          });
          res.on('error', () => bad('transport-failed'));
          res.on('aborted', () => bad('transport-failed'));
          res.on('end', () => {
            if (settled) return;
            const status = res.statusCode;
            let parsed: unknown;
            try {
              parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
            } catch {
              return bad('response-invalid');
            }
            const reply = typeof status === 'number' ? validateResponse(item, status, parsed) : null;
            if (reply) done(reply, false);
            else bad('response-invalid');
          });
        },
      );
      request.on('error', () => bad('transport-failed'));
      request.on('timeout', () => bad('deadline'));
      request.end(payload);
    } catch {
      bad('transport-failed');
    }
  });
}

// ---- entry ---------------------------------------------------------------

/** Returns the process exit code: 0 when a line was written per item, 2 for a rejected frame. */
export async function runOperatorHelper(deps: OperatorHelperDeps): Promise<number> {
  const bytes = await readFrameBytes(deps.stdin, deps.stdinDeadlineMs ?? STDIN_DEADLINE_MS);
  const items = bytes ? parseFrame(bytes) : null;
  if (!items) return 2;
  const req = deps.httpRequest ?? http.request;
  const deadline = deps.itemDeadlineMs ?? ITEM_DEADLINE_MS;
  const budget = { remaining: TOTAL_RESPONSE_CAP };
  // All starts launch together (at most two); outcomes are reported, never observed or acted on.
  const replies = await Promise.all(items.map((item) => callItem(item, req, deadline, budget)));
  items.forEach((item, i) => {
    deps.stdout.write(`${JSON.stringify({ opId: item.opId, reply: replies[i] })}\n`);
  });
  return 0;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  void runOperatorHelper({ stdin: process.stdin, stdout: process.stdout }).then((code) => {
    process.exitCode = code;
  });
}
