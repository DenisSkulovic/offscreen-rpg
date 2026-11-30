/**
 * Read-only shutdown/evidence watcher for the WR-E1-06 native campaign.
 *
 *   node apps/agent-worker/test/qualification-watch.mjs --instance dev-N --run-id UUID \
 *        --authorize-live worker-runtime-e1
 *
 * Start it in its own terminal after the `initial` stage created the run journal and
 * BEFORE the first owner activation; leave it running until after `finalize`. It only
 * reads: one `kubectl get --raw` pod watch (bounded) and one `kubectl logs -f` per
 * observed pod UID. It never starts, stops, scales, patches, deletes or execs anything,
 * so the owner park/stop commands stay the only mutators and no finalizer or
 * deletion-blocking trick is involved. Evidence is appended to the private 0600 run
 * directory (`watch.jsonl`, `logs-<pod-uid>.log`) and is the primary source for the
 * shutdown predicates once a Pod has disappeared. Importing this module has no side
 * effects; every process seam is injectable.
 */

import * as nodeFs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawn as nodeSpawn, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readRunJournal } from '../../../tools/dev-environments/src/application/dev-agent-proof-session.mjs';
import { readProcessStartTicks } from '../../../tools/dev-environments/src/domain/dev-process-identity.mjs';

export const AUTHORIZATION_TOKEN = 'worker-runtime-e1';
export const CONTEXT = 'kind-offscreen-dev';
export const WATCH_SECONDS = 1500;
export const MAX_LOG_BYTES = 4 * 1024 * 1024;
export const MAX_LINE_BYTES = 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const POD_NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;

export class WatchError extends Error {
  constructor(code) { super(code); this.name = 'WatchError'; this.code = code; }
}

export function parseArgs(argv) {
  const flags = ['instance', 'run-id', 'authorize-live'];
  if (!Array.isArray(argv) || argv.length !== 6) throw new WatchError('args-invalid');
  const got = {};
  for (let i = 0; i < argv.length; i += 2) {
    const name = String(argv[i]).startsWith('--') ? argv[i].slice(2) : null;
    if (!flags.includes(name) || Object.hasOwn(got, name) || typeof argv[i + 1] !== 'string' || argv[i + 1].startsWith('--')) throw new WatchError('args-invalid');
    got[name] = argv[i + 1];
  }
  if (got['authorize-live'] !== AUTHORIZATION_TOKEN) throw new WatchError('authorization-refused');
  if (!/^dev-[1-9][0-9]*$/.test(got.instance) || !UUID.test(got['run-id'])) throw new WatchError('args-invalid');
  return Object.freeze({ instance: got.instance, runId: got['run-id'] });
}

/** Compact, bounded record of one pod watch event. No env, no spec beyond identity and status. */
export function summarizePodEvent(event, at) {
  const pod = event?.object;
  const uid = pod?.metadata?.uid;
  if (typeof uid !== 'string' || !UUID.test(uid) || typeof pod.metadata?.name !== 'string' || !POD_NAME.test(pod.metadata.name)) return null;
  const cs = (pod.status?.containerStatuses ?? []).find((c) => c?.name === 'agent-worker');
  const t = cs?.state?.terminated ?? null;
  const last = cs?.lastState?.terminated ?? null;
  const term = (x) => (x ? { exitCode: x.exitCode ?? null, signal: x.signal ?? null, reason: x.reason ?? null, startedAt: x.startedAt ?? null, finishedAt: x.finishedAt ?? null } : null);
  return {
    at, type: String(event.type), uid, name: pod.metadata.name, node: pod.spec?.nodeName ?? null, phase: pod.status?.phase ?? null,
    deletionTimestamp: pod.metadata.deletionTimestamp ?? null,
    deletionGracePeriodSeconds: pod.metadata.deletionGracePeriodSeconds ?? null,
    ready: (pod.status?.conditions ?? []).some((c) => c.type === 'Ready' && c.status === 'True') && cs?.ready === true,
    running: cs?.state?.running !== undefined, containerId: String(cs?.containerID ?? '').replace(/^[a-z]+:\/\//, '') || null,
    restartCount: cs?.restartCount ?? null, terminated: term(t), lastTerminated: term(last),
  };
}

// ------------------------------------------------------------ custody files

export const CLAIM_FILE = 'watch-owner.json';
export const STATE_FILE = 'watch-state.json';
export const WATCH_STATES = Object.freeze(['running', 'invalid', 'closed-after-finalize']);
export const META_STATES = Object.freeze(['pending', 'complete', 'invalid']);
export const metaFile = (uid) => `logs-${uid}.meta.json`;
export const logFile = (uid) => `logs-${uid}.log`;
const CONTAINER = 'agent-worker';
const sha256Of = (bytes) => createHash('sha256').update(bytes).digest('hex');
const isRec = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Atomic private JSON write (temp file + fsync + rename). Throws on any failure. */
export function writePrivateJson(fsx, file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  const fd = fsx.openSync(tmp, 'w', 0o600);
  try { fsx.writeSync(fd, `${JSON.stringify(value)}\n`); fsx.fsyncSync(fd); } finally { fsx.closeSync(fd); }
  fsx.chmodSync(tmp, 0o600);
  fsx.renameSync(tmp, file);
}

/**
 * Strict read of the custody claim and state. Never throws: returns {claim,state,problem}. Missing, malformed or
 * mismatched files are a `problem`; the caller must not treat them as a running watcher.
 */
export function readWatcherCustody(fsx, runDir, { runId, instance }) {
  const parse = (name) => {
    const file = join(runDir, name);
    if (!fsx.existsSync(file)) return { absent: true };
    try { const v = JSON.parse(fsx.readFileSync(file, 'utf8')); return isRec(v) ? { value: v } : { bad: true }; } catch { return { bad: true }; }
  };
  const c = parse(CLAIM_FILE);
  const s = parse(STATE_FILE);
  if (c.absent && s.absent) return { claim: null, state: null, problem: null, legacy: true };
  if (c.absent || c.bad) return { claim: null, state: null, problem: 'watcher-claim-invalid', legacy: false };
  const k = c.value;
  if (!(Object.keys(k).length === 5 && k.format === 1 && k.runId === runId && k.instance === instance && Number.isInteger(k.pid) && k.pid > 0 && typeof k.processStartTicks === 'string' && /^(0|[1-9][0-9]*)$/.test(k.processStartTicks))) {
    return { claim: null, state: null, problem: 'watcher-claim-invalid', legacy: false };
  }
  if (s.absent || s.bad) return { claim: k, state: null, problem: 'watcher-state-invalid', legacy: false };
  const st = s.value;
  if (!(Object.keys(st).length === 4 && st.format === 1 && st.runId === runId && st.instance === instance && WATCH_STATES.includes(st.state))) {
    return { claim: k, state: null, problem: 'watcher-state-invalid', legacy: false };
  }
  return { claim: k, state: st.state, problem: null, legacy: false };
}

/**
 * True only when the run journal is valid, every begun stage has its end, the last record is this run's non-halted
 * finalize end with ok evidence and no finalize invalidation, and a parseable matching receipt exists. Never throws.
 */
export function finalizeReceiptValid(fsx, runDir, { runId, instance }) {
  try {
    const journal = readRunJournal(join(runDir, 'journal.jsonl'), fsx);
    if (!journal.ok) return false;
    const recs = journal.records;
    const last = recs[recs.length - 1];
    if (last?.type !== 'stage-end' || last.stage !== 'finalize' || last.runId !== runId || last.halt !== false || last.evidence?.ok !== true) return false;
    if (recs.some((r) => r.type === 'invalidate' || r.type === 'window-exhausted')) return false;
    if (recs.filter((r) => r.type === 'stage-begin').length !== recs.filter((r) => r.type === 'stage-end').length) return false;
    const receiptFile = join(runDir, 'receipt.json');
    if (!fsx.existsSync(receiptFile)) return false;
    const receipt = JSON.parse(fsx.readFileSync(receiptFile, 'utf8'));
    return isRec(receipt) && receipt.runId === runId && receipt.instance === instance && Array.isArray(receipt.cases) && receipt.cases.length > 0 && Array.isArray(receipt.structural);
  } catch { return false; }
}

/**
 * @param {{ instance: string, runId: string }} args
 * @param {{ repoRoot?: string, spawn?: Function, fs?: object, now?: () => string, onRecord?: (r: object) => void, signal?: AbortSignal,
 *   readPod?: (name: string, ctx: { namespace: string }) => Promise<object | null>, processIdentity?: () => ({ pid: number, processStartTicks: string | null }),
 *   finalized?: () => boolean, maxLogBytes?: number }} [deps]
 * @returns {Promise<{ records: number, followers: number, exit: number | null, state: string }>}
 */
export async function runWatcher(args, deps = {}) {
  const repoRoot = resolve(deps.repoRoot ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'));
  const fsx = deps.fs ?? nodeFs;
  const spawn = deps.spawn ?? nodeSpawn;
  const now = deps.now ?? (() => new Date().toISOString());
  const maxLog = deps.maxLogBytes ?? MAX_LOG_BYTES;
  const runDir = join(repoRoot, '.offscreen', 'qualification', args.runId);
  const journalPath = join(runDir, 'journal.jsonl');
  if (!fsx.existsSync(journalPath)) throw new WatchError('journal-missing');
  const journal = readRunJournal(journalPath, fsx);
  const first = journal.records[0];
  if (!journal.ok) throw new WatchError('journal-invalid');
  if (!first || first.type !== 'stage-begin' || first.stage !== 'initial' || first.runId !== args.runId) throw new WatchError('control-record-mismatch');
  // No prior evidence of any kind may exist; there is no resume or reinitialization.
  if (fsx.readdirSync(runDir).some((n) => n === CLAIM_FILE || n === STATE_FILE || n === 'watch.jsonl' || /^logs-.*\.(log|meta\.json)$/.test(n))) throw new WatchError('prior-watch-evidence');
  const identity = (deps.processIdentity ?? (() => ({ pid: process.pid, processStartTicks: readProcessStartTicks(process.pid) })))();
  if (!identity || !Number.isInteger(identity.pid) || typeof identity.processStartTicks !== 'string') throw new WatchError('process-identity-unavailable');
  // The exclusive create is decisive: the loser has opened, appended and spawned nothing.
  let fd;
  try { fd = fsx.openSync(join(runDir, CLAIM_FILE), 'wx', 0o600); } catch { throw new WatchError('claim-exists'); }
  try {
    fsx.writeSync(fd, `${JSON.stringify({ format: 1, runId: args.runId, instance: args.instance, pid: identity.pid, processStartTicks: identity.processStartTicks })}\n`);
    fsx.fsyncSync(fd);
  } finally { fsx.closeSync(fd); }
  const stateRec = (state) => ({ format: 1, runId: args.runId, instance: args.instance, state });
  let state = 'running';
  const setState = (next) => { try { writePrivateJson(fsx, join(runDir, STATE_FILE), stateRec(next)); return true; } catch { return false; } };
  let published = true; // false when the invalid (or closed) state could not be written: the live claimant must not outlive it
  let terminate = () => {};
  if (!setState('running')) { throw new WatchError('state-write-failed'); }

  const namespace = `offscreen-${args.instance}`;
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, KUBECONFIG: process.env.KUBECONFIG };
  const watchFile = join(runDir, 'watch.jsonl');
  const readPod = deps.readPod ?? (async (name) => {
    const r = spawnSync('kubectl', ['--context', CONTEXT, '-n', namespace, 'get', 'pod', name, '-o', 'json', '--request-timeout=10s'], { encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024, shell: false, env });
    if (r.status !== 0) return null;
    try { return JSON.parse(r.stdout); } catch { return null; }
  });
  const followers = new Map(); // uid -> follower record
  const nameToUid = new Map();
  let records = 0;
  let buffer = Buffer.alloc(0);
  let chain = Promise.resolve();
  let stopped = false;
  const lastRows = new Map(); // uid -> last summarized rows

  const invalidateCampaign = () => {
    if (state === 'invalid') return;
    state = 'invalid';
    // Sticky in memory even if this write fails; no later row resets it. A failed publication must not leave a live
    // claimant advertising `running`: stop the watch and every follower and end the process.
    if (!setState('invalid')) published = false;
    for (const f of followers.values()) invalidateFollower(f);
    if (!published) terminate();
  };
  const writeMeta = (f, st) => {
    const bytes = f.size;
    writePrivateJson(fsx, join(runDir, metaFile(f.uid)), { format: 1, uid: f.uid, name: f.name, node: f.node, containerId: f.containerId, restartCount: f.restartCount, bytes, sha256: f.hash.copy().digest('hex'), state: st });
  };
  function invalidateFollower(f) {
    if (f.meta === 'complete') return;
    f.invalid = true;
    if (f.child && !f.closed) { try { f.child.kill('SIGTERM'); } catch { /* gone */ } }
    if (f.meta !== 'invalid') { f.meta = 'invalid'; try { writeMeta(f, 'invalid'); } catch { /* campaign state carries the failure */ } }
  }
  const sameId = (f, r) => (r.name === f.name) && (r.node === null || r.node === undefined || r.node === f.node) && r.containerId === f.containerId && r.restartCount === f.restartCount;
  const tryComplete = (f) => {
    if (f.meta !== 'pending' || f.invalid || state !== 'running' || !f.logClosed || !f.terminal) return;
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(f.chunks)); } catch { invalidateFollower(f); return; }
    const gens = new Set();
    for (const line of text.split('\n')) {
      if (!line.startsWith('{')) continue;
      try { const o = JSON.parse(line); if (isRec(o) && o.event === 'startup') gens.add(o.generation); } catch { /* not a diagnostic line */ }
    }
    if (gens.size !== 1 || typeof [...gens][0] !== 'string' || [...gens][0] === '') { invalidateFollower(f); return; }
    try { writeMeta(f, 'complete'); f.meta = 'complete'; } catch { invalidateFollower(f); invalidateCampaign(); }
  };

  const follow = async (rec) => {
    const uid = rec.uid;
    if (followers.has(uid)) return;
    if (nameToUid.has(rec.name) && nameToUid.get(rec.name) !== uid && followers.get(nameToUid.get(rec.name)).meta === 'pending') { invalidateCampaign(); return; }
    let pod = null;
    try { pod = await readPod(rec.name, { namespace }); } catch { pod = null; }
    if (!pod) return; // unestablished: nothing recorded, a later Running row may retry
    const cs = (pod.status?.containerStatuses ?? []).find((c) => c?.name === CONTAINER);
    const containerId = String(cs?.containerID ?? '').replace(/^[a-z]+:\/\//, '');
    const exact = pod.metadata?.uid === uid && pod.metadata?.name === rec.name && !pod.metadata?.deletionTimestamp && pod.spec?.nodeName === rec.node &&
      cs?.state?.running !== undefined && containerId !== '' && containerId === rec.containerId && cs.restartCount === rec.restartCount;
    if (!exact) { if (pod.metadata?.uid === uid) invalidateCampaign(); return; }
    if (state !== 'running' || stopped) return;
    const f = { uid, name: rec.name, node: rec.node, containerId, restartCount: rec.restartCount, size: 0, hash: createHash('sha256'), chunks: [], meta: 'pending', invalid: false, logClosed: false, terminal: false, closed: false, child: null };
    followers.set(uid, f);
    nameToUid.set(rec.name, uid);
    const file = join(runDir, logFile(uid));
    try { writeMeta(f, 'pending'); const lfd = fsx.openSync(file, 'wx', 0o600); fsx.closeSync(lfd); } catch { invalidateFollower(f); invalidateCampaign(); return; }
    const child = spawn('kubectl', ['--context', CONTEXT, '-n', namespace, 'logs', '-f', rec.name, '-c', CONTAINER, '--tail=-1'], { stdio: ['ignore', 'pipe', 'ignore'], shell: false, env });
    f.child = child;
    child.stdout?.on('data', (d) => {
      if (f.invalid || f.meta === 'complete') return;
      const buf = Buffer.isBuffer(d) ? d : Buffer.from(d);
      if (f.size + buf.length > maxLog) { invalidateFollower(f); invalidateCampaign(); return; }
      try { fsx.appendFileSync(file, buf, { mode: 0o600 }); fsx.chmodSync(file, 0o600); } catch { invalidateFollower(f); invalidateCampaign(); return; }
      f.size += buf.length; f.hash.update(buf); f.chunks.push(buf);
    });
    child.on?.('error', () => { f.closed = true; invalidateFollower(f); invalidateCampaign(); });
    child.on?.('close', (code, signal) => {
      f.closed = true;
      if (f.invalid) return;
      if (code !== 0 || (signal !== null && signal !== undefined)) { invalidateFollower(f); invalidateCampaign(); return; }
      f.logClosed = true;
      tryComplete(f);
    });
  };

  const handleRow = (rec) => {
    try { fsx.appendFileSync(watchFile, `${JSON.stringify(rec)}\n`, { mode: 0o600 }); fsx.chmodSync(watchFile, 0o600); } catch { invalidateCampaign(); return null; }
    records += 1;
    deps.onRecord?.(rec);
    const f = followers.get(rec.uid);
    if (f && !sameId(f, rec) && !(rec.containerId === null && rec.restartCount === null)) { invalidateFollower(f); invalidateCampaign(); return null; }
    if (f) {
      if (rec.terminated && sameId(f, rec)) { f.terminal = true; tryComplete(f); }
      return null;
    }
    if (rec.phase === 'Running' && !rec.deletionTimestamp && rec.running && rec.containerId && Number.isInteger(rec.restartCount) && rec.node) return rec;
    return null;
  };

  return new Promise((done) => {
    const watch = spawn('kubectl', ['--context', CONTEXT, 'get', '--raw',
      `/api/v1/namespaces/${namespace}/pods?watch=1&labelSelector=app%3Dagent-worker&timeoutSeconds=${WATCH_SECONDS}`],
    { stdio: ['ignore', 'pipe', 'ignore'], shell: false, env });
    let aborted = false;
    const finish = (exit) => {
      if (stopped) return;
      stopped = true;
      chain = chain.then(async () => {
        const fin = (deps.finalized ?? (() => finalizeReceiptValid(fsx, runDir, args)))();
        const normal = fin === true && state === 'running';
        for (const f of followers.values()) {
          if (f.child && !f.closed) { try { f.child.kill('SIGTERM'); } catch { /* gone */ } }
          if (f.meta === 'pending' && (!f.logClosed || !normal)) invalidateFollowerForce(f);
        }
        if (normal) {
          if (!setState('closed-after-finalize')) { state = 'invalid'; published = setState('invalid'); } else state = 'closed-after-finalize';
        } else {
          invalidateCampaign();
          if (!published && setState('invalid')) published = true; // one more attempt now that everything is stopped
        }
        done({ records, followers: followers.size, exit, state, published });
      });
    };
    terminate = () => { try { watch.kill('SIGTERM'); } catch { /* gone */ } finish(null); };
    function invalidateFollowerForce(f) { f.invalid = true; f.meta = 'invalid'; try { writeMeta(f, 'invalid'); } catch { /* sticky campaign state */ } }
    const decoder = new TextDecoder('utf-8', { fatal: true });
    watch.stdout?.on('data', (d) => {
      if (stopped) return;
      buffer = Buffer.concat([buffer, Buffer.isBuffer(d) ? d : Buffer.from(d)]);
      const lines = [];
      let nl;
      while ((nl = buffer.indexOf(0x0a)) >= 0) { lines.push(buffer.subarray(0, nl)); buffer = buffer.subarray(nl + 1); }
      if (buffer.length > MAX_LINE_BYTES) { buffer = Buffer.alloc(0); invalidateCampaign(); return; }
      const todo = [];
      for (const raw of lines) {
        if (state !== 'running') break;
        if (raw.length === 0) continue;
        if (raw.length > MAX_LINE_BYTES) { invalidateCampaign(); break; }
        let parsed;
        try { parsed = JSON.parse(decoder.decode(raw)); } catch { invalidateCampaign(); break; }
        if (!isRec(parsed) || parsed.type === 'ERROR') { invalidateCampaign(); break; }
        const rec = summarizePodEvent(parsed, now());
        if (!rec) continue; // well-formed, irrelevant event
        const start = handleRow(rec);
        if (start) todo.push(start);
      }
      if (todo.length > 0) chain = chain.then(async () => { for (const r of todo) { if (state === 'running' && !stopped) await follow(r); } });
    });
    watch.on?.('error', () => finish(null));
    watch.on?.('close', (code) => finish(code));
    deps.signal?.addEventListener?.('abort', () => { aborted = true; try { watch.kill('SIGTERM'); } catch { /* gone */ } });
    void aborted;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { process.stdout.write(`${JSON.stringify({ refused: e.code ?? 'error' })}\n`); process.exit(2); }
  const abort = new AbortController();
  process.on('SIGINT', () => abort.abort());
  process.on('SIGTERM', () => abort.abort());
  runWatcher(args, { signal: abort.signal, onRecord: (r) => process.stdout.write(`${JSON.stringify({ pod: r.uid, phase: r.phase, ready: r.ready, deleting: r.deletionTimestamp !== null })}\n`) })
    .then((r) => { process.stdout.write(`${JSON.stringify({ watcher: 'stopped', ...r })}\n`); process.exit(r.state === 'closed-after-finalize' && r.published === true ? 0 : 1); }, (e) => { process.stdout.write(`${JSON.stringify({ refused: e.code ?? 'error' })}\n`); process.exit(1); });
}
