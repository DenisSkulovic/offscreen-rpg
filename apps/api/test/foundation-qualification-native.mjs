/**
 * API-E1-18 T02 native adapters for `foundation-qualification.mjs` (ABI in that file's header).
 * No effect on import. Every native effect goes through injectable seams (`deps.run`, `deps.owners`, `deps.fs`,
 * `deps.now`, `deps.sleep`) so T03 can fake them. No provider, no arbitrary exec, no scale/delete, no retry.
 * Static failure codes only in evidence.
 */

import * as nodeFs from 'node:fs';
import { spawn as nodeSpawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { CANONICAL_WORKLOADS, CANONICAL_SERVICES, evaluatePrivacy } from '../../agent-worker/test/qualification.mjs';
import { readWatcherCustody, writePrivateJson, CLAIM_FILE, STATE_FILE, metaFile, logFile } from '../../agent-worker/test/qualification-watch.mjs';
import { canarySet, expectedIncarnations, identityKey } from './foundation-qualification.mjs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defaultRun, NativeAdapterError, CONTEXT, EXEC_TIMEOUT_MS, SAMPLE_INTERVAL_MS, parseSample, parseKeyValues, parseQuantity, eventTypeName } from '../../agent-worker/test/qualification-native.mjs';
import { buildReplayCommand, REPLAY_BOUND_MS, workingSet, nearestRank, evaluateTrend } from '../../agent-worker/test/qualification.mjs';

export const API_ROLE = 'api-foundation';
export const WORKER_ROLE = 'agent-worker';
export const PREPARE_BOUND_MS = 15 * 60_000;
export const REPLAY_FIELDS = Object.freeze(['bundleSha256', 'historyEvents', 'ok', 'physicalInvocations', 'workflowId']);
/** The only two artifact-preparation argv arrays (PROOF 2); the slot is the sole interpolated value. */
export const PREPARE_ARGV = Object.freeze((slot) => Object.freeze([
  Object.freeze({ file: 'candidate-worker.json', argv: Object.freeze(['bash', 'infra/images/development/load-dev-slot-image.sh', '--agent-artifact', slot]) }),
  Object.freeze({ file: 'candidate-api.json', argv: Object.freeze(['bash', 'infra/images/development/load-dev-slot-image.sh', '--api-foundation-artifact', slot]) }),
]));
export { NativeAdapterError };

const SHA64 = /^[0-9a-f]{64}$/;
const IMAGE_ID = /^sha256:[0-9a-f]{64}$/;
const sha256 = (d) => createHash('sha256').update(d).digest('hex');
const isRec = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const refuse = (code) => new NativeAdapterError(code);
const canonJson = (v) => (Array.isArray(v) ? `[${v.map(canonJson).join(',')}]` : isRec(v) ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonJson(v[k])}`).join(',')}}` : JSON.stringify(v));
const isDeepEq = (a, b) => canonJson(a) === canonJson(b);
const stripScheme = (id) => String(id ?? '').replace(/^[a-z0-9]+:\/\//, '');


/**
 * Fixed read-only socket inspection executed INSIDE the API container (PROOF 5.2). Self-contained: its source text is the
 * exact `node -e` literal. Reads /proc/net/tcp, /proc/net/tcp6 (<=256KiB each) and PID 1 fds (<=4096), re-reads the
 * tables after the fd scan, and reports only counts, loopback/PID1 verdicts and static codes.
 */
function socketInspect() {
  const fs = require('fs');
  const done = (o) => { process.stdout.write(JSON.stringify(o)); };
  const rd = (f) => { const b = fs.readFileSync(f); if (b.length > 262144) throw new Error('table-overflow'); return b.toString('latin1'); };
  const parse = (t) => {
    const L = t.split('\n').filter((l) => l.length > 0);
    if (!/^\s*sl\s+local_address\s+rem_address\s+st/.test(L[0] ?? '')) throw new Error('table-header');
    return L.slice(1).map((l) => {
      const f = l.trim().split(/\s+/);
      const a = (f[1] ?? '').split(':');
      if (f.length < 10 || a.length !== 2 || !/^[0-9A-F]+$/.test(a[0]) || !/^[0-9A-F]{4}$/.test(a[1]) || !/^[0-9A-F]{2}$/.test(f[3]) || !/^[0-9]+$/.test(f[9])) throw new Error('table-malformed');
      return { addr: a[0], port: a[1], st: f[3], inode: f[9] };
    });
  };
  const snap = () => ({ t4: parse(rd('/proc/net/tcp')), t6: parse(rd('/proc/net/tcp6')) });
  const fds = () => {
    const names = fs.readdirSync('/proc/1/fd');
    if (names.length > 4096) throw new Error('fd-overflow');
    const inodes = [];
    for (const n of names) {
      try { const m = /^socket:\[([0-9]+)\]$/.exec(fs.readlinkSync(`/proc/1/fd/${n}`)); if (m) inodes.push(m[1]); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    return inodes;
  };
  const pick = (s) => ({ l4: s.t4.filter((r) => r.st === '0A' && r.port === '0BBC'), l6: s.t6.filter((r) => r.st === '0A' && r.port === '0BBC') });
  try {
    const a = pick(snap());
    const inodes = fds();
    const b = pick(snap());
    if (JSON.stringify(a) !== JSON.stringify(b)) { done({ err: 'unstable' }); return; }
    const one = a.l4.length === 1 && a.l4[0].addr === '0100007F' && a.l4[0].inode !== '0';
    done({ l4: a.l4.length, l6: a.l6.length, loopback: one, pid1: one && inodes.includes(a.l4[0].inode) });
  } catch (e) { done({ err: String(e.message) }); }
}
export const SOCKET_LITERAL = `(${socketInspect.toString()})()`;
const SOCKET_ERRORS = new Set(['unstable', 'table-overflow', 'table-header', 'table-malformed', 'fd-overflow']);

/** Never defaults true: a native module without an owner-supplied authorization is refused. */
export function authorizeProof() { return false; }

async function loadOwners(repoRoot) {
  const root = join(repoRoot, 'tools', 'dev-environments', 'src');
  const load = (rel) => import(pathToFileURL(join(root, rel)).href);
  const loader = await import(pathToFileURL(join(repoRoot, 'infra', 'images', 'distribution', 'kind-image-loader.mjs')).href);
  const [registry, session, graph, lifecycle, obs] = await Promise.all([
    load('domain/dev-worktree-registry.mjs'), load('domain/dev-environment-session.mjs'), load('rendering/dev-slot-app-graph.mjs'),
    load('application/dev-lifecycle.mjs'), load('application/dev-agent-observation.mjs'),
  ]);
  const client = {
    runApiOperatorCommand: async () => {
      throw Object.assign(new Error('api-foundation-retired'), { id: 'api-foundation-retired' });
    },
  };
  const proof = {
    openRunJournal: async () => {
      throw Object.assign(new Error('agent-worker-retired'), { id: 'agent-worker-retired' });
    },
    closeRunJournal: async () => {},
    runHistorySession: async () => {
      throw Object.assign(new Error('agent-worker-retired'), { id: 'agent-worker-retired' });
    },
    readRunJournal: async () => {
      throw Object.assign(new Error('agent-worker-retired'), { id: 'agent-worker-retired' });
    },
  };
  const procs = await load('domain/dev-process-identity.mjs');
  return {
    acquireLock: registry.acquireSlotOperationLock, readRegistry: registry.readExistingRegistryV2,
    sessionRoot: session.environmentSessionRoot, readSession: session.readEnvironmentSession, observeOwnership: session.observeV2SessionOwnership,
    validateInventory: graph.validateOwnedSlotInventory, registryRoot: lifecycle.devWorktreeRegistryRoot,
    verifyAgentImage: loader.verifyAdmittedAgentImage, verifyApiImage: loader.verifyAdmittedApiImage, readBundleEvidence: loader.readAgentBundleEvidence,
    startTicks: procs.readProcessStartTicks, client, collectAgentObservation: obs.collectAgentWorkerObservation,
    proof: { openRunJournal: proof.openRunJournal, closeRunJournal: proof.closeRunJournal, runHistorySession: proof.runHistorySession, readRunJournal: proof.readRunJournal },
  };
}

/** Exclusive private write: 0600, O_EXCL, full write + fsync + directory fsync, never overwrite. */
export function writeExclusivePrivate(fsx, dir, name, text) {
  const file = join(dir, name);
  const fd = fsx.openSync(file, 'wx', 0o600);
  try { fsx.writeSync(fd, text); fsx.fsyncSync(fd); } finally { fsx.closeSync(fd); }
  const dfd = fsx.openSync(dir, 'r');
  try { fsx.fsyncSync(dfd); } finally { fsx.closeSync(dfd); }
  return file;
}

const notRun = (fence, caseIds, reason) => ({
  fence, cases: caseIds.map((caseId) => ({ caseId, outcome: 'NOT RUN', reasons: [reason] })), evidence: { ok: false, reasons: [reason] }, halt: true,
});
const result = (fence, caseIds, reasons, detail) => ({
  fence,
  cases: caseIds.map((caseId) => ({ caseId, outcome: reasons.length === 0 ? 'PASS' : 'FAIL', reasons, ...(detail ? { detail } : {}) })),
  evidence: { ok: reasons.length === 0, reasons }, ...(reasons.length === 0 ? {} : { halt: true }),
});

/**
 * @param {object} args parseArgs result of foundation-qualification.mjs
 * @param {{ repoRoot: string, campaignDir: string, fs?: object, authorizeProof: Function }} env
 * @param {object} [deps] seams: run, runSync, owners, nowMs, sleep, registryRoot
 */
export async function createNativeAdapters(args, env, deps = {}) {
  if (typeof env?.authorizeProof !== 'function' || env.authorizeProof({ qualificationRunId: args.runId, candidateSha: args.candidateSha, slotId: args.instance }) !== true) {
    throw refuse('api-proof-unauthorized');
  }
  const repoRoot = resolve(env.repoRoot ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'));
  const fsx = env.fs ?? deps.fs ?? nodeFs;
  const campaignDir = env.campaignDir;
  const run = deps.run ?? defaultRun((c, a, o) => nodeSpawn(c, a, { ...o, cwd: repoRoot }));
  const owners = deps.owners ?? await loadOwners(repoRoot);
  const nowMs = deps.nowMs ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => { setTimeout(r, ms); }));
  const slotId = args.instance;
  const namespace = `offscreen-${slotId}`;
  const registryRoot = deps.registryRoot ?? owners.registryRoot();
  const kube = (argv, opts) => run('kubectl', ['--context', CONTEXT, ...argv], opts);
  const kubeJson = async (argv, timeoutMs = 20_000) => {
    const r = await kube(argv, { timeoutMs });
    if (r.status !== 0 || r.timedOut || r.truncated) throw refuse('kubectl-failed');
    try { return JSON.parse(r.stdout); } catch { throw refuse('kubectl-output-invalid'); }
  };
  const readJson = (name) => {
    try { return JSON.parse(fsx.readFileSync(join(campaignDir, name), 'utf8')); } catch { return null; }
  };

  // ---------------------------------------------------------------- fence (DER02 identities, read-only)
  const ROLE_APP = { [API_ROLE]: API_ROLE, [WORKER_ROLE]: WORKER_ROLE };
  const observeRole = async (role, nsUid) => {
    const dep = (await kubeJson(['-n', namespace, 'get', 'deployment', ROLE_APP[role], '--ignore-not-found', '-o', 'json']).catch(() => null)) ;
    const pods = (await kubeJson(['-n', namespace, 'get', 'pods', '-l', `app=${ROLE_APP[role]}`, '-o', 'json'])).items ?? [];
    const live = pods.filter((p) => !p.metadata?.deletionTimestamp);
    const terminating = pods.length - live.length;
    const identities = [];
    for (const p of live) {
      const cs = (p.status?.containerStatuses ?? []).find((c) => c?.name === ROLE_APP[role]);
      if (!dep?.metadata?.uid || !cs?.containerID) continue; // unreadable identity: omitted here, stage verification refuses
      identities.push({
        role, namespaceUid: nsUid, deploymentUid: dep.metadata.uid, applicationGeneration: String(dep.status?.observedGeneration ?? dep.metadata.generation),
        podUid: p.metadata.uid, podName: p.metadata.name, nodeName: p.spec?.nodeName ?? '', containerId: stripScheme(cs.containerID), restartCount: cs.restartCount,
      });
    }
    return { dep, identities, desired: dep?.spec?.replicas ?? null, livePods: live.length, terminatingPods: terminating };
  };
  const observeFence = async () => {
    const ns = await kubeJson(['get', 'namespace', namespace, '-o', 'json']);
    const nsUid = ns?.metadata?.uid;
    if (typeof nsUid !== 'string' || nsUid === '') throw refuse('namespace-unreadable');
    const roles = { [API_ROLE]: await observeRole(API_ROLE, nsUid), [WORKER_ROLE]: await observeRole(WORKER_ROLE, nsUid) };
    let processes = 1;
    try {
      const owner = owners.readRegistry(registryRoot).environmentsById?.[slotId];
      const session = owners.readSession(owners.sessionRoot(registryRoot), slotId);
      const own = owners.observeOwnership({ owner, session: session?.state === 'present' ? session.session : session ?? null });
      processes = own.processesStopped === true || own.state === 'absent' ? 0 : 1;
    } catch { processes = 1; }
    const incarnations = [...roles[API_ROLE].identities, ...roles[WORKER_ROLE].identities];
    const parkRole = (r) => ({ desired: r.desired ?? 0, livePods: r.livePods, terminatingPods: r.terminatingPods, processes });
    return {
      incarnations,
      park: {
        roles: { [API_ROLE]: parkRole(roles[API_ROLE]), [WORKER_ROLE]: parkRole(roles[WORKER_ROLE]) },
        journalIntact: true, shutdownEvidence: false, // set true only by park stages after retained-stream verification
      },
    };
  };

  // ---------------------------------------------------------------- original Worker (read-only fixed files)
  const readOriginalWorker = async (a) => {
    const base = join(a.workerRoot, '.offscreen', 'qualification', a.workerRunId);
    const readRegular = (name) => {
      const f = join(base, name);
      const st = fsx.lstatSync(f);
      if (!st.isFile() || (st.mode & 0o077) !== 0) throw refuse('worker-file-not-private');
      return fsx.readFileSync(f, 'utf8');
    };
    const journalText = readRegular('journal.jsonl');
    const receiptText = readRegular('receipt.json');
    const git = async (argv) => run('git', ['-C', a.workerRoot, ...argv], { timeoutMs: 20_000 });
    const head = await git(['rev-parse', 'HEAD']);
    const status = await git(['status', '--porcelain', '--untracked-files=normal']);
    if (head.status !== 0 || status.status !== 0) throw refuse('worker-git-unreadable');
    return { journalText, receiptText, git: { sourceSha: head.stdout.trim(), clean: status.stdout.trim() === '' } };
  };

  // ---------------------------------------------------------------- preflight (fence + inventory half only)
  const preflight = async (ctx) => {
    const fence = await observeFence();
    const reasons = [];
    if (fence.incarnations.length > 0) reasons.push('optional-roles-present');
    const rolesOk = Object.values(fence.park.roles).every((r) => r.livePods === 0 && r.terminatingPods === 0);
    if (!rolesOk) reasons.push('live-pods-present');
    reasons.push(...(await exposureReasons(ctx, 'inventory', fence)));
    return result(fence, ['fresh-slot'], reasons);
  };

  // ---------------------------------------------------------------- prepare-artifacts (two fixed argv, lock held)
  const prepareArtifacts = async () => {
    const before = await observeFence();
    let lock;
    try { lock = owners.acquireLock({ registryRoot, slotId, tryOnly: true }); } catch { return notRun(before, ['candidate-artifacts'], 'slot-lock-unavailable'); }
    const reasons = [];
    let settled = true;
    try {
      for (const step of PREPARE_ARGV(slotId)) {
        if (fsx.existsSync(join(campaignDir, step.file))) { reasons.push('receipt-exists'); break; }
        const r = await run(step.argv[0], step.argv.slice(1), { timeoutMs: PREPARE_BOUND_MS, maxBytes: 1024 * 1024 });
        if (r.timedOut) { settled = false; reasons.push('prepare-timeout'); break; }
        if (r.status !== 0 || r.truncated) { reasons.push('prepare-failed'); break; }
        let parsed;
        try { parsed = JSON.parse(r.stdout); } catch { reasons.push('prepare-output-invalid'); break; }
        if (!isRec(parsed) || r.stdout.trim().includes('\n')) { reasons.push('prepare-output-invalid'); break; }
        writeExclusivePrivate(fsx, campaignDir, step.file, `${JSON.stringify(parsed)}\n`);
      }
    } finally { if (settled) lock.release(); }
    if (reasons.length === 0) reasons.push(...verifyPreparedReceipts());
    return result(await observeFence(), ['candidate-artifacts'], reasons);
  };
  const verifyPreparedReceipts = () => {
    const w = readJson('candidate-worker.json');
    const a = readJson('candidate-api.json');
    const reasons = [];
    let bundleEvidence = null;
    try {
      if (!isRec(w) || !IMAGE_ID.test(w.digest ?? '') || !SHA64.test(w.bundleSha256 ?? '')) reasons.push('worker-receipt-invalid');
      else {
        owners.verifyAgentImage({ ref: w.ref, fingerprint: w.fingerprint, digest: w.digest, nodes: w.nodes });
        const ev = owners.readBundleEvidence({ ref: w.ref, expectedDigest: w.digest });
        if (ev?.bundleSha256 !== w.bundleSha256) reasons.push('worker-bundle-mismatch');
        bundleEvidence = ev;
      }
      if (!isRec(a) || !IMAGE_ID.test(a.digest ?? '')) reasons.push('api-receipt-invalid');
      else owners.verifyApiImage({ ref: a.ref, fingerprint: a.fingerprint, digest: a.digest, nodes: a.nodes });
    } catch { reasons.push('receipt-identity-mismatch'); }
    verifyPreparedReceipts.bundle = bundleEvidence;
    return reasons;
  };

  // ---------------------------------------------------------------- compatibility (fixed docker replay, no activation)
  const compatibility = async (ctx) => {
    const fence = await observeFence();
    const w = readJson('candidate-worker.json');
    const history = ctx.original?.historyJson;
    if (!isRec(w) || typeof history !== 'string') return notRun(fence, ['compatible-replay'], 'replay-inputs-missing');
    const reasons = verifyPreparedReceipts();
    if (reasons.length > 0) return result(fence, ['compatible-replay'], reasons);
    const sum = ctx.original.summary;
    const idr = await run('docker', ['image', 'inspect', '--format', '{{.Id}}', w.digest], { timeoutMs: 20_000 });
    if (idr.status !== 0 || idr.stdout.trim() !== w.digest) return result(fence, ['compatible-replay'], ['candidate-docker-id-mismatch']);
    const bundle = verifyPreparedReceipts.bundle;
    const identical = Boolean(bundle) && bundle.bundleSha256 === sum?.bundleSha256 && isDeepEq(bundle.pins, sum?.pins) && bundle.pluginSnapshot === sum?.pluginSnapshot;
    let cmd;
    try { cmd = buildReplayCommand({ imageRef: w.ref, imageId: w.digest, memoryBound: '1024m', expectBundleSha256: w.bundleSha256 }); } catch { return notRun(fence, ['compatible-replay'], 'replay-command-invalid'); }
    const digestBefore = sha256(history);
    const r = await run(cmd.argv[0], cmd.argv.slice(1), { input: history, timeoutMs: Math.min(cmd.timeoutMs, REPLAY_BOUND_MS), maxBytes: 256 * 1024 });
    if (r.timedOut) reasons.push('replay-timeout');
    if (r.status !== 0) reasons.push('replay-nonzero-exit');
    if (r.truncated) reasons.push('replay-truncated');
    let out = null;
    try { out = JSON.parse(r.stdout.trim()); } catch { reasons.push('replay-output-invalid'); }
    if (out) {
      const keys = Object.keys(out).sort();
      if (keys.length !== REPLAY_FIELDS.length || keys.some((k, i) => k !== REPLAY_FIELDS[i])) reasons.push('replay-output-shape');
      if (out.ok !== true) reasons.push('replay-not-ok');
      if (out.workflowId !== sum?.workflowId) reasons.push('replay-workflow-id');
      if (out.bundleSha256 !== w.bundleSha256) reasons.push('replay-bundle-sha');
      if (out.physicalInvocations !== 0) reasons.push('replay-physical-invocation');
      if (!Number.isInteger(out.historyEvents) || out.historyEvents !== sum?.historyEvents) reasons.push('replay-history-events');
    }
    if (sha256(history) !== digestBefore) reasons.push('history-changed');
    return result(fence, ['compatible-replay'], [...new Set(reasons)], { identicalToOriginal: identical, workflowId: sum?.workflowId, historySha256: sum?.historySha256, candidateImageId: w.digest, bundleSha256: w.bundleSha256 });
  };


  // ================================================================ load stages (sections a, b)
  const MIB = 1048576;
  const WINDOW_MS = 20 * 60_000;
  const RUN_MS = 135_000;
  const API_P95 = 128 * MIB;
  const API_PEAK = 217 * MIB;
  const HEADROOM = 4 * 1024 * MIB;
  const COMPLETED_TEXT = '[synthetic] Hello, traveller.';
  const WORKFLOW_PREFIX = 'agent-core-e1-';
  const ownerDeps = { authorizeProof: env.authorizeProof, checkout: repoRoot, ...(deps.ownerDeps ?? {}) };
  const client = owners.client;
  const base = { registryRoot, slotId, qualificationRunId: args.runId, candidateSha: args.candidateSha };
  const historyPath = join(campaignDir, 'worker-history.jsonl');
  /** Section (c) replaces this: (ctx, phase 'before'|'after'|'inventory', fence) -> { ok, reasons }. Never defaults ok. */
  const hooks = { exposure: async () => ({ ok: false, reasons: ['private-exposure-not-implemented'] }) };
  const usedTokens = new Set();

  const tracker = (ids) => {
    const m = new Map(ids.map((id) => [id, { outcome: 'NOT RUN', reasons: ['not-reached'] }]));
    return {
      set: (id, reasons, detail) => m.set(id, { outcome: reasons.length === 0 ? 'PASS' : 'FAIL', reasons: [...new Set(reasons)], ...(detail ? { detail } : {}) }),
      allPass: () => [...m.values()].every((v) => v.outcome === 'PASS'),
      out(fence) {
        const ok = this.allPass();
        return { fence, cases: [...m].map(([caseId, v]) => ({ caseId, ...v })), evidence: { ok, reasons: [...new Set([...m.values()].flatMap((v) => (v.outcome === 'PASS' ? [] : v.reasons)))] }, ...(ok ? {} : { halt: true }) };
      },
    };
  };
  /** Run ordered [caseId, fn -> reasons[]] steps; the first failure stops the rest (they stay NOT RUN). */
  const runSteps = async (tr, steps) => {
    for (const [caseId, fn] of steps) {
      let reasons;
      let detail;
      try { const r = await fn(); reasons = Array.isArray(r) ? r : r.reasons; detail = Array.isArray(r) ? undefined : r.detail; } catch (e) { reasons = [String(e?.code ?? 'step-failed')]; }
      tr.set(caseId, reasons, detail);
      if (reasons.length > 0) return false;
    }
    return true;
  };
  const sortedApi = (fence) => fence.incarnations.filter((i) => i.role === API_ROLE).sort((a, b) => (a.podName < b.podName ? -1 : 1));
  const fenceKey = (fence) => JSON.stringify(fence.incarnations.map((i) => [i.role, i.podUid, i.containerId, i.restartCount, i.applicationGeneration]).sort());
  const journaledIdentities = (records) => {
    const map = new Map();
    for (const r of records) {
      const list = r.type === 'stage-begin' || r.type === 'stage-end' ? r.fence?.incarnations : r.type === 'watch-observation' ? r.incarnations : null;
      for (const i of Array.isArray(list) ? list : []) if (!map.has(i.podUid)) map.set(i.podUid, i);
    }
    return map;
  };

  /** Admission: exact counts, fresh Pod UIDs, retained role/Deployment UIDs, strictly advanced generation. */
  const admission = (fence, ctx, expectedApi) => {
    const reasons = [];
    const api = fence.incarnations.filter((i) => i.role === API_ROLE);
    const worker = fence.incarnations.filter((i) => i.role === WORKER_ROLE);
    if (api.length !== expectedApi) reasons.push('api-count');
    if (worker.length !== 1) reasons.push('worker-count');
    if (new Set(fence.incarnations.map((i) => i.podUid)).size !== fence.incarnations.length) reasons.push('pod-uid-duplicate');
    const prior = journaledIdentities(ctx.records);
    for (const i of fence.incarnations) if (prior.has(i.podUid)) reasons.push('pod-uid-reused');
    for (const role of [API_ROLE, WORKER_ROLE]) {
      const before = [...prior.values()].filter((p) => p.role === role);
      const now = fence.incarnations.filter((i) => i.role === role);
      if (before.length === 0) continue;
      if (now.some((i) => i.deploymentUid !== before[0].deploymentUid || i.namespaceUid !== before[0].namespaceUid)) reasons.push('role-uid-changed');
      const maxGen = Math.max(...before.map((p) => Number(p.applicationGeneration)));
      if (now.some((i) => !(Number(i.applicationGeneration) > maxGen))) reasons.push('generation-not-advanced');
    }
    if (fence.incarnations.some((i) => i.restartCount !== 0)) reasons.push('restart-count-nonzero');
    return reasons;
  };

  // ---- cgroup sampling (fixed read-only node literals; counted as exec overhead)
  const SAMPLE_LITERAL = "const f=require('fs');const r=(p)=>f.readFileSync('/sys/fs/cgroup/'+p,'utf8');process.stdout.write(r('memory.current')+r('memory.stat'))";
  const FINAL_LITERAL = "const f=require('fs');const r=(p)=>f.readFileSync(p,'utf8');process.stdout.write(JSON.stringify({proc:r('/proc/1/cgroup'),max:r('/sys/fs/cgroup/memory.max'),peak:r('/sys/fs/cgroup/memory.peak'),events:r('/sys/fs/cgroup/memory.events'),cpu:r('/sys/fs/cgroup/cpu.stat')}))";
  const execPod = (id, literal, timeoutMs) => kube(['-n', namespace, 'exec', id.podName, '-c', id.role, '--', 'node', '-e', literal], { timeoutMs, maxBytes: 64 * 1024 });
  const getPodObj = async (name) => kubeJson(['-n', namespace, 'get', 'pod', name, '-o', 'json']);
  const podMatches = (pod, id) => {
    const cs = (pod.status?.containerStatuses ?? []).find((c) => c?.name === id.role);
    return pod.metadata?.uid === id.podUid && !pod.metadata.deletionTimestamp && pod.spec?.nodeName === id.nodeName && stripScheme(cs?.containerID) === id.containerId && cs?.restartCount === id.restartCount;
  };
  const sampleOne = async (id, durationMs, deadline) => {
    const samples = [];
    const start = nowMs();
    for (;;) {
      const t = nowMs() - start;
      if (t >= durationMs) break;
      if (deadline - nowMs() <= 0) throw refuse('window-exhausted');
      const r = await execPod(id, SAMPLE_LITERAL, Math.min(EXEC_TIMEOUT_MS, deadline - nowMs()));
      const s = r.status === 0 && !r.timedOut && !r.truncated ? parseSample(r.stdout) : null;
      if (s === null) throw refuse('metrics-read-failed');
      samples.push({ tMs: t, ...s });
      const wait = SAMPLE_INTERVAL_MS - ((nowMs() - start) - t);
      if (wait > 0) await sleep(wait);
    }
    return samples;
  };
  const sampleAll = async (ids, durationMs, deadline) => {
    const out = await Promise.all(ids.map((id) => sampleOne(id, durationMs, deadline)));
    return new Map(ids.map((id, n) => [id.podUid, out[n]]));
  };
  const finalOne = async (id) => {
    if (!podMatches(await getPodObj(id.podName), id)) throw refuse('pod-identity-changed');
    const r = await execPod(id, FINAL_LITERAL, EXEC_TIMEOUT_MS);
    if (r.status !== 0 || r.timedOut || r.truncated) throw refuse('metrics-read-failed');
    let j; try { j = JSON.parse(r.stdout); } catch { throw refuse('metrics-read-failed'); }
    const pod = await getPodObj(id.podName);
    if (!podMatches(pod, id)) throw refuse('pod-identity-changed');
    const limit = parseQuantity((pod.spec?.containers ?? []).find((c) => c?.name === id.role)?.resources?.limits?.memory);
    const ev = parseKeyValues(j.events); const cpu = parseKeyValues(j.cpu);
    const int = (t) => (/^[0-9]+$/.test(String(t).trim()) ? Number(String(t).trim()) : null);
    return { podUid: id.podUid, role: id.role, peak: int(j.peak), memoryMax: int(j.max), limit, oom: ev.oom, oomKill: ev.oom_kill, restartCount: (pod.status?.containerStatuses ?? []).find((c) => c?.name === id.role)?.restartCount, cgroupRoot: String(j.proc).trim() === '0::/', throttled: cpu.nr_throttled };
  };
  /** One sampled phase: count, API p95 bound, trend. Worker pods record the summary only (no API bound applies). */
  const phaseReasons = (ids, samplesByUid) => {
    const reasons = []; const detail = {};
    for (const id of ids) {
      const s = samplesByUid.get(id.podUid) ?? [];
      if (s.length < 60) { reasons.push('samples-insufficient'); continue; }
      const ws = s.map((x) => ({ tMs: x.tMs, workingSet: workingSet(x.current, x.inactiveFile) }));
      const p95 = nearestRank(ws.map((x) => x.workingSet), 0.95);
      detail[id.podUid] = { role: id.role, p95 };
      if (id.role === API_ROLE) {
        if (p95 > API_P95) reasons.push('p95-over-bound');
        const t = evaluateTrend(ws);
        if (!t.ok) reasons.push(t.reason);
      }
    }
    return { reasons, detail };
  };
  const hostAvailable = deps.hostAvailableBytes ?? (() => { const m = /MemAvailable:\s+([0-9]+) kB/.exec(fsx.readFileSync('/proc/meminfo', 'utf8')); return m ? Number(m[1]) * 1024 : null; });
  const envelopeReasons = async (ids) => {
    const reasons = []; const detail = {};
    for (const id of ids) {
      const f = await finalOne(id);
      detail[id.podUid] = { role: f.role, peak: f.peak, throttled: f.throttled };
      if (!f.cgroupRoot || f.limit === null || f.memoryMax !== f.limit) reasons.push('cgroup-unbound');
      if (!Number.isSafeInteger(f.peak)) reasons.push('peak-unknown');
      else if (f.role === API_ROLE && f.peak > API_PEAK) reasons.push('peak-over-bound');
      if (!Number.isSafeInteger(f.oom) || !Number.isSafeInteger(f.oomKill)) reasons.push('oom-events-unknown');
      else if (f.oom !== 0 || f.oomKill !== 0) reasons.push('oom-observed');
      if (f.restartCount !== 0) reasons.push('restarts-observed');
    }
    const avail = hostAvailable();
    if (!Number.isSafeInteger(avail)) reasons.push('host-headroom-unknown'); else if (avail < HEADROOM) reasons.push('host-headroom-low');
    return { reasons, detail };
  };

  // ---- privacy inputs and exact owner flows
  const newInput = (max) => {
    const canary = `api-e1-private-${randomUUID()}`;
    if (usedTokens.has(canary)) throw refuse('token-reused');
    usedTokens.add(canary);
    return { canary, input: max ? 'x'.repeat(4096 - canary.length) + canary : `synthetic ${canary}` };
  };
  const recordPrivacy = (ctx, kind, missionId, canary, input, max) => ctx.append({
    type: 'privacy-input', missionId, kind, canary, inputSha256: sha256(input), inputBytes: Buffer.byteLength(input, 'utf8'), ...(max ? { max: true } : {}),
  });
  const ensureHistoryJournal = () => {
    if (fsx.existsSync(historyPath)) return;
    owners.proof.closeRunJournal(owners.proof.openRunJournal({ path: historyPath, create: true, fs: fsx }));
  };
  const readHistory = async (missionId, runId) => {
    ensureHistoryJournal();
    const res = await owners.proof.runHistorySession({
      journal: { path: historyPath, fs: fsx }, runId: args.runId, missionId, temporalRunId: runId, operationId: randomUUID(),
      slot: { registryRoot, slotId }, deps: { exec: { checkout: repoRoot } }, requirePrefix: () => true,
    });
    if (res?.ok !== true || typeof res.result?.historyJson !== 'string') throw refuse('history-session-failed');
    const h = JSON.parse(res.result.historyJson);
    const names = (Array.isArray(h) ? h : h.events).map(eventTypeName);
    const count = (n) => names.filter((x) => x === n).length;
    return {
      sha: res.result.historySha256, events: res.result.historyEvents, workflowId: `${WORKFLOW_PREFIX}${missionId}`,
      scheduled: count('EVENT_TYPE_ACTIVITY_TASK_SCHEDULED'), completed: count('EVENT_TYPE_ACTIVITY_TASK_COMPLETED'), terminalOk: count('EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED') === 1,
    };
  };
  const historyReasons = (h) => (h.scheduled === 1 && h.completed === 1 && h.terminalOk ? [] : ['history-effect-count']);
  const completedBody = (r) => r.state === 'completed' && JSON.stringify(r.outcomeBody ?? null).includes(COMPLETED_TEXT);
  const awaitTerminal = async (missionId, runId, deadline) => {
    const limit = Math.min(nowMs() + RUN_MS, deadline);
    for (;;) {
      const r = await client.runApiOperatorCommand({ registryRoot, slotId, verb: 'get', missionId, runId }, ownerDeps);
      if (r.outcome !== 'observed') throw refuse(`get-${r.code ?? r.outcome}`);
      if (r.state !== 'running') return r;
      if (nowMs() + 1000 > limit) throw refuse('run-deadline');
      await sleep(1000);
    }
  };
  const requireBudget = (deadline) => { if (deadline - nowMs() < RUN_MS + 80_000) throw refuse('window-insufficient'); };
  const runNormal = async (ctx, kind, max, deadline) => {
    requireBudget(deadline);
    const missionId = randomUUID();
    const { canary, input } = newInput(max);
    await recordPrivacy(ctx, kind, missionId, canary, input, max);
    const sub = await client.runApiOperatorCommand({ registryRoot, slotId, verb: 'submit', missionId, input }, ownerDeps);
    if (sub.outcome !== 'acknowledged' || sub.durable !== true || typeof sub.runId !== 'string') throw refuse(`submit-${sub.code ?? sub.outcome}`);
    const t = await awaitTerminal(missionId, sub.runId, deadline);
    if (!completedBody(t)) throw refuse('outcome-not-completed');
    const history = await readHistory(missionId, sub.runId);
    const hr = historyReasons(history);
    if (hr.length > 0) throw refuse(hr[0]);
    return { missionId, runId: sub.runId, input, canary, history, outcomeBody: t.outcomeBody };
  };
  const exposureReasons = async (ctx, phase, fence) => { const r = await hooks.exposure(ctx, phase, fence); return r?.ok === true ? [] : [...(r?.reasons ?? []), 'private-exposure-failed']; };
  const stableFence = async (before) => ((fenceKey(await observeFence()) === fenceKey(before)) ? [] : ['fence-drift']);

  const one = async (ctx) => {
    const tr = tracker(['one-admission', 'one-idle', 'sequential-30', 'duplicate', 'changed-input', 'response-loss', 'one-postload', 'one-envelope']);
    const deadline = nowMs() + WINDOW_MS;
    const before = await observeFence();
    const ids = before.incarnations;
    const st = {};
    await runSteps(tr, [
      ['one-admission', async () => [...(await appendWatchEvidence(ctx, false)), ...admission(before, ctx, 1), ...watcherReasons(), ...(await exposureReasons(ctx, 'before', before))]],
      ['one-idle', async () => { st.idle = await sampleAll(ids, 60_000, deadline); return phaseReasons(ids, st.idle); }],
      ['sequential-30', async () => {
        for (let i = 1; i <= 30; i += 1) {
          const run1 = await runNormal(ctx, 'normal', i === 30, deadline);
          if (i === 1) {
            st.sentinel = run1;
            await ctx.append({ type: 'evidence', kind: 'sentinel', missionId: run1.missionId, runId: run1.runId, historySha256: run1.history.sha, historyEvents: run1.history.events });
          }
        }
        return [];
      }],
      ['duplicate', async () => {
        const s = st.sentinel;
        const d = await client.runApiDuplicateProof({ ...base, missionId: s.missionId, input: s.input }, ownerDeps);
        const h = await readHistory(s.missionId, s.runId);
        return [...(d.outcome === 'observed' && d.runId === s.runId && d.state === 'completed' ? [] : ['duplicate-not-already-started']), ...(h.sha === s.history.sha && h.events === s.history.events ? [] : ['duplicate-history-changed']), ...historyReasons(h)];
      }],
      ['changed-input', async () => {
        const s = st.sentinel;
        const changed = s.input === 'api-e1-mismatch-a' ? 'api-e1-mismatch-b' : 'api-e1-mismatch-a';
        await ctx.append({ type: 'privacy-input', missionId: s.missionId, kind: 'changed-input', canary: changed, inputSha256: sha256(changed), inputBytes: Buffer.byteLength(changed, 'utf8') });
        const m = await client.proveChangedInputReconcile({ ...base, missionId: s.missionId, runId: s.runId }, ownerDeps);
        const g = await client.runApiOperatorCommand({ registryRoot, slotId, verb: 'reconcile', missionId: s.missionId, input: s.input }, ownerDeps);
        const h = await readHistory(s.missionId, s.runId);
        return [
          ...(m.outcome === 'mismatch-observed' && m.status === 409 && m.code === 'execution-mismatch' ? [] : ['mismatch-not-409']),
          ...(g.outcome === 'observed' && g.runId === s.runId && completedBody(g) ? [] : ['original-get-changed']),
          ...(h.sha === s.history.sha && h.events === s.history.events ? [] : ['mismatch-history-changed']), ...historyReasons(h),
        ];
      }],
      ['response-loss', async () => {
        requireBudget(deadline);
        const missionId = randomUUID();
        const { canary, input } = newInput(false);
        await recordPrivacy(ctx, 'response-loss', missionId, canary, input, false);
        const w = await client.runApiWithheldResponseProof({ ...base, missionId, input }, ownerDeps);
        if (w.outcome !== 'unknown' || w.code !== 'response-withheld') return ['withheld-not-unknown'];
        const rec = await client.runApiOperatorCommand({ registryRoot, slotId, verb: 'reconcile', missionId, input }, ownerDeps);
        if (rec.outcome !== 'observed' || typeof rec.runId !== 'string') return ['reconcile-not-observed'];
        const t = rec.state === 'running' ? await awaitTerminal(missionId, rec.runId, deadline) : rec;
        const h = await readHistory(missionId, rec.runId);
        return [...(completedBody(t) ? [] : ['outcome-not-completed']), ...historyReasons(h)];
      }],
      ['one-postload', async () => { st.post = await sampleAll(ids, 60_000, deadline); return phaseReasons(ids, st.post); }],
      ['one-envelope', async () => {
        const env1 = await envelopeReasons(ids);
        return { reasons: [...env1.reasons, ...(await stableFence(before)), ...(await exposureReasons(ctx, 'after', before))], detail: env1.detail };
      }],
    ]);
    return tr.out(await observeFence());
  };

  const three = async (ctx) => {
    const tr = tracker(['three-admission', 'three-idle', 'burst-5', 'cross-replica', 'three-postload', 'three-envelope']);
    const deadline = nowMs() + WINDOW_MS;
    const before = await observeFence();
    const ids = before.incarnations;
    const st = {};
    await runSteps(tr, [
      ['three-admission', async () => [...(await appendWatchEvidence(ctx, false)), ...admission(before, ctx, 3), ...watcherReasons(), ...(await exposureReasons(ctx, 'before', before))]],
      ['three-idle', async () => { st.idle = await sampleAll(ids, 60_000, deadline); return phaseReasons(ids, st.idle); }],
      ['burst-5', async () => {
        requireBudget(deadline);
        const missions = [];
        for (let i = 0; i < 5; i += 1) {
          const missionId = randomUUID();
          const { canary, input } = newInput(false);
          missions.push({ missionId, input });
          await recordPrivacy(ctx, 'burst', missionId, canary, input, false); // all five fsynced before any dispatch
        }
        const b = await client.runApiProofBurst({ ...base, missions, observe: true }, ownerDeps);
        if (b.ok !== true || !Array.isArray(b.items) || b.items.length !== 5 || b.items.some((x) => x.outcome !== 'acknowledged')) return ['burst-not-acknowledged'];
        const apiUids = new Set(sortedApi(before).map((i) => i.podUid));
        const perPod = new Map();
        for (const it of b.items) perPod.set(it.podUid, (perPod.get(it.podUid) ?? 0) + 1);
        const shape = [...perPod.values()].sort().join('');
        const reasons = [];
        if (perPod.size !== 3 || shape !== '122' || [...perPod.keys()].some((u) => !apiUids.has(u))) reasons.push('burst-shape');
        st.burst = [];
        for (const it of b.items) {
          const t = it.observed?.state === 'completed' ? { state: 'completed', outcomeBody: it.observed.outcomeBody } : await awaitTerminal(it.missionId, it.runId, deadline);
          if (!completedBody(t)) { reasons.push('outcome-not-completed'); continue; }
          const h = await readHistory(it.missionId, it.runId);
          reasons.push(...historyReasons(h));
          st.burst.push({ missionId: it.missionId, runId: it.runId, podUid: it.podUid, history: h, outcomeBody: t.outcomeBody });
        }
        return reasons;
      }],
      ['cross-replica', async () => {
        const first = sortedApi(before)[0].podUid;
        const item = st.burst.find((x) => x.podUid !== first);
        if (!item) return ['no-cross-replica-candidate'];
        const g = await client.runApiOperatorCommand({ registryRoot, slotId, verb: 'get', missionId: item.missionId, runId: item.runId }, ownerDeps);
        const h = await readHistory(item.missionId, item.runId);
        return [
          ...(g.outcome === 'observed' && g.runId === item.runId && g.podUid === first && g.podUid !== item.podUid ? [] : ['cross-pod-unproved']),
          ...(JSON.stringify(g.outcomeBody ?? null) === JSON.stringify(item.outcomeBody ?? null) ? [] : ['cross-outcome-differs']),
          ...(h.sha === item.history.sha ? [] : ['cross-history-differs']), ...historyReasons(h),
        ];
      }],
      ['three-postload', async () => { st.post = await sampleAll(ids, 60_000, deadline); return phaseReasons(ids, st.post); }],
      ['three-envelope', async () => {
        const env1 = await envelopeReasons(ids);
        return { reasons: [...env1.reasons, ...(await stableFence(before)), ...(await exposureReasons(ctx, 'after', before))], detail: env1.detail };
      }],
    ]);
    return tr.out(await observeFence());
  };

  const restartOne = async (ctx) => {
    const tr = tracker(['restart-one', 'prior-run']);
    const before = await observeFence();
    await runSteps(tr, [
      ['restart-one', async () => [...(await appendWatchEvidence(ctx, false)), ...admission(before, ctx, 1), ...watcherReasons(), ...(await exposureReasons(ctx, 'before', before))]],
      ['prior-run', async () => {
        const ev = ctx.records.find((r) => r.type === 'evidence' && r.kind === 'sentinel');
        if (!ev) return ['sentinel-missing'];
        const g = await client.runApiOperatorCommand({ registryRoot, slotId, verb: 'get', missionId: ev.missionId, runId: ev.runId }, ownerDeps);
        const h = await readHistory(ev.missionId, ev.runId);
        return [
          ...(g.outcome === 'observed' && g.runId === ev.runId && completedBody(g) ? [] : ['prior-run-changed']),
          ...(h.sha === ev.historySha256 && h.events === ev.historyEvents ? [] : ['prior-history-changed']), ...historyReasons(h),
          ...(await stableFence(before)), ...(await exposureReasons(ctx, 'after', before)),
        ];
      }],
    ]);
    return tr.out(await observeFence());
  };

  // ================================================================ parks and shutdown evidence (section b)
  const API_GRACE_MS = 30_000;
  const WORKER_GRACE_MS = 45_000;
  const strictUtf8 = (buf) => { try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf); } catch { return null; } };
  const META_KEYS = ['format', 'uid', 'name', 'node', 'containerId', 'restartCount', 'bytes', 'sha256', 'state'];
  /** Watcher retained-stream marker for one identity: strict shape, exact identity, state, current bytes/hash. */
  const readStreamMeta = (id) => {
    const metaPath = join(campaignDir, `logs-${id.podUid}.meta.json`);
    const logPath = join(campaignDir, `logs-${id.podUid}.log`);
    if (!fsx.existsSync(metaPath)) return { reasons: ['retained-meta-absent'] };
    let m; try { m = JSON.parse(fsx.readFileSync(metaPath, 'utf8')); } catch { return { reasons: ['retained-meta-invalid'] }; }
    if (!isRec(m) || Object.keys(m).length !== META_KEYS.length || META_KEYS.some((k) => !Object.hasOwn(m, k)) || m.format !== 1) return { reasons: ['retained-meta-invalid'] };
    if (m.uid !== id.podUid || m.name !== id.podName || m.node !== id.nodeName || m.containerId !== id.containerId || m.restartCount !== id.restartCount) return { reasons: ['retained-meta-mismatch'] };
    if (m.state !== 'complete') return { reasons: [`retained-${m.state}`], status: m.state };
    if (!fsx.existsSync(logPath)) return { reasons: ['retained-log-absent'] };
    const bytes = Buffer.from(fsx.readFileSync(logPath));
    const text = strictUtf8(bytes);
    if (text === null) return { reasons: ['retained-log-invalid-utf8'] };
    if (bytes.length !== m.bytes || sha256(bytes) !== m.sha256) return { reasons: ['retained-log-digest-mismatch'] };
    return { reasons: [], text, bytes: bytes.length, sha256: m.sha256, status: 'complete' };
  };
  const readWatchRows = (uid) => {
    const f = join(campaignDir, 'watch.jsonl');
    if (!fsx.existsSync(f)) return [];
    const rows = [];
    for (const line of fsx.readFileSync(f, 'utf8').split('\n')) {
      if (line === '') continue;
      let r; try { r = JSON.parse(line); } catch { throw refuse('watch-malformed'); }
      if (r?.uid === uid) rows.push(r);
    }
    return rows;
  };
  const admittedNodes = () => Object.keys(readJson('candidate-api.json')?.nodes ?? {});
  /** Exact CRI container of a departed incarnation: exit 0, actual finish time, deletion-to-finish within grace. */
  const criReasons = async (id) => {
    if (!admittedNodes().includes(id.nodeName)) return ['cri-node-not-admitted'];
    const label = await run('docker', ['inspect', '--format', '{{ index .Config.Labels "io.x-k8s.kind.cluster" }}', id.nodeName], { timeoutMs: 20_000 });
    if (label.status !== 0 || label.stdout.trim() !== CONTEXT.replace(/^kind-/, '')) return ['cri-node-unverified'];
    const r = await run('docker', ['exec', id.nodeName, 'crictl', 'inspect', '--output', 'json', id.containerId], { timeoutMs: 20_000 });
    if (r.status !== 0 || r.timedOut || r.truncated) return ['cri-unavailable'];
    let st; try { st = JSON.parse(r.stdout)?.status; } catch { return ['cri-malformed']; }
    const labels = st?.labels;
    if (!isRec(st) || st.id !== id.containerId || labels?.['io.kubernetes.pod.uid'] !== id.podUid || labels['io.kubernetes.pod.namespace'] !== namespace || labels['io.kubernetes.container.name'] !== id.role) return ['cri-identity-mismatch'];
    const finished = Date.parse(st.finishedAt);
    if (!Number.isInteger(st.exitCode) || !Number.isFinite(finished)) return ['cri-not-terminated'];
    const reasons = [];
    if (st.exitCode !== 0) reasons.push('exit-not-zero');
    if (st.reason === 'OOMKilled') reasons.push('oom-killed');
    const del = readWatchRows(id.podUid).map((x) => Date.parse(x.deletionTimestamp)).filter(Number.isFinite).sort()[0];
    if (!Number.isFinite(del)) reasons.push('deletion-unobserved');
    else if (finished - del > (id.role === API_ROLE ? API_GRACE_MS : WORKER_GRACE_MS)) reasons.push('grace-exceeded');
    return reasons;
  };
  const parkStage = (stage, caseId) => async (ctx) => {
    const tr = tracker([caseId]);
    const fence = await observeFence();
    await runSteps(tr, [[caseId, async () => {
      await appendWatchEvidence(ctx, true);
      const reasons = [];
      const live = new Set(fence.incarnations.map((i) => i.podUid));
      if (live.size > 0) reasons.push('survivor-pods');
      for (const r of Object.values(fence.park.roles)) if (r.desired !== 0 || r.livePods !== 0 || r.terminatingPods !== 0 || r.processes !== 0) reasons.push('park-not-quiescent');
      let shutdownOk = true;
      for (const [uid, id] of journaledIdentities(ctx.records)) {
        if (live.has(uid)) continue;
        const meta = readStreamMeta(id);
        const rs = [...meta.reasons, ...(meta.reasons.length === 0 ? await criReasons(id) : [])];
        if (rs.length > 0) { shutdownOk = false; reasons.push(...rs); }
      }
      const hj = fsx.existsSync(historyPath) ? owners.proof.readRunJournal(historyPath, fsx).ok : true;
      if (!hj) reasons.push('history-journal-invalid');
      fence.park.journalIntact = hj;
      fence.park.shutdownEvidence = shutdownOk && reasons.length === 0;
      reasons.push(...(await exposureReasons(ctx, 'inventory', fence)));
      return reasons;
    }]]);
    void stage;
    return tr.out(fence);
  };


  // ================================================================ private exposure (section c, PROOF 5.2)
  const PROBE_SCRIPT = '/app/apps/api/dist/src/foundation/health/probe.js';
  const PROBES = [['startupProbe', 'startup'], ['readinessProbe', 'ready'], ['livenessProbe', 'live']];
  const readOwnership = () => {
    const owner = owners.readRegistry(registryRoot).environmentsById?.[slotId];
    const session = owners.readSession(owners.sessionRoot(registryRoot), slotId);
    const own = owners.observeOwnership({ owner, session: session?.state === 'present' ? session.session : session ?? null });
    return { owner, own };
  };
  const podSpecReasons = (pod, tmpl) => {
    const reasons = [];
    const spec = pod.spec ?? {};
    const cs = spec.containers ?? [];
    if (cs.length !== 1 || cs[0]?.name !== API_ROLE || (spec.initContainers ?? []).length > 0 || (spec.ephemeralContainers ?? []).length > 0) reasons.push('container-set');
    if (spec.hostNetwork === true) reasons.push('host-network');
    if ([...cs, ...(spec.initContainers ?? [])].some((c) => (c.ports ?? []).some((q) => Number.isInteger(q.hostPort) && q.hostPort !== 0))) reasons.push('host-port');
    const tc = (tmpl?.spec?.template?.spec?.containers ?? [])[0];
    for (const [key, kind] of PROBES) {
      const pr = cs[0]?.[key];
      const cmd = pr?.exec?.command;
      if (!pr || pr.httpGet || pr.tcpSocket || pr.grpc || !Array.isArray(cmd) || cmd.length !== 3 || cmd[0] !== 'node' || cmd[1] !== PROBE_SCRIPT || cmd[2] !== kind) reasons.push('probe-spec');
      else if (pr.timeoutSeconds !== 2) reasons.push('probe-timeout');
      else if (tc && !isDeepEq({ p: pr.periodSeconds, f: pr.failureThreshold, t: pr.timeoutSeconds }, { p: tc[key]?.periodSeconds, f: tc[key]?.failureThreshold, t: tc[key]?.timeoutSeconds })) reasons.push('probe-thresholds');
    }
    return reasons;
  };
  const pickReason = (r, base1) => (r.timedOut || r.truncated || r.status !== 0 ? [`${base1}-exec-failed`] : []);
  const podExposure = async (ctx, phase, id) => {
    const reasons = [];
    try {
      const pod = await getPodObj(id.podName);
      if (!podMatches(pod, id)) reasons.push('identity-changed');
      const dep = await kubeJson(['-n', namespace, 'get', 'deployment', API_ROLE, '-o', 'json']).catch(() => null);
      if (!dep || dep.metadata?.uid !== id.deploymentUid) reasons.push('deployment-identity');
      reasons.push(...podSpecReasons(pod, dep));
      if (reasons.length === 0) {
        const sock = await execPod(id, SOCKET_LITERAL, EXEC_TIMEOUT_MS);
        const bad = pickReason(sock, 'socket');
        if (bad.length > 0) reasons.push(...bad);
        else {
          let j = null; try { j = JSON.parse(sock.stdout); } catch { reasons.push('socket-output-invalid'); }
          if (j) {
            if (typeof j.err === 'string') reasons.push(SOCKET_ERRORS.has(j.err) ? `socket-${j.err}` : 'socket-inspect-error');
            else if (!(j.l4 === 1 && j.l6 === 0 && j.loopback === true && j.pid1 === true && Object.keys(j).length === 4)) reasons.push('listener-scope');
          }
        }
      }
      if (reasons.length === 0) {
        for (const [, kind] of PROBES) {
          const r = await kube(['-n', namespace, 'exec', id.podName, '-c', API_ROLE, '--', 'node', PROBE_SCRIPT, kind], { timeoutMs: EXEC_TIMEOUT_MS, maxBytes: 64 * 1024 });
          if (r.timedOut || r.truncated || r.status !== 0) reasons.push(`probe-${kind}-failed`);
          else if (r.stdout !== '' || String(r.stderr ?? '') !== '') reasons.push(`probe-${kind}-output`);
        }
      }
      if (!podMatches(await getPodObj(id.podName), id)) reasons.push('identity-changed-after');
    } catch { reasons.push('observation-unavailable'); }
    const u = [...new Set(reasons)];
    await ctx.append({ type: 'private-exposure', phase, identity: id, ok: u.length === 0, reasons: u });
    return u;
  };
  const sortedItems = (list) => (list?.items ?? []);
  const inventorySig = (deployments, services) => sha256(JSON.stringify([...deployments, ...services].map((i) => [i.kind ?? '', i.metadata?.name, i.metadata?.uid]).sort()));
  const inventoryExposure = async (ctx, fence) => {
    const reasons = [];
    try {
      const active = fence.incarnations.length > 0;
      const listing = await kubeJson(['-n', namespace, 'get', 'deployments,services,ingresses,endpoints,endpointslices', '-o', 'json'], 30_000);
      const items = sortedItems(listing);
      const byKind = (k) => items.filter((i) => i.kind === k);
      const deployments = byKind('Deployment');
      const services = byKind('Service');
      if (byKind('Ingress').length > 0) reasons.push('ingress-present');
      const names = (l) => l.map((i) => i.metadata?.name).sort();
      const optional = new Set([API_ROLE, WORKER_ROLE]);
      if (!isDeepEq(names(deployments).filter((n) => !optional.has(n)), [...CANONICAL_WORKLOADS].sort())) reasons.push('default-deployments');
      if (!isDeepEq(names(services), [...CANONICAL_SERVICES].sort())) reasons.push('services-set');
      const { owner, own } = readOwnership();
      const opt = (name, rec) => (deployments.some((d) => d.metadata?.name === name) ? { deploymentUid: rec?.deploymentUid, requireZero: !active } : null);
      const v = owners.validateInventory({ items: [...deployments, ...services] }, slotId, { agentWorker: opt(WORKER_ROLE, owner?.agentWorker), apiFoundation: opt(API_ROLE, owner?.apiFoundation) });
      if (v?.ok !== true) reasons.push(`inventory-${String(v?.id ?? 'invalid').slice(0, 40)}`);
      const apiPods = (await kubeJson(['-n', namespace, 'get', 'pods', '-l', `app=${API_ROLE}`, '-o', 'json'])).items ?? [];
      const apiUids = new Set(apiPods.map((p) => p.metadata?.uid)); const apiNames = new Set(apiPods.map((p) => p.metadata?.name)); const apiIps = new Set(apiPods.flatMap((p) => [p.status?.podIP, ...(p.status?.podIPs ?? []).map((x) => x.ip)]).filter(Boolean));
      if (services.some((svc) => svc.spec?.selector?.app === API_ROLE || svc.metadata?.name === API_ROLE)) reasons.push('service-targets-api');
      for (const e of [...byKind('Endpoints'), ...byKind('EndpointSlice')]) {
        const addrs = e.kind === 'Endpoints' ? (e.subsets ?? []).flatMap((s2) => [...(s2.addresses ?? []), ...(s2.notReadyAddresses ?? [])]) : (e.endpoints ?? []).map((x) => ({ ip: (x.addresses ?? [])[0], targetRef: x.targetRef, all: x.addresses ?? [] }));
        for (const a of addrs) {
          const ips = a.all ?? [a.ip];
          if (a.targetRef && (apiUids.has(a.targetRef.uid) || apiNames.has(a.targetRef.name))) reasons.push('endpoint-targets-api');
          if (ips.some((ip) => apiIps.has(ip))) reasons.push('endpoint-api-address');
        }
      }
      for (const d of deployments.filter((x) => optional.has(x.metadata?.name))) {
        const ps = d.spec?.template?.spec ?? {};
        if (ps.hostNetwork === true) reasons.push('template-host-network');
        if ([...(ps.containers ?? []), ...(ps.initContainers ?? [])].some((c) => (c.ports ?? []).some((q) => Number.isInteger(q.hostPort) && q.hostPort !== 0))) reasons.push('template-host-port');
      }
      const sig = inventorySig(deployments.filter((d) => !optional.has(d.metadata?.name)), services);
      const baseline = ctx.records.find((r) => r.type === 'evidence' && r.kind === 'inventory-baseline');
      if (!baseline) { if (fence.incarnations.length === 0 && !ctx.records.some((r) => r.type === 'stage-begin' && r.stage !== 'preflight')) await ctx.append({ type: 'evidence', kind: 'inventory-baseline', signature: sig }); }
      else if (baseline.signature !== sig && !ctx.records.some((r) => r.stage === 'preflight' && r.type === 'evidence' && r.signature === sig)) reasons.push('default-inventory-drift');
      // owned forward / Tilt (active) or no-survivor (parked)
      if (active) {
        if (own.state !== 'active' || !own.incarnation) reasons.push('session-not-active');
        else {
          const { gamePort, tiltPort } = own.incarnation;
          const fpid = own.forward?.pid;
          let argv = null;
          try { const raw = fsx.readFileSync(`/proc/${fpid}/cmdline`); if (raw.length > 16384) throw new Error('big'); argv = raw.toString('utf8').split('\0'); if (argv.pop() !== '') throw new Error('shape'); } catch { reasons.push('forward-cmdline-unreadable'); }
          const want = ['--context', CONTEXT, '-n', namespace, 'port-forward', 'svc/game-web', `${gamePort}:3000`];
          if (argv && (argv[0].split('/').pop() !== 'kubectl' || !isDeepEq(argv.slice(1), want))) reasons.push('forward-argv');
          const again = readOwnership().own;
          if (again.forward?.pid !== fpid || again.forward?.processStartTicks !== own.forward?.processStartTicks || again.state !== 'active') reasons.push('forward-incarnation-changed');
          const t = await run('tilt', ['get', 'portforwards', '--port', String(tiltPort), '-o', 'json'], { timeoutMs: 20_000, maxBytes: 256 * 1024 });
          if (t.status === null || t.timedOut) reasons.push('tilt-unavailable');
          else if (t.status !== 0 || t.truncated) reasons.push('tilt-query-failed');
          else { let j = null; try { j = JSON.parse(t.stdout); } catch { reasons.push('tilt-output-invalid'); } if (j && !(Array.isArray(j.items) && j.items.length === 0)) reasons.push('tilt-forward-present'); }
        }
      } else if (!(own.state === 'absent' || own.state === 'parked' || own.state === 'inactive') || own.forward?.state === 'owned' || own.tilt?.state === 'owned') reasons.push('owned-process-survivor');
    } catch { reasons.push('observation-unavailable'); }
    const u = [...new Set(reasons)];
    await ctx.append({ type: 'private-exposure', phase: 'inventory', identity: null, ok: u.length === 0, reasons: u });
    return u;
  };
  hooks.exposure = async (ctx, phase, fence) => {
    let lock;
    try { lock = owners.acquireLock({ registryRoot, slotId, tryOnly: true }); } catch { return { ok: false, reasons: ['slot-lock-unavailable'] }; }
    try {
      const reasons = [];
      if (phase === 'inventory') reasons.push(...(await inventoryExposure(ctx, fence)));
      else {
        for (const id of sortedApi(fence)) reasons.push(...(await podExposure(ctx, phase, id)));
        if (phase === 'before') reasons.push(...(await inventoryExposure(ctx, fence)));
      }
      return { ok: reasons.length === 0, reasons: [...new Set(reasons)] };
    } finally { lock.release(); }
  };

  // ================================================================ watcher + finalize (section d)
  const MAX_LOG_BYTES = 4 * 1024 * 1024;
  const watchFile = join(campaignDir, 'watch.jsonl');
  const readMeta = (uid) => { try { return JSON.parse(fsx.readFileSync(join(campaignDir, metaFile(uid)), 'utf8')); } catch { return null; } };
  const watcherReasons = () => {
    const c = readWatcherCustody(fsx, campaignDir, { runId: args.runId, instance: slotId });
    if (c.legacy || c.problem) return ['watcher-custody-invalid'];
    if (c.state !== 'running') return [`watcher-${c.state}`];
    let live = false;
    try { live = owners.startTicks(c.claim.pid) === c.claim.processStartTicks; } catch { live = false; }
    return live ? [] : ['watcher-not-live'];
  };
  const watchedIdentities = () => {
    if (!fsx.existsSync(watchFile)) return [];
    const map = new Map();
    for (const line of fsx.readFileSync(watchFile, 'utf8').split('\n')) {
      if (line === '') continue;
      let r; try { r = JSON.parse(line); } catch { throw refuse('watch-malformed'); }
      if (isRec(r?.identity) && identityKey(r.identity) !== null && !map.has(r.identity.podUid)) map.set(r.identity.podUid, r.identity);
    }
    return [...map.values()];
  };
  /** Convert watcher files into driver records: watch-observation, stream status, late invalidation. */
  const appendWatchEvidence = async (ctx, withStreams) => {
    const ids = watchedIdentities();
    // Watcher rows accumulate across stages: journal only incarnations not already observed in an earlier stage.
    const seen = new Set();
    for (const r of ctx.records ?? []) if (r?.type === 'watch-observation') for (const i of r.incarnations ?? []) seen.add(i?.podUid);
    const fresh = ids.filter((i) => !seen.has(i.podUid));
    if (fresh.length > 0) await ctx.append({ type: 'watch-observation', incarnations: fresh });
    const c = readWatcherCustody(fsx, campaignDir, { runId: args.runId, instance: slotId });
    let bad = Boolean(c.problem) || c.state === 'invalid';
    for (const id of ids) {
      const m = readMeta(id.podUid);
      if (m?.state === 'invalid') bad = true;
      if (withStreams) {
        const status = m && META_OK.has(m.state) ? m.state : 'invalid';
        if (status === 'invalid') bad = true;
        await ctx.append({ type: 'stream', identity: id, status, bytes: Number.isSafeInteger(m?.bytes) ? m.bytes : 0, sha256: typeof m?.sha256 === 'string' ? m.sha256 : '' });
      }
    }
    if (bad) await ctx.append({ type: 'invalidate', reason: 'watcher-invalid' });
    return [];
  };
  const META_OK = new Set(['pending', 'complete', 'invalid']);

  /** Read-only watcher for both role selectors (full logs, no --since/--tail/--limit-bytes), exclusive campaign files. */
  const watch = async () => {
    const spawn = deps.spawn ?? nodeSpawn;
    const pollMs = deps.watchPollMs ?? 1000;
    const instance = slotId;
    if (!fsx.existsSync(join(campaignDir, 'journal.jsonl'))) return { ok: false, reasons: ['journal-missing'] };
    if (fsx.readdirSync(campaignDir).some((n) => n === CLAIM_FILE || n === STATE_FILE || n === 'watch.jsonl' || /^logs-.*\.(log|meta\.json)$/.test(n))) return { ok: false, reasons: ['prior-watch-evidence'] };
    const pid = process.pid;
    const ticks = owners.startTicks(pid);
    if (typeof ticks !== 'string') return { ok: false, reasons: ['process-identity-unavailable'] };
    let fd;
    try { fd = fsx.openSync(join(campaignDir, CLAIM_FILE), 'wx', 0o600); } catch { return { ok: false, reasons: ['claim-exists'] }; }
    try { fsx.writeSync(fd, `${JSON.stringify({ format: 1, runId: args.runId, instance, pid, processStartTicks: ticks })}\n`); fsx.fsyncSync(fd); } finally { fsx.closeSync(fd); }
    let state = 'running';
    const setState = (st) => { try { writePrivateJson(fsx, join(campaignDir, STATE_FILE), { format: 1, runId: args.runId, instance, state: st }); return true; } catch { return false; } };
    if (!setState('running')) return { ok: false, reasons: ['state-write-failed'] };
    const followers = new Map();
    const reasons = [];
    const lastSig = new Map();
    const row = (r) => { const f = fsx.openSync(watchFile, 'a', 0o600); try { fsx.writeSync(f, `${JSON.stringify(r)}\n`); fsx.fsyncSync(f); } finally { fsx.closeSync(f); } };
    const writeMeta = (f, st) => writePrivateJson(fsx, join(campaignDir, metaFile(f.id.podUid)), { format: 1, uid: f.id.podUid, name: f.id.podName, node: f.id.nodeName, containerId: f.id.containerId, restartCount: f.id.restartCount, bytes: f.size, sha256: f.hash.copy().digest('hex'), state: st });
    const invalidateFollower = (f, why) => {
      if (f.status !== 'pending') return;
      f.status = 'invalid'; reasons.push(why);
      try { f.child?.kill('SIGTERM'); } catch { /* gone */ }
      try { fsx.closeSync(f.fd); } catch { /* closed */ }
      try { writeMeta(f, 'invalid'); } catch { /* campaign state carries it */ }
      if (state === 'running') { state = 'invalid'; setState('invalid'); }
    };
    const tryComplete = (f) => {
      if (f.status !== 'pending' || !f.closed || !f.terminalSeen) return;
      if (f.exit !== 0) { invalidateFollower(f, 'log-stream-interrupted'); return; }
      try { new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(f.chunks)); } catch { invalidateFollower(f, 'log-invalid-utf8'); return; }
      try { fsx.fsyncSync(f.fd); fsx.closeSync(f.fd); writeMeta(f, 'complete'); f.status = 'complete'; f.chunks = []; } catch { invalidateFollower(f, 'meta-write-failed'); }
    };
    const startFollower = (id) => {
      const f = { id, status: 'pending', size: 0, hash: createHash('sha256'), chunks: [], closed: false, terminalSeen: false, exit: null, closedAt: null, child: null, fd: null };
      followers.set(id.podUid, f);
      if (id.restartCount !== 0) { f.fd = null; f.status = 'pending'; invalidateFollower(f, 'container-restarted'); return; }
      f.fd = fsx.openSync(join(campaignDir, logFile(id.podUid)), 'wx', 0o600);
      writeMeta(f, 'pending');
      try {
        f.child = spawn('kubectl', ['--context', CONTEXT, '-n', namespace, 'logs', '-f', id.podName, '-c', id.role], { stdio: ['ignore', 'pipe', 'pipe'], shell: false, env: { PATH: process.env.PATH, HOME: process.env.HOME, KUBECONFIG: process.env.KUBECONFIG } });
      } catch { invalidateFollower(f, 'follower-spawn-failed'); return; }
      f.child.stdout?.on('data', (d) => {
        if (f.status !== 'pending') return;
        if (f.size + d.length > MAX_LOG_BYTES) { invalidateFollower(f, 'log-overflow'); return; }
        try { fsx.writeSync(f.fd, d); } catch { invalidateFollower(f, 'log-write-failed'); return; }
        f.hash.update(d); f.chunks.push(d); f.size += d.length;
      });
      f.child.stderr?.on('data', () => undefined);
      f.child.on('error', () => invalidateFollower(f, 'follower-error'));
      f.child.on('close', (code) => { f.closed = true; f.exit = code; f.closedAt = nowMs(); tryComplete(f); });
    };
    const finished = () => {
      try {
        const lines = fsx.readFileSync(join(campaignDir, 'journal.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
        return lines.some((r) => r.type === 'stage-end' && r.stage === 'restore');
      } catch { return false; }
    };
    const poll = async () => {
      const ns = await kubeJson(['get', 'namespace', namespace, '-o', 'json']);
      const nsUid = ns?.metadata?.uid;
      const seen = new Set();
      for (const role of [API_ROLE, WORKER_ROLE]) {
        const dep = await kubeJson(['-n', namespace, 'get', 'deployment', role, '--ignore-not-found', '-o', 'json']).catch(() => null);
        const pods = (await kubeJson(['-n', namespace, 'get', 'pods', '-l', `app=${role}`, '-o', 'json'])).items ?? [];
        for (const p of pods) {
          const cs = (p.status?.containerStatuses ?? []).find((c) => c?.name === role);
          if (!cs?.containerID || !dep?.metadata?.uid) continue;
          const id = { role, namespaceUid: nsUid, deploymentUid: dep.metadata.uid, applicationGeneration: String(dep.status?.observedGeneration ?? dep.metadata.generation), podUid: p.metadata.uid, podName: p.metadata.name, nodeName: p.spec?.nodeName ?? '', containerId: stripScheme(cs.containerID), restartCount: cs.restartCount };
          seen.add(id.podUid);
          let f = followers.get(id.podUid);
          if (!f) { startFollower(id); f = followers.get(id.podUid); }
          else if (f.id.containerId !== id.containerId || f.id.restartCount !== id.restartCount || f.id.podName !== id.podName || f.id.nodeName !== id.nodeName) invalidateFollower(f, 'identity-drift');
          if (cs.state?.terminated) f.terminalSeen = true;
          const sig = JSON.stringify([p.status?.phase, p.metadata.deletionTimestamp ?? null, Boolean(cs.state?.terminated), cs.ready]);
          if (lastSig.get(id.podUid) !== sig) { lastSig.set(id.podUid, sig); row({ uid: id.podUid, name: id.podName, node: id.nodeName, containerId: id.containerId, restartCount: id.restartCount, phase: p.status?.phase ?? null, deletionTimestamp: p.metadata.deletionTimestamp ?? null, terminated: Boolean(cs.state?.terminated), ts: new Date(nowMs()).toISOString(), identity: id }); }
          tryComplete(f);
        }
      }
      for (const f of followers.values()) {
        if (!seen.has(f.id.podUid)) f.terminalSeen = true; // Pod positively gone from both selectors
        tryComplete(f);
        if (f.status === 'pending' && f.closed && !f.terminalSeen && nowMs() - f.closedAt > 20_000) invalidateFollower(f, 'log-closed-without-termination');
      }
    };
    try {
      for (;;) {
        await poll();
        if (state === 'invalid') return { ok: false, reasons: [...new Set(reasons)] };
        if (finished() && [...followers.values()].every((f) => f.status === 'complete')) {
          if (!setState('closed-after-finalize')) return { ok: false, reasons: ['state-write-failed'] };
          return { ok: true, reasons: [] };
        }
        await sleep(pollMs);
      }
    } catch (e) {
      for (const f of followers.values()) invalidateFollower(f, 'watch-error');
      if (state === 'running') setState('invalid');
      return { ok: false, reasons: [String(e?.code ?? 'watch-error')] };
    } finally {
      for (const f of followers.values()) { try { f.child?.kill('SIGTERM'); } catch { /* gone */ } }
    }
  };

  const readRetainedStream = async (identity) => {
    const m = readStreamMeta(identity);
    return m.reasons.length === 0 ? m.text : null;
  };

  const finalize = async (ctx) => {
    const tr = tracker(['shutdown', 'privacy', 'cleanup']);
    const fence = await observeFence();
    const priv = {};
    await runSteps(tr, [
      ['shutdown', async () => {
        await appendWatchEvidence(ctx, true);
        const reasons = [];
        const c = readWatcherCustody(fsx, campaignDir, { runId: args.runId, instance: slotId });
        if (c.problem || c.state !== 'closed-after-finalize') reasons.push('watcher-not-closed');
        if (fence.incarnations.length > 0) reasons.push('survivor-pods');
        for (const r of Object.values(fence.park.roles)) if (r.desired !== 0 || r.livePods !== 0 || r.terminatingPods !== 0 || r.processes !== 0) reasons.push('park-not-quiescent');
        const live = new Set(fence.incarnations.map((i) => i.podUid));
        const ids = new Map([...journaledIdentities(ctx.records), ...watchedIdentities().map((i) => [i.podUid, i])]);
        for (const [uid, id] of ids) {
          if (live.has(uid)) continue;
          const meta = readStreamMeta(id);
          reasons.push(...meta.reasons, ...(meta.reasons.length === 0 ? await criReasons(id) : []));
        }
        return reasons;
      }],
      ['privacy', async () => {
        const wo = { type: 'watch-observation', incarnations: watchedIdentities() };
        const expected = expectedIncarnations([...ctx.records, wo]);
        const set = canarySet(ctx.records);
        const reasons = [];
        if (set.canaryCount === 0) reasons.push('canaries-missing');
        if (expected.malformed?.length > 0) reasons.push('incarnation-malformed');
        for (const { identity } of expected.map.values()) {
          const m = readStreamMeta(identity);
          if (m.reasons.length > 0) {
            reasons.push(...m.reasons);
            await ctx.append({ type: 'privacy-scan', identity, streamBytes: 0, streamSha256: '', canaryCount: set.canaryCount, canarySetSha256: set.canarySetSha256, hits: null, ok: false, reasons: ['stream-unavailable'] });
            continue;
          }
          const ev = evaluatePrivacy(m.text, set.strings);
          await ctx.append({ type: 'stream', identity, status: 'complete', bytes: m.bytes, sha256: m.sha256 });
          await ctx.append({ type: 'privacy-scan', identity, streamBytes: m.bytes, streamSha256: m.sha256, canaryCount: set.canaryCount, canarySetSha256: set.canarySetSha256, hits: ev.hits, ok: ev.ok === true, reasons: ev.ok ? [] : ev.reasons.slice(0, 1) });
          if (ev.ok !== true) reasons.push(...ev.reasons);
        }
        priv.count = expected.map.size;
        return reasons;
      }],
      ['cleanup', async () => [
        ...(await exposureReasons(ctx, 'inventory', fence)),
        ...verifyPreparedReceipts(),
        ...(fsx.existsSync(historyPath) && !owners.proof.readRunJournal(historyPath, fsx).ok ? ['history-journal-invalid'] : []),
      ]],
    ]);
    fence.park.journalIntact = true;
    fence.park.shutdownEvidence = tr.allPass();
    return tr.out(fence);
  };

  const adapters = {
    readOriginalWorker, observeFence: async () => observeFence(), preflight, prepareArtifacts, compatibility,
    one, parkOne: parkStage('park-one', 'park-one'), restartOne, parkRestart: parkStage('park-restart', 'park-restart'), three,
    restore: parkStage('restore', 'restore-park'),
    finalize, readRetainedStream, watch,
  };
  void [hooks, ownerDeps, EXEC_TIMEOUT_MS];
  return adapters;
}
