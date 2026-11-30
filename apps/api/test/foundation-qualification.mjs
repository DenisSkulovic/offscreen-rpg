/**
 * API-E1-18 native-qualification STAGE DRIVER (T01: finite oracle + durable receipt, NO native effects).
 *
 *   node apps/api/test/foundation-qualification.mjs --authorize-live api-foundation-e1 --instance dev-N \
 *        --candidate-sha <40hex> --run-id <uuidv4> --worker-root <abs path> --worker-run-id <uuidv4> \
 *        --stage <preflight|prepare-artifacts|compatibility|one|park-one|restart-one|park-restart|three|restore|finalize|watch>
 *
 * Importing this module has no side effects (the CLI runs only when it is the process entry). Every effect
 * goes through injected adapters. The native adapters (T02) live in `foundation-qualification-native.mjs` and are
 * dynamically imported ONLY when `main` receives no adapter factory.
 *
 * ---------------------------------------------------------------- ADAPTER ABI (T02 implements, T03 fakes)
 *   native module exports:
 *     createNativeAdapters(args, env) -> adapters       (args = parseArgs result)
 *     authorizeProof({qualificationRunId, candidateSha, slotId}) -> exactly `true`   (used only when
 *                                                          deps.authorizeProof is not injected; never defaults true)
 *   env = { repoRoot, campaignDir, fs, authorizeProof }   (authorizeProof already verified === true by main)
 *   Every method is async. `ctx` = { args, stage, records, original, beginFence, append }:
 *     records    frozen copy of the already verified journal records (before this stage's begin)
 *     original   result of verifyOriginalWorker for this run: { ok, reasons, summary, historyJson } (historyJson is
 *                the exact retained original history string; in memory only, never journaled)
 *     beginFence the fence observed by observeFence and journaled in this stage's stage-begin
 *     append(rec) full-write+fsync append of one NON-control record; rec.type must be one of APPENDABLE_TYPES;
 *                the driver stamps `stage`; it never accepts stage-begin/stage-end/case.
 *   adapters.readOriginalWorker(args) -> { journalText, receiptText, git: { sourceSha, clean } }
 *        Read-only; reads ONLY `<args.workerRoot>/.offscreen/qualification/<args.workerRunId>/{journal.jsonl,receipt.json}`
 *        plus the checkout identity (HEAD sha / cleanliness). Never runs code from that path.
 *   adapters.observeFence({ args, stage, records }) -> fence (read-only, may refuse pre-handoff, no effect):
 *        { incarnations: [Identity...], park?: ParkEvidence, ...free JSON }
 *        Identity = { role: 'api-foundation'|'agent-worker', namespaceUid, deploymentUid, applicationGeneration,
 *                     podUid, podName, nodeName, containerId, restartCount }
 *        ParkEvidence = { roles: { 'api-foundation': R, 'agent-worker': R }, journalIntact: true, shutdownEvidence: true }
 *                       R = { desired: 0, livePods: 0, terminatingPods: 0, processes: 0 }
 *   adapters.<method>(ctx) -> { fence, cases, evidence, halt? }   one per stage:
 *        preflight, prepareArtifacts, compatibility, one, parkOne, restartOne, parkRestart, three, restore, finalize
 *        fence    = observed AFTER fence (same shape as observeFence)
 *        cases    = [{ caseId, outcome: 'PASS'|'FAIL'|'NOT RUN', reasons: string[], detail? }] for STAGE_CASES[stage] only
 *                   (the driver itself owns `original-worker-matrix` in preflight; the adapter must not return it)
 *        evidence = { ok: boolean, reasons: string[] }
 *        halt     = optional true to force a halt
 *      Private evidence records appended through ctx.append (shapes consumed by the final oracle, PROOF section 5):
 *        privacy-input   { missionId, kind: normal|response-loss|burst|changed-input, canary, inputSha256, inputBytes }
 *        stream          { identity, status: complete|pending|invalid, bytes, sha256 }
 *        privacy-scan    { identity, streamBytes, streamSha256, canaryCount, canarySetSha256, hits, ok, reasons }
 *        private-exposure{ phase: before|after|inventory, identity|null, ok, reasons }
 *        watch-observation { incarnations: [Identity...] }      invalidate { caseIds?: [...], reason }
 *      `finalize` must append exactly one privacy-scan per expected incarnation; the driver evaluates them.
 *   adapters.readRetainedStream(identity) -> string|null   OPTIONAL read of the exact retained complete stream bytes (strict
 *        UTF-8). When present at finalize the driver re-hashes it and rescans it with the Worker evaluatePrivacy.
 *      privacy-input may carry `max: true` (the 4096-unit serial #30 input); the driver reconstructs the full input
 *        (`synthetic <token>`, `x`*(4096-len)+token, or the changed-input literal) and checks inputSha256/inputBytes.
 *   adapters.watch(ctx) -> { ok, reasons }   ctx = { args, records }. Held under watch.lock for its whole lifetime.
 *
 * Locks: no kernel flock is available to plain Node, so campaign.lock and watch.lock are O_EXCL lock files holding
 * the pid. An existing lock refuses (`lock-held` for a live pid, `lock-stale` for a dead pid); there is no automatic
 * stale reclaim (host cooperation; the owner investigates). Locks are released on normal exit only.
 */

import * as nodeFs from 'node:fs';
import { createHash } from 'node:crypto';
import { isAbsolute, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

// ------------------------------------------------------------------ constants

export const AUTHORIZATION_TOKEN = 'api-foundation-e1';
export const STAGES = Object.freeze([
  'preflight', 'prepare-artifacts', 'compatibility', 'one', 'park-one', 'restart-one', 'park-restart', 'three', 'restore', 'finalize',
]);
export const WATCH = 'watch';
export const CASE_IDS = Object.freeze([
  'original-worker-matrix', 'fresh-slot', 'candidate-artifacts', 'compatible-replay', 'one-admission', 'one-idle', 'sequential-30',
  'duplicate', 'changed-input', 'response-loss', 'one-postload', 'one-envelope', 'park-one', 'restart-one', 'prior-run', 'park-restart',
  'three-admission', 'three-idle', 'burst-5', 'cross-replica', 'three-postload', 'three-envelope', 'restore-park', 'shutdown', 'privacy',
  'cleanup',
]);
export const STAGE_CASES = Object.freeze({
  preflight: ['original-worker-matrix', 'fresh-slot'],
  'prepare-artifacts': ['candidate-artifacts'],
  compatibility: ['compatible-replay'],
  one: ['one-admission', 'one-idle', 'sequential-30', 'duplicate', 'changed-input', 'response-loss', 'one-postload', 'one-envelope'],
  'park-one': ['park-one'],
  'restart-one': ['restart-one', 'prior-run'],
  'park-restart': ['park-restart'],
  three: ['three-admission', 'three-idle', 'burst-5', 'cross-replica', 'three-postload', 'three-envelope'],
  restore: ['restore-park'],
  finalize: ['shutdown', 'privacy', 'cleanup'],
});
export const STAGE_METHOD = Object.freeze({
  preflight: 'preflight', 'prepare-artifacts': 'prepareArtifacts', compatibility: 'compatibility', one: 'one', 'park-one': 'parkOne',
  'restart-one': 'restartOne', 'park-restart': 'parkRestart', three: 'three', restore: 'restore', finalize: 'finalize',
});
export const ROLES = Object.freeze(['api-foundation', 'agent-worker']);
/** Active serving stages: distinct expected incarnations per role (eight containers in total). */
export const ACTIVE_EXPECTED = Object.freeze({
  one: { 'api-foundation': 1, 'agent-worker': 1 },
  'restart-one': { 'api-foundation': 1, 'agent-worker': 1 },
  three: { 'api-foundation': 3, 'agent-worker': 1 },
});
/** Existing case that each stage's private-exposure evidence is bound to. */
export const EXPOSURE_CASE = Object.freeze({
  preflight: 'fresh-slot', one: 'one-admission', 'park-one': 'park-one', 'restart-one': 'restart-one', 'park-restart': 'park-restart',
  three: 'three-admission', restore: 'restore-park', finalize: 'cleanup',
});
export const PARK_STAGES = Object.freeze(['park-one', 'park-restart', 'restore', 'finalize']);
export const APPENDABLE_TYPES = Object.freeze([
  'privacy-input', 'stream', 'privacy-scan', 'private-exposure', 'watch-observation', 'invalidate', 'evidence',
]);
export const WORKER_SCHEMA = 'wr-e1-06-native-qualification/1';
export const RECEIPT_SCHEMA = 'api-foundation-e1-native-qualification/1';
export const SUMMARY_SCHEMA = 'api-foundation-e1-qualification-summary/1';
export const PRIVACY_KIND_COUNTS = Object.freeze({ normal: 30, 'response-loss': 1, burst: 5, 'changed-input': 1 });
const IDENTITY_KEYS = Object.freeze([
  'role', 'namespaceUid', 'deploymentUid', 'applicationGeneration', 'podUid', 'podName', 'nodeName', 'containerId', 'restartCount',
]);
export const WORKFLOW_ID_PREFIX = 'agent-core-e1-'; // same derivation as the Worker native adapter exp.workflowId
const SHA40 = /^[0-9a-f]{40}$/;
const SHA64 = /^[0-9a-f]{64}$/;
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SLOT = /^dev-[1-9][0-9]*$/;
const RAW_KEYS = ['canary', 'raw', 'log', 'logs', 'input', 'argv', 'match', 'matched'];

export class QualificationError extends Error {
  constructor(code, message = code) { super(message); this.name = 'QualificationError'; this.code = code; }
}
const refuse = (code, message) => new QualificationError(code, message);
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const isRec = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const nonEmpty = (v) => typeof v === 'string' && v.length > 0;
const hashRecord = (rec) => sha256(JSON.stringify(rec));
const lineOf = (rec) => `${JSON.stringify(rec)}\n`;

// ------------------------------------------------------------------ arguments

const FLAGS = ['authorize-live', 'instance', 'candidate-sha', 'run-id', 'worker-root', 'worker-run-id', 'stage'];

/** Strict `--flag value` parser: every flag exactly once, no unknown flags, exact formats. */
export function parseArgs(argv) {
  if (!Array.isArray(argv) || argv.length % 2 !== 0) throw refuse('args-invalid', 'Arguments must be --flag value pairs.');
  const got = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (typeof flag !== 'string' || !flag.startsWith('--')) throw refuse('args-invalid');
    const name = flag.slice(2);
    if (!FLAGS.includes(name)) throw refuse('args-unknown', `Unknown argument ${name}.`);
    if (Object.hasOwn(got, name)) throw refuse('args-duplicate', `Duplicate argument ${name}.`);
    if (typeof value !== 'string' || value.length === 0 || value.startsWith('--')) throw refuse('args-invalid', `Bad value for ${name}.`);
    got[name] = value;
  }
  for (const name of FLAGS) if (!Object.hasOwn(got, name)) throw refuse('args-missing', `Missing --${name}.`);
  if (got['authorize-live'] !== AUTHORIZATION_TOKEN) throw refuse('authorization-refused', 'Wrong live authorization token.');
  if (!SLOT.test(got.instance)) throw refuse('args-invalid', 'instance must be dev-N.');
  if (!SHA40.test(got['candidate-sha'])) throw refuse('args-invalid', 'candidate-sha must be 40 lowercase hex.');
  if (!UUID4.test(got['run-id'])) throw refuse('args-invalid', 'run-id must be a canonical UUIDv4.');
  if (!UUID4.test(got['worker-run-id'])) throw refuse('args-invalid', 'worker-run-id must be a canonical UUIDv4.');
  if (got['run-id'] === got['worker-run-id']) throw refuse('args-invalid', 'run-id must differ from worker-run-id.');
  const root = got['worker-root'];
  if (!isAbsolute(root) || normalize(root) !== root || (root.length > 1 && root.endsWith('/')) || root.split('/').includes('..')) {
    throw refuse('args-invalid', 'worker-root must be an absolute canonical path.');
  }
  if (got.stage !== WATCH && !STAGES.includes(got.stage)) throw refuse('args-invalid', 'stage is not a fixed stage.');
  return Object.freeze({
    instance: got.instance, candidateSha: got['candidate-sha'], runId: got['run-id'], workerRoot: root,
    workerRunId: got['worker-run-id'], stage: got.stage,
  });
}

// --------------------------------------------------------- durable file helpers

export const campaignDir = (repoRoot, runId) => join(repoRoot, '.offscreen', 'qualification', `api-foundation-${runId}`);
export const journalPath = (dir) => join(dir, 'journal.jsonl');
export const markerPath = (dir, stage) => join(dir, `stage-${stage}.begin`);

function fsyncDir(fsx, dir) {
  const fd = fsx.openSync(dir, 'r');
  try { fsx.fsyncSync(fd); } finally { fsx.closeSync(fd); }
}
function writeAll(fsx, fd, text) {
  const bytes = Buffer.from(text, 'utf8');
  let offset = 0;
  while (offset < bytes.length) {
    const n = fsx.writeSync(fd, bytes, offset, bytes.length - offset);
    if (!Number.isInteger(n) || n <= 0) throw new Error('short write');
    offset += n;
  }
  fsx.fsyncSync(fd);
}
/** Exclusive (O_EXCL) 0600 file: full write, fsync, directory fsync. Never overwrites. */
export function writeExclusiveDurable(fsx, dir, path, text) {
  const fd = fsx.openSync(path, 'wx', 0o600);
  try { writeAll(fsx, fd, text); } finally { fsx.closeSync(fd); }
  fsyncDir(fsx, dir);
}

/** Only `preflight` calls this: one new exclusive 0700 campaign directory and an empty private 0600 journal. */
export function createCampaign(repoRoot, runId, fsx = nodeFs) {
  const dir = campaignDir(repoRoot, runId);
  const parent = join(dir, '..');
  fsx.mkdirSync(parent, { recursive: true, mode: 0o700 });
  try { fsx.mkdirSync(dir, { mode: 0o700 }); } catch (e) {
    throw refuse(e?.code === 'EEXIST' ? 'campaign-exists' : 'campaign-create-failed', 'Campaign directory cannot be created.');
  }
  fsyncDir(fsx, parent);
  writeExclusiveDurable(fsx, dir, journalPath(dir), '');
  return dir;
}

/** Per-run exclusive nonblocking lock file (pid inside). Refuses on any existing lock; no automatic reclaim. */
export function acquireLock(dir, name, fsx = nodeFs, pid = process.pid) {
  const path = join(dir, name);
  try { writeExclusiveDurable(fsx, dir, path, `${JSON.stringify({ pid })}\n`); } catch (e) {
    if (e?.code !== 'EEXIST') throw refuse('lock-failed', `Cannot take ${name}.`);
    let holder = null;
    try { holder = JSON.parse(fsx.readFileSync(path, 'utf8')).pid; } catch { /* unreadable holder */ }
    let alive = true;
    if (Number.isInteger(holder)) { try { process.kill(holder, 0); } catch (err) { alive = err?.code === 'EPERM'; } }
    throw refuse(alive ? 'lock-held' : 'lock-stale', `${name} exists; no automatic reclaim.`);
  }
  let released = false;
  return () => { if (!released) { released = true; try { fsx.unlinkSync(path); } catch { /* best effort */ } } };
}

/** Strict journal read: private modes, trailing newline, canonical records, v:1, monotonic n. Never mutates. */
export function readCampaignJournal(dir, fsx = nodeFs) {
  let dirMode; let fileMode; let text;
  try {
    dirMode = fsx.statSync(dir).mode;
    fileMode = fsx.statSync(journalPath(dir)).mode;
    text = fsx.readFileSync(journalPath(dir), 'utf8');
  } catch { throw refuse('journal-missing', 'Campaign journal is missing or unreadable.'); }
  if ((dirMode & 0o077) !== 0 || (fileMode & 0o077) !== 0) throw refuse('journal-permissions', 'Campaign evidence must be private.');
  if (text.length > 0 && !text.endsWith('\n')) throw refuse('journal-partial-trailing-record', 'Journal is uncertain.');
  const records = [];
  const lines = text.length === 0 ? [] : text.split('\n').slice(0, -1);
  for (const line of lines) {
    let rec;
    try { rec = JSON.parse(line); } catch { throw refuse('journal-invalid-record'); }
    if (!isRec(rec) || rec.v !== 1 || rec.n !== records.length || typeof rec.type !== 'string' || JSON.stringify(rec) !== line) {
      throw refuse('journal-invalid-record', 'Journal record is invalid, non-canonical or out of sequence.');
    }
    records.push(rec);
  }
  return records;
}

export function openJournal(dir, fsx = nodeFs) {
  const records = readCampaignJournal(dir, fsx);
  const fd = fsx.openSync(journalPath(dir), 'a', 0o600);
  const handle = { fs: fsx, fd, count: records.length, poisoned: false, closed: false, dir };
  handle.append = (rec) => {
    if (handle.closed) throw refuse('journal-closed');
    if (handle.poisoned) throw refuse('journal-poisoned', 'Journal is uncertain after a failed append.');
    try { writeAll(fsx, fd, lineOf({ v: 1, n: handle.count, ...rec })); } catch {
      handle.poisoned = true;
      throw refuse('journal-append-failed', 'Journal append or fsync failed; durability is uncertain.');
    }
    handle.count += 1;
  };
  handle.close = () => { if (!handle.closed) { handle.closed = true; try { fsx.closeSync(fd); } catch { /* best effort */ } } };
  return handle;
}

// -------------------------------------------------------- prefix verification

const prefixHash = (records, count) => sha256(records.slice(0, count).map(lineOf).join(''));
const ident = (ids) => ({ runId: ids.runId, candidateSha: ids.candidateSha, slotId: ids.slotId });

/**
 * Structural walk of control records. Returns { pairs: [{stage, begin, end|null}], errors }.
 * Does not judge completion; verifyPrefix/oracle do.
 */
export function controlStructure(records, ids) {
  const errors = [];
  const pairs = [];
  const ctl = records.filter((r) => r.type === 'stage-begin' || r.type === 'stage-end');
  let prevEnd = null;
  for (let i = 0; i < ctl.length; i += 2) {
    const b = ctl[i];
    const e = ctl[i + 1] ?? null;
    const stage = b.stage;
    const idx = pairs.length;
    if (b.type !== 'stage-begin' || stage !== STAGES[idx]) { errors.push('stage-out-of-order'); break; }
    if (e && (e.type !== 'stage-end' || e.stage !== stage)) { errors.push('stage-out-of-order'); break; }
    for (const r of [b, e]) {
      if (r && (r.runId !== ids.runId || r.candidateSha !== ids.candidateSha || r.slotId !== ids.slotId)) errors.push('journal-identity-mismatch');
    }
    if ((b.predecessor ?? null) !== (idx === 0 ? null : STAGES[idx - 1])) errors.push('predecessor-mismatch');
    if ((b.predecessorEndHash ?? null) !== (prevEnd ? hashRecord(prevEnd) : null)) errors.push('predecessor-hash-mismatch');
    if (b.prefixSha256 !== prefixHash(records, b.n)) errors.push('prefix-hash-mismatch');
    if (e && !(e.n > b.n)) errors.push('sequence-not-monotonic');
    pairs.push({ stage, begin: b, end: e });
    prevEnd = e;
    if (!e) break;
  }
  return { pairs, errors: [...new Set(errors)] };
}

/**
 * Verify the journal prefix before accepting `stage`. Returns the begin contract
 * { predecessor, predecessorEndHash, prefixSha256 } or throws. No repeat, skip or resume.
 */
export function verifyPrefix(records, stage, ids) {
  const idx = STAGES.indexOf(stage);
  if (idx < 0) throw refuse('args-invalid', 'Unknown stage.');
  if (idx === 0) {
    if (records.length !== 0) throw refuse('stage-already-recorded', 'preflight requires a new journal.');
    return { predecessor: null, predecessorEndHash: null, prefixSha256: prefixHash(records, 0) };
  }
  if (records.length === 0) throw refuse('stage-prefix-missing', 'No verified prior prefix.');
  const { pairs, errors } = controlStructure(records, ids);
  if (errors.length > 0) throw refuse(errors[0], `Journal prefix invalid: ${errors.join(',')}`);
  if (pairs.some((p) => p.stage === stage)) throw refuse('stage-already-recorded', `Stage ${stage} is already recorded.`);
  if (pairs.length < idx) throw refuse('stage-prefix-missing', 'A predecessor stage is missing; no skipping.');
  if (pairs.length > idx) throw refuse('stage-out-of-order');
  if (pairs.some((p) => !p.end)) throw refuse('stage-uncertain-start', 'A prior stage has begun without an end; no resume.');
  if (pairs.some((p) => p.end.outcome !== 'PASS' || p.end.halt === true)) throw refuse('prior-stage-halted', 'A prior stage failed; stop.');
  for (const p of pairs) {
    const got = records.filter((r) => r.type === 'case' && r.stage === p.stage && r.n > p.begin.n && r.n < p.end.n).map((r) => r.caseId).sort();
    if (!isDeepStrictEqual(got, [...STAGE_CASES[p.stage]].sort())) throw refuse('stage-cases-mismatch', `Stage ${p.stage} case records are not exact.`);
  }
  const last = pairs[pairs.length - 1].end;
  return { predecessor: STAGES[idx - 1], predecessorEndHash: hashRecord(last), prefixSha256: prefixHash(records, records.length) };
}

/** Cross-check the exact `stage-*.begin` markers against the journal. A marker without a complete pair is uncertain. */
export function verifyMarkers(dir, records, ids, fsx = nodeFs) {
  let names;
  try { names = fsx.readdirSync(dir).filter((n) => /^stage-.*\.begin$/.test(n)); } catch { throw refuse('journal-missing'); }
  const { pairs } = controlStructure(records, ids);
  const seen = new Set();
  for (const name of names) {
    const stage = name.slice('stage-'.length, -'.begin'.length);
    const pair = pairs.find((p) => p.stage === stage);
    if (!STAGES.includes(stage) || !pair?.end) throw refuse('stage-marker-uncertain', `Marker ${name} has no complete begin/end pair.`);
    let marker;
    try { marker = JSON.parse(fsx.readFileSync(join(dir, name), 'utf8')); } catch { throw refuse('stage-marker-invalid'); }
    const b = pair.begin;
    const want = { type: 'stage-marker', stage, ...ident(ids), predecessor: b.predecessor, predecessorEndHash: b.predecessorEndHash, prefixSha256: b.prefixSha256 };
    if (!isDeepStrictEqual(marker, want)) throw refuse('stage-marker-mismatch', `Marker ${name} does not match the journal.`);
    seen.add(stage);
  }
  for (const p of pairs) if (!seen.has(p.stage)) throw refuse('stage-marker-missing', `Marker for ${p.stage} is missing.`);
  return seen;
}

// ------------------------------------------------- original Worker evidence

function parseCanonicalLines(text, parse) {
  if (typeof text !== 'string' || (text.length > 0 && !text.endsWith('\n'))) return null;
  const out = [];
  for (const line of text.length === 0 ? [] : text.split('\n').slice(0, -1)) {
    let rec;
    try { rec = parse(line); } catch { return null; }
    if (!isRec(rec) || rec.v !== 1 || rec.n !== out.length || typeof rec.type !== 'string') return null;
    out.push(rec);
  }
  return out;
}

/**
 * Pure, read-only verification of the preserved original Worker campaign (PROOF section 1). `workerApi` is the
 * maintained Worker driver module surface: { completenessOracle, parseStrictJson? }. Never executes code from the
 * Worker root; it only receives the already-read fixed campaign files.
 */
export function verifyOriginalWorker(input, args, workerApi) {
  const reasons = [];
  const fail = (r) => { reasons.push(r); return { ok: false, reasons: [...new Set(reasons)], summary: null, historyJson: null }; };
  const { journalText, receiptText, git } = input ?? {};
  const parse = workerApi?.parseStrictJson ?? JSON.parse;
  if (typeof workerApi?.completenessOracle !== 'function') return fail('worker-oracle-unavailable');
  const records = parseCanonicalLines(journalText, parse);
  if (records === null || records.length === 0) return fail('worker-journal-invalid');
  let receipt;
  try { receipt = parse(receiptText); } catch { return fail('worker-receipt-invalid'); }
  if (!isRec(receipt)) return fail('worker-receipt-invalid');
  if (receipt.schema !== WORKER_SCHEMA) reasons.push('worker-receipt-schema');
  if (receipt.runId !== args.workerRunId) reasons.push('worker-run-mismatch');
  if (!SLOT.test(receipt.instance ?? '') || receipt.instance === args.instance) reasons.push('worker-slot-invalid');
  if (!SHA40.test(receipt.sourceSha ?? '')) reasons.push('worker-sha-invalid');
  if (!isRec(git) || git.clean !== true || git.sourceSha !== receipt.sourceSha) reasons.push('worker-checkout-mismatch');
  if (records.some((r) => r.type === 'stage-begin' && r.runId !== undefined && r.runId !== args.workerRunId)) reasons.push('worker-journal-run-mismatch');
  if (records.some((r) => r.type === 'invalidate')) reasons.push('worker-evidence-invalidated');
  let oracle;
  try { oracle = workerApi.completenessOracle(records); } catch { return fail('worker-oracle-failed'); }
  if (oracle?.overall !== 'PASS' || !Array.isArray(oracle.structural) || oracle.structural.length !== 0) reasons.push('worker-oracle-not-pass');
  if (!Array.isArray(oracle?.cases) || oracle.cases.length !== 17 || !oracle.cases.every((c) => c.outcome === 'PASS')) reasons.push('worker-cases-not-17-pass');
  if (!isDeepStrictEqual(receipt.cases, oracle?.cases) || receipt.overall !== 'PASS' || !isDeepStrictEqual(receipt.structural, [])) reasons.push('worker-receipt-oracle-mismatch');
  const leanAttempts = records.filter((r) => r.type === 'stage-begin' && r.stage === 'lean').map((r) => r.attempt ?? 1);
  const latest = leanAttempts.length > 0 ? Math.max(...leanAttempts) : null;
  const runs = records.filter((r) => r.type === 'case-run' && r.caseId === 'normal' && r.seqKey === 'normal:0' && (r.attempt ?? 1) === latest && r.classification === 'completed' && nonEmpty(r.temporalRunId));
  if (runs.length !== 1) return fail('worker-normal-run-not-unique');
  const run = runs[0];
  const intents = records.filter((r) => r.type === 'case-intent' && r.caseId === 'normal' && r.seqKey === 'normal:0' && (r.attempt ?? 1) === latest && r.missionId === run.missionId);
  if (intents.length !== 1) reasons.push('worker-intent-mismatch');
  const caps = records.filter((r) => r.type === 'history-capture' && r.missionId === run.missionId && (r.attempt ?? 1) === latest);
  if (caps.length !== 1) return fail('worker-history-capture-not-unique');
  const cap = caps[0];
  if (cap.oversized === true || typeof cap.historyJson !== 'string') reasons.push('worker-history-missing');
  else {
    if (Buffer.byteLength(cap.historyJson, 'utf8') !== cap.historyBytes) reasons.push('worker-history-bytes');
    if (sha256(cap.historyJson) !== cap.historySha256) reasons.push('worker-history-hash');
  }
  if (cap.runId !== run.temporalRunId) reasons.push('worker-run-id-mismatch');
  if (!nonEmpty(cap.workflowId) || cap.workflowId !== `${WORKFLOW_ID_PREFIX}${run.missionId}`) reasons.push('worker-workflow-id-mismatch');
  if (reasons.length > 0) return fail(reasons[0]);
  let historyEvents = null;
  try { const h = JSON.parse(cap.historyJson); const ev = Array.isArray(h) ? h : h?.events; if (Array.isArray(ev)) historyEvents = ev.length; } catch { /* count unknown */ }
  return {
    ok: true, reasons: [], historyJson: cap.historyJson,
    summary: {
      baselineSha: receipt.sourceSha, workerRunId: args.workerRunId, workerInstance: receipt.instance,
      journalSha256: sha256(journalText), receiptSha256: sha256(receiptText),
      caseId: 'normal', attempt: latest, seqKey: 'normal:0', missionId: run.missionId, workflowId: cap.workflowId, temporalRunId: run.temporalRunId,
      historySha256: cap.historySha256, historyBytes: cap.historyBytes, historyEvents,
      image: receipt.image ?? null, bundleSha256: receipt.bundleSha256 ?? null, pins: receipt.pins ?? null, pluginSnapshot: receipt.pluginSnapshot ?? null,
    },
  };
}

// ---------------------------------------------- incarnations, privacy, exposure

/** Canonical key of a nine-field serving identity, or null when malformed. */
export function identityKey(i) {
  if (!isRec(i) || !ROLES.includes(i.role)) return null;
  for (const k of IDENTITY_KEYS) {
    if (k === 'restartCount') { if (!Number.isSafeInteger(i[k]) || i[k] < 0) return null; }
    else if (k === 'applicationGeneration') { if (!nonEmpty(i[k]) && !(Number.isSafeInteger(i[k]) && i[k] >= 0)) return null; }
    else if (!nonEmpty(i[k])) return null;
  }
  return JSON.stringify(IDENTITY_KEYS.map((k) => i[k]));
}

/** Expected incarnations: union of every journaled fence and watcher observation, with the stages they were seen in. */
export function expectedIncarnations(records) {
  const map = new Map();
  const malformed = [];
  for (const r of records) {
    const list = r.type === 'stage-begin' || r.type === 'stage-end' ? r.fence?.incarnations : r.type === 'watch-observation' ? r.incarnations : undefined;
    if (list === undefined) continue;
    if (!Array.isArray(list)) { malformed.push(r.stage); continue; }
    for (const i of list) {
      const key = identityKey(i);
      if (key === null) { malformed.push(r.stage); continue; }
      const e = map.get(key) ?? { identity: Object.fromEntries(IDENTITY_KEYS.map((k) => [k, i[k]])), stages: new Set() };
      e.stages.add(r.stage);
      map.set(key, e);
    }
  }
  return { map, malformed };
}

const stageIncarnationKeys = (map, stage, role) => [...map].filter(([, e]) => e.stages.has(stage) && e.identity.role === role).map(([k]) => k);

/** Static reasons per stage about the exact active serving sets (1+1, 1+1 new, 3+1 new). */
export function evaluateActiveIncarnations(records) {
  const { map, malformed } = expectedIncarnations(records);
  const out = new Map();
  const add = (stage, reason) => out.set(stage, [...(out.get(stage) ?? []), reason]);
  for (const stage of malformed) add(stage ?? 'unknown', 'incarnation-malformed');
  for (const [stage, want] of Object.entries(ACTIVE_EXPECTED)) {
    if (!records.some((r) => r.type === 'stage-begin' && r.stage === stage)) continue;
    for (const role of ROLES) if (stageIncarnationKeys(map, stage, role).length !== want[role]) add(stage, `incarnation-count:${role}`);
    if (stage !== 'one') {
      for (const [, e] of map) if (e.stages.has(stage) && [...e.stages].some((s) => s !== stage && s in ACTIVE_EXPECTED)) add(stage, 'incarnation-not-new');
    }
  }
  return out;
}

/** Deterministic full input of a privacy-input record (PROOF 5.1); null when it cannot be reconstructed. */
export function reconstructInput(r) {
  if (!nonEmpty(r?.canary)) return null;
  if (r.kind === 'changed-input') return r.canary;
  if (r.max === true || r.inputBytes === 4096) return r.canary.length > 4096 ? null : 'x'.repeat(4096 - r.canary.length) + r.canary;
  return `synthetic ${r.canary}`;
}

/** Scan strings (token AND full input, deduplicated, nonempty, sorted) plus count and digest. */
export function canarySet(records) {
  const all = [];
  for (const r of records.filter((x) => x.type === 'privacy-input')) {
    if (nonEmpty(r.canary)) all.push(r.canary);
    const input = reconstructInput(r);
    if (nonEmpty(input)) all.push(input);
  }
  const strings = [...new Set(all)].sort();
  return { strings, canaryCount: strings.length, canarySetSha256: sha256(JSON.stringify(strings)) };
}

function privacyInputReasons(records) {
  const inputs = records.filter((r) => r.type === 'privacy-input');
  const reasons = [];
  const counts = {};
  for (const r of inputs) counts[r.kind] = (counts[r.kind] ?? 0) + 1;
  if (!isDeepStrictEqual(Object.fromEntries(Object.entries(counts).sort()), Object.fromEntries(Object.entries(PRIVACY_KIND_COUNTS).sort()))) reasons.push('privacy-inputs-incomplete');
  if (inputs.some((r) => !nonEmpty(r.missionId) || !nonEmpty(r.canary) || !SHA64.test(r.inputSha256 ?? '') || !Number.isSafeInteger(r.inputBytes) || r.inputBytes <= 0)) reasons.push('privacy-input-malformed');
  if (inputs.some((r) => { const i = reconstructInput(r); return i === null || sha256(i) !== r.inputSha256 || Buffer.byteLength(i, 'utf8') !== r.inputBytes; })) reasons.push('privacy-input-mismatch');
  if (new Set(inputs.map((r) => r.canary)).size !== inputs.length || new Set(inputs.map((r) => `${r.kind}|${r.missionId}`)).size !== inputs.length) reasons.push('privacy-input-duplicate');
  return reasons;
}

/** Final per-incarnation privacy evaluation (PROOF 5.1). Static reason codes only. */
export function evaluateFinalPrivacy(records, opts = {}) {
  const reasons = [...privacyInputReasons(records)];
  const set = canarySet(records);
  const { map } = expectedIncarnations(records);
  if (map.size === 0) reasons.push('incarnations-none');
  const streams = new Map();
  for (const r of records.filter((x) => x.type === 'stream')) {
    const k = identityKey(r.identity);
    if (k === null) { reasons.push('stream-identity-invalid'); continue; }
    const list = streams.get(k) ?? [];
    list.push(r);
    streams.set(k, list);
  }
  const scans = new Map();
  for (const r of records.filter((x) => x.type === 'privacy-scan')) {
    const k = identityKey(r.identity);
    if (k === null) { reasons.push('scan-identity-invalid'); continue; }
    if (RAW_KEYS.some((key) => Object.hasOwn(r, key))) reasons.push('scan-raw-field');
    scans.set(k, [...(scans.get(k) ?? []), r]);
  }
  for (const [k, list] of scans) {
    if (list.length > 1) reasons.push('scan-duplicate');
    if (!map.has(k)) reasons.push('scan-extra');
  }
  for (const k of map.keys()) {
    const list = scans.get(k);
    if (!list) { reasons.push('scan-missing'); continue; }
    const s = list[0];
    if (s.hits > 0) reasons.push('canary-in-logs');
    else if (s.ok !== true || s.hits !== 0) reasons.push('scan-failed');
    if (s.canaryCount !== set.canaryCount || s.canarySetSha256 !== set.canarySetSha256 || set.canaryCount === 0) reasons.push('scan-canary-set-mismatch');
    const sl = streams.get(k);
    const last = sl?.[sl.length - 1];
    if (sl?.some((x) => x.status === 'invalid') || (sl && last.status === 'pending')) reasons.push('stream-invalid');
    else if (!last) reasons.push('stream-missing');
    else if (last.status !== 'complete') reasons.push('stream-invalid');
    else if (last.bytes !== s.streamBytes || last.sha256 !== s.streamSha256 || !SHA64.test(s.streamSha256 ?? '')) reasons.push('scan-stream-mismatch');
  }
  if (typeof opts.evaluatePrivacy === 'function' && opts.streamTexts instanceof Map) {
    for (const [k, text] of opts.streamTexts) {
      const s = scans.get(k)?.[0];
      if (typeof text !== 'string') { reasons.push('stream-unreadable'); continue; }
      if (s && (sha256(text) !== s.streamSha256 || Buffer.byteLength(text, 'utf8') !== s.streamBytes)) reasons.push('scan-stream-mismatch');
      const r = opts.evaluatePrivacy(text, set.strings);
      if (r?.ok !== true) reasons.push(r?.hits > 0 ? 'canary-in-logs' : 'scan-failed');
    }
  }
  for (const [k, sl] of streams) if (!map.has(k) && sl.length > 0) reasons.push('stream-extra');
  if (records.some((r) => r.type === 'invalidate' && (!Array.isArray(r.caseIds) || r.caseIds.includes('privacy')))) reasons.push('late-invalidation');
  return { ok: reasons.length === 0, reasons: [...new Set(reasons)], coverage: { incarnations: map.size, canaryCount: set.canaryCount, canarySetSha256: set.canarySetSha256 } };
}

/** Private-exposure reasons per stage (PROOF 5.2): before+after per API incarnation at active stages, inventory elsewhere. */
export function evaluateExposure(records) {
  const out = new Map();
  const add = (stage, reason) => out.set(stage, [...(out.get(stage) ?? []), reason]);
  const exposures = records.filter((r) => r.type === 'private-exposure');
  for (const r of exposures) if (r.ok !== true || (Array.isArray(r.reasons) && r.reasons.length > 0)) add(r.stage, 'private-exposure-failed');
  const { map } = expectedIncarnations(records);
  for (const stage of Object.keys(EXPOSURE_CASE)) {
    if (!records.some((r) => r.type === 'stage-begin' && r.stage === stage)) continue;
    const here = exposures.filter((r) => r.stage === stage);
    if (stage in ACTIVE_EXPECTED) {
      for (const key of stageIncarnationKeys(map, stage, 'api-foundation')) {
        for (const phase of ['before', 'after']) {
          if (!here.some((r) => r.phase === phase && r.ok === true && identityKey(r.identity) === key)) add(stage, `private-exposure-missing:${phase}`);
        }
      }
    } else if (!here.some((r) => r.phase === 'inventory' && r.ok === true)) add(stage, 'private-exposure-missing:inventory');
  }
  return new Map([...out].map(([k, v]) => [k, [...new Set(v)]]));
}

/** Both-role parked custody of a fence (PROOF 3 restore). */
export function verifyParkedCustody(fence) {
  const park = fence?.park;
  if (!isRec(park) || !isRec(park.roles)) return ['park-missing'];
  const reasons = [];
  for (const role of ROLES) {
    const r = park.roles[role];
    if (!isRec(r) || r.desired !== 0 || r.livePods !== 0 || r.terminatingPods !== 0 || r.processes !== 0) reasons.push(`park-custody:${role}`);
  }
  if (park.journalIntact !== true) reasons.push('park-journal-not-intact');
  if (park.shutdownEvidence !== true) reasons.push('park-shutdown-evidence-missing');
  return reasons;
}

// ------------------------------------------------------- completeness oracle

const stageOfCase = (caseId) => Object.keys(STAGE_CASES).find((s) => STAGE_CASES[s].includes(caseId));

/**
 * Final completeness predicate. Missing case => NOT RUN; duplicate, wrong-stage, invalid, invalidated, missing or
 * failed exposure/privacy evidence or non-parked custody => FAIL. Overall PASS only when all 26 cases PASS and the
 * structure is exact. `ids` (runId/candidateSha/slotId) enables the hash-chain check.
 */
export function completenessOracle(records, ids = null, opts = {}) {
  const structural = [];
  if (ids) structural.push(...controlStructure(records, ids).errors);
  const unknown = records.filter((r) => r.type === 'case' && !CASE_IDS.includes(r.caseId)).map((r) => `unknown-case:${r.caseId}`);
  structural.push(...unknown);
  const begins = new Map(records.filter((r) => r.type === 'stage-begin').map((r) => [r.stage, r]));
  const ends = new Map(records.filter((r) => r.type === 'stage-end').map((r) => [r.stage, r]));
  for (const s of begins.keys()) if (!ends.has(s)) structural.push(`truncated-stage:${s}`);
  const active = evaluateActiveIncarnations(records);
  const exposure = evaluateExposure(records);
  const privacy = ends.has('finalize') ? evaluateFinalPrivacy(records, opts) : null;
  const preflightOriginal = ends.get('preflight')?.original ?? null;
  const original = (s) => begins.get(s)?.original ?? null;
  const originalDrift = preflightOriginal !== null && [...begins.keys()].some((s) => s !== 'preflight' && !isDeepStrictEqual(original(s), preflightOriginal));
  const invalidated = (stage, caseId) => records.some((r) => r.type === 'invalidate' && ((r.targetStage ?? r.stage) === stage || r.stage === undefined) && (!Array.isArray(r.caseIds) || r.caseIds.includes(caseId)));
  const { map } = expectedIncarnations(records);
  const badStreamStages = new Set();
  for (const r of records.filter((x) => x.type === 'stream' && x.status === 'invalid')) {
    const e = map.get(identityKey(r.identity));
    for (const s of e?.stages ?? []) badStreamStages.add(s);
  }
  const cases = CASE_IDS.map((caseId) => {
    const stage = stageOfCase(caseId);
    if (!begins.has(stage)) return { caseId, outcome: 'NOT RUN', reasons: ['stage-not-run'] };
    const list = records.filter((r) => r.type === 'case' && r.caseId === caseId);
    if (list.length === 0) return { caseId, outcome: 'NOT RUN', reasons: ['case-absent'] };
    if (list.length > 1) return { caseId, outcome: 'FAIL', reasons: ['case-duplicate'] };
    const rec = list[0];
    const reasons = [...(Array.isArray(rec.reasons) ? rec.reasons : [])];
    let outcome = rec.outcome;
    if (!['PASS', 'FAIL', 'NOT RUN'].includes(outcome)) { outcome = 'FAIL'; reasons.push('outcome-invalid'); }
    if (rec.stage !== stage) reasons.push('case-wrong-stage');
    const end = ends.get(stage);
    if (!end) reasons.push('stage-truncated');
    else if (end.outcome !== 'PASS' || end.halt === true) reasons.push('stage-not-passed');
    else if (end.evidence?.ok !== true) reasons.push('stage-evidence-failed');
    if (EXPOSURE_CASE[stage] === caseId) reasons.push(...(exposure.get(stage) ?? []));
    if (caseId === 'one-admission' || caseId === 'restart-one' || caseId === 'three-admission') reasons.push(...(active.get(stage) ?? []));
    if (PARK_STAGES.includes(stage) && (caseId === STAGE_CASES[stage][0] || caseId === 'cleanup')) {
      if (end) reasons.push(...verifyParkedCustody(end.fence));
    }
    if (caseId === 'privacy') reasons.push(...(privacy?.reasons ?? ['privacy-unevaluated']));
    if (caseId === 'original-worker-matrix' || caseId === 'fresh-slot') { if (originalDrift) reasons.push('original-evidence-drift'); }
    if (invalidated(stage, caseId)) reasons.push('late-invalidation');
    if (badStreamStages.has(stage)) reasons.push('stream-invalidated');
    if (outcome === 'PASS' && reasons.length > 0) outcome = 'FAIL';
    return { caseId, outcome, reasons: [...new Set(reasons)] };
  });
  const overall = structural.length === 0 && cases.every((c) => c.outcome === 'PASS') ? 'PASS' : 'FAIL';
  return { overall, cases, structural: [...new Set(structural)], privacy: privacy?.coverage ?? null };
}

/** SHA-bound summarized receipt: no raw histories, tokens, inputs or logs. */
export function buildReceipt(records, args, { now, privacy = {} }) {
  const oracle = completenessOracle(records, { runId: args.runId, candidateSha: args.candidateSha, slotId: args.instance }, privacy);
  const ends = records.filter((r) => r.type === 'stage-end');
  return {
    schema: RECEIPT_SCHEMA, runId: args.runId, candidateSha: args.candidateSha, slotId: args.instance, workerRunId: args.workerRunId,
    generatedAt: now, original: ends.find((e) => e.stage === 'preflight')?.original ?? null,
    stages: ends.map((e) => ({ stage: e.stage, outcome: e.outcome, halt: e.halt, endHash: hashRecord(e), at: e.at })),
    incarnations: [...expectedIncarnations(records).map.values()].map((e) => e.identity),
    privacy: oracle.privacy, journalSha256: sha256(records.map(lineOf).join('')),
    cases: oracle.cases, structural: oracle.structural, overall: oracle.overall,
  };
}

function writeSummary(dir, fsx, args, records, now, haltedStage) {
  const oracle = completenessOracle(records, { runId: args.runId, candidateSha: args.candidateSha, slotId: args.instance });
  const summary = {
    schema: SUMMARY_SCHEMA, runId: args.runId, candidateSha: args.candidateSha, slotId: args.instance, generatedAt: now,
    overall: 'FAIL', haltedStage, cases: oracle.cases.map((c) => ({ caseId: c.caseId, outcome: c.outcome === 'PASS' ? 'PASS' : c.outcome, reasons: c.reasons })), structural: oracle.structural,
  };
  try { writeExclusiveDurable(fsx, dir, join(dir, 'diagnostic-summary.json'), `${JSON.stringify(summary)}\n`); } catch { /* retained earlier summary */ }
}

// --------------------------------------------------------------- stage runner

function validateStageResult(result, stage) {
  if (!isRec(result) || !isRec(result.fence) || !Array.isArray(result.fence.incarnations) || !Array.isArray(result.cases) || !isRec(result.evidence) || typeof result.evidence.ok !== 'boolean') {
    throw refuse('adapter-result-invalid', 'Adapter result is malformed.');
  }
  const allowed = STAGE_CASES[stage].filter((c) => !(stage === 'preflight' && c === 'original-worker-matrix'));
  const seen = new Set();
  for (const c of result.cases) {
    if (!isRec(c) || !allowed.includes(c.caseId) || seen.has(c.caseId) || !['PASS', 'FAIL', 'NOT RUN'].includes(c.outcome) || !Array.isArray(c.reasons)) {
      throw refuse('adapter-result-invalid', 'Adapter case set is not exact.');
    }
    seen.add(c.caseId);
  }
}

/**
 * Run exactly one stage: lock, verify journal/markers/prefix, observe, marker, begin, effects through the adapter,
 * cases, end. Never repeats, skips or resumes. Returns { stageEnd, cases, overall, halt }.
 */
export async function runStage({ args, adapters, repoRoot, fs: fsx = nodeFs, workerApi, now = () => new Date().toISOString() }) {
  const stage = args.stage;
  if (!STAGES.includes(stage)) throw refuse('args-invalid');
  const ids = { runId: args.runId, candidateSha: args.candidateSha, slotId: args.instance };
  const dir = stage === 'preflight' ? createCampaign(repoRoot, args.runId, fsx) : campaignDir(repoRoot, args.runId);
  if (!fsx.existsSync(journalPath(dir))) throw refuse('journal-missing', 'Campaign journal is missing; only preflight creates it.');
  const release = acquireLock(dir, 'campaign.lock', fsx);
  let handle = null;
  try {
    const records = readCampaignJournal(dir, fsx);
    verifyMarkers(dir, records, ids, fsx);
    const prefix = verifyPrefix(records, stage, ids);
    // Pre-handoff checks: refusal here has no effect and journals nothing.
    const originalInput = await adapters.readOriginalWorker(args);
    const original = verifyOriginalWorker(originalInput, args, workerApi);
    let originalRef = null;
    if (stage !== 'preflight') {
      const kept = controlStructure(records, ids).pairs[0]?.end?.original;
      if (!original.ok || !isDeepStrictEqual(original.summary, kept)) throw refuse('original-evidence-drift', 'Original Worker evidence changed or is invalid.');
      originalRef = kept;
    }
    const beginFence = await adapters.observeFence({ args, stage, records: Object.freeze([...records]) });
    if (!isRec(beginFence) || !Array.isArray(beginFence.incarnations)) throw refuse('fence-invalid', 'Observed fence is malformed.');
    // Durable marker, then begin, before any effect.
    writeExclusiveDurable(fsx, dir, markerPath(dir, stage), `${JSON.stringify({ type: 'stage-marker', stage, ...ids, ...prefix })}\n`);
    handle = openJournal(dir, fsx);
    const begin = { type: 'stage-begin', stage, ...ids, ...prefix, at: now(), fence: beginFence, ...(originalRef ? { original: originalRef } : {}) };
    handle.append(begin);
    const ctx = {
      args, stage, records: Object.freeze([...records]), original, beginFence,
      append: (rec) => {
        if (!isRec(rec) || !APPENDABLE_TYPES.includes(rec.type)) throw refuse('append-type-refused', 'Record type is not appendable.');
        handle.append({ ...rec, stage });
      },
    };
    let result;
    let adapterFailure = null;
    try {
      result = await adapters[STAGE_METHOD[stage]](ctx);
      validateStageResult(result, stage);
    } catch (e) { adapterFailure = e?.code ?? 'adapter-error'; result = null; }
    const all = readCampaignJournal(dir, fsx);
    const provided = new Map((result?.cases ?? []).map((c) => [c.caseId, c]));
    if (stage === 'preflight') {
      provided.set('original-worker-matrix', original.ok
        ? { caseId: 'original-worker-matrix', outcome: 'PASS', reasons: [], detail: { journalSha256: original.summary.journalSha256, receiptSha256: original.summary.receiptSha256 } }
        : { caseId: 'original-worker-matrix', outcome: 'FAIL', reasons: original.reasons });
    }
    let popts = {};
    if (stage === 'finalize' && typeof workerApi?.evaluatePrivacy === 'function' && typeof adapters.readRetainedStream === 'function') {
      const streamTexts = new Map();
      for (const [k, e] of expectedIncarnations(all).map) streamTexts.set(k, await adapters.readRetainedStream(e.identity).catch(() => null));
      popts = { evaluatePrivacy: workerApi.evaluatePrivacy, streamTexts };
    }
    const rawCases = STAGE_CASES[stage].map((caseId) => provided.get(caseId) ?? { caseId, outcome: 'NOT RUN', reasons: [adapterFailure ? `adapter-failed:${adapterFailure}` : 'case-absent'] });
    const afterFence = result?.fence ?? beginFence;
    const draftEnd = {
      type: 'stage-end', stage, ...ids, at: now(), fence: afterFence, evidence: result?.evidence ?? { ok: false, reasons: [adapterFailure ?? 'no-result'] },
      ...(stage === 'preflight' && original.ok ? { original: original.summary } : {}),
    };
    const draftOk = !adapterFailure && result.halt !== true && draftEnd.evidence.ok === true && rawCases.every((c) => c.outcome === 'PASS');
    const prospective = [...all, ...rawCases.map((c) => ({ type: 'case', stage, ...c })), { ...draftEnd, outcome: draftOk ? 'PASS' : 'FAIL', halt: !draftOk, n: all.length + rawCases.length }];
    const judged = completenessOracle(prospective, null, popts).cases.filter((c) => STAGE_CASES[stage].includes(c.caseId));
    const finalOk = draftOk && judged.every((c) => c.outcome === 'PASS');
    for (const c of rawCases) {
      const j = judged.find((x) => x.caseId === c.caseId);
      handle.append({ type: 'case', stage, caseId: c.caseId, outcome: c.outcome === 'PASS' && j.outcome !== 'PASS' ? 'FAIL' : c.outcome, reasons: [...new Set([...c.reasons, ...j.reasons])], detail: c.detail ?? {} });
    }
    const stageEnd = {
      ...draftEnd, outcome: finalOk ? 'PASS' : 'FAIL', halt: !finalOk,
      caseVerdicts: Object.fromEntries(judged.map((c) => [c.caseId, c.outcome])),
    };
    handle.append(stageEnd);
    const journal = readCampaignJournal(dir, fsx);
    let overall = null;
    if (!finalOk) writeSummary(dir, fsx, args, journal, now(), stage);
    else if (stage === 'finalize') {
      const receipt = buildReceipt(journal, args, { now: now(), privacy: popts });
      overall = receipt.overall;
      if (overall === 'PASS') writeExclusiveDurable(fsx, dir, join(dir, 'receipt.json'), `${JSON.stringify(receipt)}\n`);
      else writeSummary(dir, fsx, args, journal, now(), stage);
    }
    return { stageEnd, cases: judged, overall, halt: stageEnd.halt || (stage === 'finalize' && overall !== 'PASS') };
  } finally {
    handle?.close();
    release();
  }
}

/** Separate read-only watcher operation: own `watch.lock`, valid prefix through compatibility, no stage receipt. */
export async function runWatch({ args, adapters, repoRoot, fs: fsx = nodeFs }) {
  const ids = { runId: args.runId, candidateSha: args.candidateSha, slotId: args.instance };
  const dir = campaignDir(repoRoot, args.runId);
  const release = acquireLock(dir, 'watch.lock', fsx);
  try {
    const records = readCampaignJournal(dir, fsx);
    verifyMarkers(dir, records, ids, fsx);
    const { pairs, errors } = controlStructure(records, ids);
    if (errors.length > 0 || pairs.length !== 3 || pairs.some((p) => !p.end || p.end.outcome !== 'PASS')) throw refuse('watch-prefix-invalid', 'Watch needs exactly preflight..compatibility passed.');
    const res = await adapters.watch({ args, records: Object.freeze([...records]) });
    if (!isRec(res) || typeof res.ok !== 'boolean') throw refuse('adapter-result-invalid');
    return res;
  } finally { release(); }
}

// ------------------------------------------------------------------------ CLI

const defaultRepoRoot = () => fileURLToPath(new URL('../../../', import.meta.url));

async function loadNative() { return import('./foundation-qualification-native.mjs'); }

async function loadWorkerApi() { return import('../../agent-worker/test/qualification.mjs'); }

/**
 * Entry. `adapterFactory(args, env)` is injected by tests/T02 wrappers; the native module is dynamically imported
 * only when it is absent. `deps.authorizeProof` is REQUIRED (or the native module's own export) and must return
 * exactly true; there is no default-true.
 */
export async function main(argv, adapterFactory, deps = {}) {
  let args;
  try { args = parseArgs(argv); } catch (e) { return { exitCode: 2, line: JSON.stringify({ refused: e.code ?? 'error' }) }; }
  try {
    const repoRoot = deps.repoRoot ?? defaultRepoRoot();
    const fsx = deps.fs ?? nodeFs;
    let factory = adapterFactory;
    let authorizeProof = deps.authorizeProof;
    if (typeof factory !== 'function') {
      const native = await loadNative();
      factory = native.createNativeAdapters;
      authorizeProof ??= native.authorizeProof;
    }
    if (typeof authorizeProof !== 'function' || authorizeProof({ qualificationRunId: args.runId, candidateSha: args.candidateSha, slotId: args.instance }) !== true) {
      throw refuse('api-proof-unauthorized', 'Proof is not authorized for this campaign, slot and artifact.');
    }
    const adapters = await factory(args, { repoRoot, campaignDir: campaignDir(repoRoot, args.runId), fs: fsx, authorizeProof });
    if (args.stage === WATCH) {
      const res = await runWatch({ args, adapters, repoRoot, fs: fsx });
      return { exitCode: res.ok ? 0 : 1, line: JSON.stringify({ stage: WATCH, ok: res.ok }) };
    }
    const workerApi = deps.workerApi ?? await loadWorkerApi();
    const res = await runStage({ args, adapters, repoRoot, fs: fsx, workerApi, now: deps.now });
    const outcomes = Object.fromEntries(res.cases.map((c) => [c.caseId, c.outcome]));
    return { exitCode: res.halt ? 1 : 0, line: JSON.stringify({ stage: args.stage, outcomes, halt: res.halt, overall: res.overall }) };
  } catch (e) {
    return { exitCode: 1, line: JSON.stringify({ refused: e.code ?? 'error' }) };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((r) => { process.stdout.write(`${r.line}\n`); process.exitCode = r.exitCode; });
}
