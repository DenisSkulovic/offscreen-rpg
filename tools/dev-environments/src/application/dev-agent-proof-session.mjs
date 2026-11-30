/**
 * Host side of the framed proof session (WR-E1-06 T01).
 *
 * Protocol v1 (UTF-8 NDJSON, exact keys, no duplicate keys, <=128 KiB/frame,
 * <=16 frames per direction) over the one `kubectl exec -i ... proof.js` child
 * owned by `withOwnedAgentExec` mode 'proof'. The slot lock handle is held by
 * that helper from before the journal intent until after child close, final
 * identity observation and the `finalize` receipt; this module only supplies
 * the `beforeSpawn` / `exchange` / `finalize` hooks and never touches the lock.
 *
 * Durability rules: every journal append is a full write + fsync before any
 * dependent action; a received ack that is not durably recorded is never
 * confirmed; a partial trailing journal record is never valid and a valid
 * prefix is never truncated; an uncertain journal stops the stage (no resume).
 * Any failure stops confirmations, closes stdin and classifies every identity
 * without a completed matching outcome as `unknown` (never invents absent or
 * failed). Success needs five completed outcomes, `end`, exit 0, verified
 * final identity and a persisted final receipt under the same lock.
 */

import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs';
import { dirname, resolve } from 'node:path';
import { isCanonicalUuid } from '../domain/dev-agent-worker.mjs';
import { refusal } from '../domain/dev-worktree-registry.mjs';
import { withOwnedAgentExec } from './dev-agent-client.mjs';

export const PROTOCOL_VERSION = 1;
export const MAX_FRAME_BYTES = 128 * 1024;
export const MAX_FRAMES = 16;
export const BURST_SIZE = 5;
export const ACK_MS = 10_000;
export const CONFIRM_MS = 5_000;
export const TOTAL_MS = 80_000;
export const MAX_JOURNAL_RECORD_BYTES = 256 * 1024;
export const MALFORMED_CASES = Object.freeze(['max-steps-2', 'tools-nonempty']);
const OUTCOME_CLASSES = new Set([
  'completed', 'denied', 'workflow-failed', 'cancelled', 'terminated', 'timed-out',
  'duplicate', 'ambiguous-start', 'unknown', 'mismatch', 'refused',
  'observation-timeout', 'transport-uncertain',
]);

const proofError = (code, message = code) => refusal(code, message);

// ---------------------------------------------------------------- strict JSON

/** JSON parser that refuses duplicate object keys. Throws `frame-malformed`. */
export function parseStrictJson(text) {
  let i = 0;
  const fail = () => { throw proofError('frame-malformed'); };
  const ws = () => { while (i < text.length && ' \t\r\n'.includes(text[i])) i += 1; };
  const str = () => {
    const start = i;
    i += 1;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    if (i >= text.length) fail();
    i += 1;
    try { return JSON.parse(text.slice(start, i)); } catch { return fail(); }
  };
  const value = (depth) => {
    if (depth > 8) fail();
    ws();
    const c = text[i];
    if (c === '{') {
      i += 1;
      const out = {};
      const seen = new Set();
      ws();
      if (text[i] === '}') { i += 1; return out; }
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
        if (text[i] === ',') { i += 1; continue; }
        if (text[i] === '}') { i += 1; return out; }
        fail();
      }
    }
    if (c === '[') {
      i += 1;
      const out = [];
      ws();
      if (text[i] === ']') { i += 1; return out; }
      for (;;) {
        out.push(value(depth + 1));
        ws();
        if (text[i] === ',') { i += 1; continue; }
        if (text[i] === ']') { i += 1; return out; }
        fail();
      }
    }
    if (c === '"') return str();
    const m = /^(?:-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|true|false|null)/.exec(text.slice(i, i + 40));
    if (m === null) return fail();
    i += m[0].length;
    return JSON.parse(m[0]);
  };
  const result = value(0);
  ws();
  if (i !== text.length) fail();
  return result;
}

// ------------------------------------------------------------------- frames

const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isSeq = (v) => Number.isInteger(v) && v >= 1 && v <= BURST_SIZE;
const isNonNeg = (v) => Number.isInteger(v) && v >= 0 && v <= 1_000_000;
const uuid = (v) => typeof v === 'string' && isCanonicalUuid(v);

const FRAME_SCHEMAS = Object.freeze({
  begin: { keys: ['missions'], ok: (f) => Array.isArray(f.missions) && f.missions.length === BURST_SIZE },
  'malformed-begin': { keys: ['caseId', 'missionId'], ok: (f) => MALFORMED_CASES.includes(f.caseId) && uuid(f.missionId) },
  confirm: { keys: ['seq', 'missionId', 'temporalRunId'], ok: (f) => isSeq(f.seq) && uuid(f.missionId) && uuid(f.temporalRunId) },
  ack: { keys: ['seq', 'missionId', 'temporalRunId'], ok: (f) => isSeq(f.seq) && uuid(f.missionId) && uuid(f.temporalRunId) },
  outcome: {
    keys: ['seq', 'missionId', 'temporalRunId', 'classification'],
    ok: (f) => isSeq(f.seq) && uuid(f.missionId) && uuid(f.temporalRunId) && OUTCOME_CLASSES.has(f.classification),
  },
  end: { keys: [], ok: () => true },
  'history-begin': { keys: ['missionId', 'temporalRunId'], ok: (f) => uuid(f.missionId) && uuid(f.temporalRunId) },
  'history-result': {
    keys: ['missionId', 'temporalRunId', 'historyEvents', 'historyJson'],
    ok: (f) => uuid(f.missionId) && uuid(f.temporalRunId) && Number.isInteger(f.historyEvents) && f.historyEvents > 0 &&
      f.historyEvents <= 100_000 && typeof f.historyJson === 'string' && f.historyJson.length > 0,
  },
  'malformed-result': {
    keys: ['caseId', 'missionId', 'temporalRunId', 'classification', 'code', 'steps', 'toolCalls', 'activitySchedules', 'historyEvents'],
    ok: (f) => MALFORMED_CASES.includes(f.caseId) && uuid(f.missionId) && uuid(f.temporalRunId) &&
      OUTCOME_CLASSES.has(f.classification) && (f.code === null || (typeof f.code === 'string' && f.code.length <= 64)) &&
      isNonNeg(f.steps) && isNonNeg(f.toolCalls) && isNonNeg(f.activitySchedules) && isNonNeg(f.historyEvents),
  },
});
const HOST_TO_CHILD = new Set(['begin', 'malformed-begin', 'history-begin', 'confirm']);
const CHILD_TO_HOST = new Set(['ack', 'outcome', 'end', 'malformed-result', 'history-result']);

function validateFrameShape(frame, runId, allowed) {
  if (!isRecord(frame) || frame.v !== PROTOCOL_VERSION || frame.runId !== runId || typeof frame.kind !== 'string') {
    throw proofError('frame-invalid');
  }
  const schema = Object.hasOwn(FRAME_SCHEMAS, frame.kind) ? FRAME_SCHEMAS[frame.kind] : undefined;
  if (!schema || !allowed.has(frame.kind)) throw proofError('frame-unexpected');
  const want = ['v', 'runId', 'kind', ...schema.keys];
  const own = Object.keys(frame);
  if (own.length !== want.length || !want.every((k) => Object.hasOwn(frame, k)) || !schema.ok(frame)) {
    throw proofError('frame-invalid');
  }
  return frame;
}

/** Encode one host->child frame line (strict keys, <=128 KiB, newline-terminated). */
export function encodeFrame(runId, kind, fields = {}) {
  if (!uuid(runId)) throw proofError('frame-invalid');
  const frame = { v: PROTOCOL_VERSION, runId, kind, ...fields };
  validateFrameShape(frame, runId, HOST_TO_CHILD);
  const line = `${JSON.stringify(frame)}\n`;
  if (Buffer.byteLength(line, 'utf8') > MAX_FRAME_BYTES) throw proofError('frame-too-large');
  return line;
}

/** Decode one child->host frame line (without trailing newline); strict, no duplicate keys. */
export function decodeFrame(line, runId) {
  if (typeof line !== 'string' || Buffer.byteLength(line, 'utf8') > MAX_FRAME_BYTES) throw proofError('frame-too-large');
  return validateFrameShape(parseStrictJson(line), runId, CHILD_TO_HOST);
}

/** Incremental child stdout reader. Entries preserve arrival order, errors included. */
export class FrameQueue {
  constructor(child, runId) {
    this.runId = runId;
    this.entries = [];
    this.waiter = null;
    this.buffer = Buffer.alloc(0);
    this.received = 0;
    this.stamp = () => 0;
    this.lastStamp = 0;
    this.failed = false;
    this.eof = false;
    child.stdout?.on?.('data', (d) => this.#data(Buffer.from(d)));
    child.stdout?.on?.('end', () => this.#eof());
    child.on?.('close', () => this.#eof());
  }

  #push(entry) {
    this.entries.push(entry);
    if (this.waiter) { const w = this.waiter; this.waiter = null; w(); }
  }

  #fail(code) {
    if (this.failed) return;
    this.failed = true;
    this.#push({ error: code });
  }

  #data(chunk) {
    if (this.failed) return;
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const nl = this.buffer.indexOf(0x0a);
      if (nl < 0) break;
      const raw = this.buffer.subarray(0, nl);
      this.buffer = this.buffer.subarray(nl + 1);
      this.received += 1;
      if (this.received > MAX_FRAMES) { this.#fail('frame-count'); return; }
      if (raw.length > MAX_FRAME_BYTES) { this.#fail('frame-too-large'); return; }
      try {
        const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
        this.#push({ frame: decodeFrame(text, this.runId), stamp: this.stamp() });
      } catch (e) {
        this.#fail(e?.id ?? 'frame-malformed');
        return;
      }
    }
    if (this.buffer.length > MAX_FRAME_BYTES) this.#fail('frame-too-large');
  }

  #eof() {
    if (this.eof) return;
    this.eof = true;
    if (this.failed) { if (this.waiter) { const w = this.waiter; this.waiter = null; w(); } return; }
    this.failed = true;
    this.#push({ error: this.buffer.length > 0 ? 'frame-truncated' : 'eof' });
  }

  /** Frames or errors not yet consumed (extra-frame detection after `end`). */
  leftover() {
    return this.entries.filter((e) => e.frame !== undefined).length + (this.buffer.length > 0 ? 1 : 0);
  }

  async next(ms) {
    if (this.entries.length === 0) {
      let timer;
      const timeout = new Promise((r) => { timer = setTimeout(() => r('timeout'), Math.max(1, ms)); });
      const arrived = new Promise((r) => { this.waiter = () => r('entry'); });
      const first = await Promise.race([arrived, timeout]);
      clearTimeout(timer);
      this.waiter = null;
      if (first === 'timeout') throw proofError('frame-timeout');
    }
    const entry = this.entries.shift();
    if (entry === undefined) throw proofError('frame-timeout');
    if (entry.error) throw proofError(entry.error);
    this.lastStamp = entry.stamp;
    return entry.frame;
  }
}

async function sendFrame(child, line) {
  const stdin = child.stdin;
  if (!stdin || typeof stdin.write !== 'function') throw proofError('stdin-unavailable');
  await new Promise((res, rej) => {
    try { stdin.write(line, (error) => (error ? rej(error) : res())); } catch (e) { rej(e); }
  });
}

// ------------------------------------------------------------------ journal

const openPaths = new Set();

function readFileSafe(fsx, path) {
  return fsx.readFileSync(path);
}

/**
 * Read and validate a run journal. Never mutates. `ok:false` means the journal
 * is uncertain (partial trailing record, invalid line, gap): stop, no resume.
 */
export function readRunJournal(path, fsx = nodeFs) {
  let data;
  try {
    data = readFileSafe(fsx, path);
  } catch {
    return { ok: false, reason: 'journal-unreadable', records: [] };
  }
  if (data.length === 0) return { ok: true, reason: null, records: [] };
  if (data[data.length - 1] !== 0x0a) return { ok: false, reason: 'journal-partial-trailing-record', records: [] };
  const records = [];
  const lines = data.toString('utf8').split('\n');
  lines.pop();
  for (const line of lines) {
    let rec;
    try { rec = parseStrictJson(line); } catch { return { ok: false, reason: 'journal-invalid-record', records }; }
    if (!isRecord(rec) || rec.v !== 1 || rec.n !== records.length || typeof rec.type !== 'string') {
      return { ok: false, reason: 'journal-invalid-record', records };
    }
    records.push(rec);
  }
  return { ok: true, reason: null, records };
}

/**
 * Exclusively open the existing private 0600 run journal for append. Creates
 * it (0600, fsync of file and containing directory) only when `create` is set
 * and it is absent. Refuses a journal that is invalid/uncertain, group/world
 * accessible, or already open in this process.
 */
export function openRunJournal({ path, create = false, fs: fsx = nodeFs } = {}) {
  if (typeof path !== 'string' || path.length === 0) throw proofError('journal-path');
  const key = resolve(path);
  if (openPaths.has(key)) throw proofError('journal-busy', 'Run journal is already open.');
  let existed = true;
  try { fsx.statSync(key); } catch { existed = false; }
  if (!existed) {
    if (!create) throw proofError('journal-missing', 'Run journal does not exist.');
    const dir = dirname(key);
    fsx.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const fd = fsx.openSync(key, 'wx', 0o600);
    try { fsx.fsyncSync(fd); } finally { fsx.closeSync(fd); }
    const dfd = fsx.openSync(dir, 'r');
    try { fsx.fsyncSync(dfd); } finally { fsx.closeSync(dfd); }
  } else if ((fsx.statSync(key).mode & 0o077) !== 0) {
    throw proofError('journal-permissions', 'Run journal must be private (0600).');
  }
  const read = readRunJournal(key, fsx);
  if (!read.ok) throw proofError(read.reason, 'Run journal is uncertain; stop, no automatic resume.');
  const fd = fsx.openSync(key, 'a', 0o600);
  openPaths.add(key);
  return { path: key, fd, fs: fsx, count: read.records.length, records: read.records.length, poisoned: false, closed: false };
}

/** Full-write + fsync one record. Poisons the handle on any failure (uncertain). */
export function appendJournal(handle, record) {
  if (!handle || handle.closed) throw proofError('journal-closed');
  if (handle.poisoned) throw proofError('journal-poisoned', 'Journal is uncertain after a failed append.');
  const line = `${JSON.stringify({ v: 1, n: handle.count, ...record })}\n`;
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length > MAX_JOURNAL_RECORD_BYTES) throw proofError('journal-record-too-large');
  try {
    let offset = 0;
    while (offset < bytes.length) {
      const written = handle.fs.writeSync(handle.fd, bytes, offset, bytes.length - offset);
      if (!Number.isInteger(written) || written <= 0) throw new Error('short write');
      offset += written;
    }
    handle.fs.fsyncSync(handle.fd);
  } catch {
    handle.poisoned = true;
    throw proofError('journal-append-failed', 'Journal append or fsync failed; durability is uncertain.');
  }
  handle.count += 1;
}

export function closeRunJournal(handle) {
  if (!handle || handle.closed) return;
  handle.closed = true;
  openPaths.delete(handle.path);
  try { handle.fs.closeSync(handle.fd); } catch { /* best effort */ }
}

// ------------------------------------------------------------------ session

const tupleOf = (identity, slot) => ({
  slotId: identity.slotId,
  image: slot.image ?? null,
  namespace: identity.namespace,
  podName: identity.podName,
  podUid: identity.podUid,
  deploymentUid: identity.deploymentUid,
  sessionGeneration: identity.sessionGeneration,
  deploymentGeneration: identity.deploymentGeneration,
});

function validateMissions(missions) {
  if (!Array.isArray(missions) || missions.length !== BURST_SIZE) throw proofError('missions-invalid');
  const ids = new Set();
  for (const m of missions) {
    if (!isRecord(m) || !uuid(m.missionId) || ids.has(m.missionId)) throw proofError('missions-invalid');
    ids.add(m.missionId);
  }
  return missions;
}

/**
 * Shared engine. `spec`: { stage, items:[{seq,missionId}], intentExtra, beginLine,
 * collect(ctx) } where collect reads the post-confirm frames and returns
 * { records:[journal records], complete:boolean, expectedFrames:number }.
 */
async function runSession({ journal, runId, slot, deps = {}, spec, requirePrefix }) {
  const historyOnly = spec.historyOnly ?? null;
  if (!uuid(runId)) throw proofError('run-id-invalid');
  if (!isRecord(slot) || typeof slot.slotId !== 'string' || typeof slot.registryRoot !== 'string') throw proofError('slot-invalid');
  const t = { ackMs: ACK_MS, confirmMs: CONFIRM_MS, totalMs: TOTAL_MS, ...(deps.proofTimeouts ?? {}) };
  const state = {
    handle: null, spawned: false, failure: null, begun: false,
    acks: [], confirmed: [], outcomes: [], ended: false, collected: null,
    final: { persisted: false, success: false, reason: null }, framesSent: 0,
  };
  const items = spec.items;
  const seenRuns = new Set();
  let queue = null;
  let started = 0;

  const unknownList = () => items.map((it) => {
    const ack = state.acks.find((a) => a.seq === it.seq);
    const completed = state.outcomes.some((o) => o.seq === it.seq && o.classification === (spec.okClassification ?? 'completed')) &&
      (spec.okClassification === undefined || state.collected?.complete === true);
    return completed ? null : {
      seq: it.seq, missionId: it.missionId, temporalRunId: ack?.durable ? ack.temporalRunId : (ack?.temporalRunId ?? null),
      durableAck: Boolean(ack?.durable), confirmed: state.confirmed.includes(it.seq), status: 'unknown',
    };
  }).filter(Boolean);

  const beforeSpawn = async (identity) => {
    state.handle = openRunJournal({ ...(isRecord(journal) ? journal : {}), fs: journal?.fs ?? nodeFs });
    const read = readRunJournal(state.handle.path, state.handle.fs);
    if (!read.ok) throw proofError(read.reason);
    if (read.records.some((r) => r.type === 'intent' && r.stage === spec.stage)) throw proofError('stage-already-recorded');
    // An earlier operation that never wrote its `final` receipt is unresolved custody: never start another.
    const finals = new Set(read.records.filter((r) => r.type === 'final').map((r) => r.stage));
    if (read.records.some((r) => r.type === 'intent' && !finals.has(r.stage))) throw proofError('unresolved-prior-operation');
    if (requirePrefix && requirePrefix(read.records) !== true) throw proofError('stage-prefix-invalid');
    appendJournal(state.handle, {
      type: 'intent', stage: spec.stage, runId, slot: tupleOf(identity, slot), ...spec.intentExtra,
    });
  };

  const exchange = async (child) => {
    queue = new FrameQueue(child, runId);
    let confirmAttempts = 0;
    queue.stamp = () => confirmAttempts;
    const deadlineAt = Date.now() + t.totalMs;
    const wait = (stepMs) => queue.next(Math.min(stepMs, deadlineAt - Date.now()));
    const send = async (kind, fields) => {
      await sendFrame(child, encodeFrame(runId, kind, fields));
      state.framesSent += 1;
    };
    try {
      await send(spec.beginKind, spec.beginFields);
      state.begun = true;
      for (const item of items) {
        const f = await wait(started === 0 ? t.ackMs : t.confirmMs + t.ackMs);
        started += 1;
        if (f.kind !== 'ack') throw proofError('frame-unexpected');
        // A child cannot start (hence ack) seq k before it has received confirm k-1.
        if (queue.lastStamp < item.seq - 1) throw proofError('ack-before-confirm');
        if (f.seq !== item.seq || f.missionId !== item.missionId) throw proofError('ack-mismatch');
        if (seenRuns.has(f.temporalRunId)) throw proofError('ack-duplicate-run');
        seenRuns.add(f.temporalRunId);
        const ack = { seq: f.seq, missionId: f.missionId, temporalRunId: f.temporalRunId, durable: false };
        state.acks.push(ack);
        appendJournal(state.handle, { type: 'ack', stage: spec.stage, seq: f.seq, missionId: f.missionId, temporalRunId: f.temporalRunId });
        ack.durable = true;
        confirmAttempts += 1;
        await send('confirm', { seq: f.seq, missionId: f.missionId, temporalRunId: f.temporalRunId });
        state.confirmed.push(f.seq);
      }
      state.collected = await spec.collect({ wait, queue, state, handle: state.handle, t });
      const end = await wait(t.confirmMs);
      if (end.kind !== 'end') throw proofError('frame-unexpected');
      state.ended = true;
      try { child.stdin?.end?.(); } catch { /* closed */ }
    } catch (e) {
      state.failure = e?.id ?? 'exchange-failed';
      try { child.stdin?.end?.(); } catch { /* closed */ }
      throw e;
    }
  };

  const finalize = async ({ exit, finalIdentity, classification }) => {
    const transportOk = !classification?.code || classification.code === 'agent-exec-unknown-output';
    const extras = queue ? queue.leftover() : 0;
    let reason = state.failure;
    if (!reason && extras > 0) reason = 'extra-frame';
    if (!reason && !state.ended) reason = 'no-end';
    if (!reason && state.collected?.complete !== true) reason = 'incomplete-outcomes';
    if (!reason && exit.code !== 0) reason = 'nonzero-exit';
    if (!reason && !finalIdentity) reason = 'final-identity-unverified';
    if (!reason && !transportOk) reason = classification.code;
    const success = reason === null;
    const unknown = success ? [] : unknownList();
    state.final.reason = reason;
    state.final.success = success;
    appendJournal(state.handle, {
      type: 'final', stage: spec.stage, success, reason, exitCode: exit.code, signal: exit.signal ?? null,
      finalIdentityVerified: Boolean(finalIdentity), acked: state.acks.filter((a) => a.durable).map((a) => a.seq),
      confirmed: [...state.confirmed], unknown,
    });
    state.final.persisted = true;
  };

  let result = null;
  let beforeSpawnError = null;
  try {
    result = await (deps.withExec ?? withOwnedAgentExec)(
      { registryRoot: slot.registryRoot, slotId: slot.slotId, mode: 'proof', ...(historyOnly ? { historyOnly } : {}) },
      { beforeSpawn, exchange, finalize },
      deps.exec ?? {},
    );
  } catch (e) {
    beforeSpawnError = e;
  } finally {
    if (state.handle) closeRunJournal(state.handle);
  }
  const started_ = result?.started === true;
  const reasons = result?.reasons ?? [];
  const success = started_ && state.final.persisted && state.final.success && reasons.length === 0;
  let reason = null;
  if (!success) {
    reason = beforeSpawnError ? (beforeSpawnError.id ?? 'session-error')
      : state.final.reason ?? (state.final.persisted ? null : 'final-receipt-not-persisted') ?? reasons[0];
    if (reason === null && reasons.length > 0) reason = reasons[0];
  }
  return {
    ok: success,
    started: started_,
    reason,
    reasons,
    stage: spec.stage,
    acks: state.acks.filter((a) => a.durable).map(({ seq, missionId, temporalRunId }) => ({ seq, missionId, temporalRunId })),
    confirmed: [...state.confirmed],
    outcomes: state.outcomes.map((o) => ({ ...o })),
    result: state.collected?.result ?? null,
    unknown: success ? [] : unknownList(),
    exec: result ? { exit: result.exit, finalIdentity: result.finalIdentity, identity: result.identity } : null,
  };
}

/**
 * Burst: five canonical intents durable before exec; each ack durable before
 * its confirm; outcomes only after all five confirms. No retry or restart.
 *
 * @param {{ journal: { path: string, create?: boolean, fs?: object },
 *           runId: string, missions: object[],
 *           slot: { registryRoot: string, slotId: string, image?: string },
 *           deps?: object, requirePrefix?: (records: object[]) => boolean }} input
 */
export function runBurstSession({ journal, runId, missions, slot, deps = {}, requirePrefix, attempt = 1 }) {
  validateMissions(missions);
  const items = missions.map((m, i) => ({ seq: i + 1, missionId: m.missionId }));
  const spec = {
    stage: attempt === 1 ? 'burst-5' : `burst-5#${attempt}`,
    items,
    beginKind: 'begin',
    beginFields: { missions },
    intentExtra: { intents: missions.map((m, i) => ({ seq: i + 1, missionId: m.missionId, mission: m })) },
    async collect({ wait, queue, state, handle, t }) {
      for (const item of items) {
        const f = await wait(t.confirmMs * 6);
        if (f.kind !== 'outcome') throw proofError('frame-unexpected');
        if (queue.lastStamp < items.length) throw proofError('outcome-before-confirms');
        const ack = state.acks.find((a) => a.seq === item.seq);
        if (f.seq !== item.seq || f.missionId !== item.missionId || f.temporalRunId !== ack?.temporalRunId) throw proofError('outcome-mismatch');
        const outcome = { seq: f.seq, missionId: f.missionId, temporalRunId: f.temporalRunId, classification: f.classification };
        appendJournal(handle, { type: 'outcome', stage: spec.stage, ...outcome });
        state.outcomes.push(outcome);
      }
      return { complete: state.outcomes.length === BURST_SIZE && state.outcomes.every((o) => o.classification === 'completed') };
    },
  };
  return runSession({ journal, runId, slot, deps, spec, requirePrefix });
}

/**
 * Malformed: one proof-only typed denied submission. Expects ack seq 1, host
 * confirm, one `malformed-result` (invalid-mission, 0 steps/tools/activities), `end`.
 */
export function runMalformedSession({ journal, runId, caseId, missionId, slot, deps = {}, requirePrefix, attempt = 1 }) {
  if (!MALFORMED_CASES.includes(caseId) || !uuid(missionId)) throw proofError('malformed-case-refused');
  const items = [{ seq: 1, missionId }];
  const stage = attempt === 1 ? `malformed:${caseId}` : `malformed:${caseId}#${attempt}`;
  const spec = {
    stage,
    items,
    beginKind: 'malformed-begin',
    beginFields: { caseId, missionId },
    okClassification: 'denied',
    intentExtra: { caseId, missionId },
    async collect({ wait, queue, state, handle, t }) {
      const f = await wait(t.confirmMs * 6);
      if (f.kind !== 'malformed-result') throw proofError('frame-unexpected');
      if (queue.lastStamp < 1) throw proofError('outcome-before-confirms');
      const ack = state.acks.find((a) => a.seq === 1);
      if (f.caseId !== caseId || f.missionId !== missionId || f.temporalRunId !== ack?.temporalRunId) throw proofError('outcome-mismatch');
      const { v, runId: _r, kind, ...fields } = f;
      void v; void _r; void kind;
      appendJournal(handle, { type: 'malformed-result', stage, ...fields });
      state.outcomes.push({ seq: 1, missionId, temporalRunId: f.temporalRunId, classification: f.classification });
      const denied = f.classification === 'denied' && f.code === 'invalid-mission' &&
        f.steps === 0 && f.toolCalls === 0 && f.activitySchedules === 0;
      return { complete: denied, result: fields };
    },
  };
  return runSession({ journal, runId, slot, deps, spec, requirePrefix });
}

/**
 * Read-only exact-run history retrieval seam (proof-only, never the public CLI).
 * No intent list, ack or confirm: one `history-begin`, one `history-result`
 * (replay-compatible proto-JSON string inside one <=128 KiB frame, so an
 * oversized history fails closed, never truncated), then `end`. The history body
 * is returned to the caller and only its hash and event count are journaled.
 */
export function runHistorySession({ journal, runId, missionId, temporalRunId, operationId, slot, deps = {}, requirePrefix }) {
  if (!uuid(missionId) || !uuid(temporalRunId) || !uuid(operationId)) throw proofError('history-ids-invalid');
  // Each intentional read-only observation has its own journal operation identity (a repeat of the same
  // operationId, or any earlier unsettled operation, is refused); the Run binding stays exact.
  const stage = `history:${temporalRunId}:${operationId}`;
  const spec = {
    stage,
    items: [],
    historyOnly: { missionId, temporalRunId },
    beginKind: 'history-begin',
    beginFields: { missionId, temporalRunId },
    intentExtra: { missionId, temporalRunId, operationId },
    async collect({ wait, handle }) {
      const f = await wait(CONFIRM_MS * 6);
      if (f.kind !== 'history-result') throw proofError('frame-unexpected');
      if (f.missionId !== missionId || f.temporalRunId !== temporalRunId) throw proofError('outcome-mismatch');
      let parsed;
      try { parsed = JSON.parse(f.historyJson); } catch { throw proofError('history-malformed'); }
      if (!isRecord(parsed) || !Array.isArray(parsed.events) || parsed.events.length !== f.historyEvents) throw proofError('history-malformed');
      const historySha256 = createHash('sha256').update(f.historyJson).digest('hex');
      appendJournal(handle, { type: 'history-result', stage, missionId, temporalRunId, historyEvents: f.historyEvents, historySha256 });
      return { complete: true, result: { historyJson: f.historyJson, historyEvents: f.historyEvents, historySha256 } };
    },
  };
  return runSession({ journal, runId, slot, deps, spec, requirePrefix });
}
