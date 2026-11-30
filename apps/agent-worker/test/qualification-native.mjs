/**
 * Native adapters for the WR-E1-06 qualification stage driver. Importing this module
 * has no side effects. Every process, file, clock and owner seam is injectable through
 * `deps`, so the adapters are constructible and testable without a cluster, Docker,
 * Temporal or a provider. Defaults (used only by the operator CLI) shell out to
 * `kubectl` (read-only verbs: get, logs, exec of fixed read commands, get --raw) and
 * `docker` (image inspect and the one bounded `docker run --rm --network none` replay).
 *
 * Nothing here scales, patches, deletes, applies, starts or parks anything. Slot
 * activation and park stay with the owner's lifecycle commands. Normal client calls go
 * through `runAgentCommand` and framed proof sessions through `withOwnedAgentExec`
 * (via dev-agent-proof-session.mjs), so slot lock custody stays with the owners.
 */

import { createHash, randomUUID } from 'node:crypto';
import * as nodeFs from 'node:fs';
import { spawn as nodeSpawn, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readWatcherCustody, metaFile, META_STATES } from './qualification-watch.mjs';
import { observeProcessIncarnation } from '../../../tools/dev-environments/src/domain/dev-process-identity.mjs';
import { readRunJournal } from '../../../tools/dev-environments/src/application/dev-agent-proof-session.mjs';

export const CONTEXT = 'kind-offscreen-dev';
export const CONTAINER = 'agent-worker';
export const DEPLOYMENT = 'agent-worker';
export const WORKFLOW_ID_PREFIX = 'agent-core-e1-';
export const KUBECTL_TIMEOUT_MS = 20_000;
export const EXEC_TIMEOUT_MS = 10_000;
export const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
export const SAMPLE_INTERVAL_MS = 1000;
export const REPLAY_MEMORY_BOUND = '1024m';
export const MIN_REPLAY_HEADROOM_BYTES = 2 * 1024 * 1024 * 1024;
const REPLAY_STDOUT_BYTES = 64 * 1024;
const MIB = 1048576;

export class NativeAdapterError extends Error {
  constructor(code, message = code) { super(message); this.name = 'NativeAdapterError'; this.code = code; }
}
const refuse = (code, message) => new NativeAdapterError(code, message);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const isRec = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// ------------------------------------------------------------- process seams

/** Default async runner: no shell, bounded output, hard timeout, stdin from `input`. */
export function defaultRun(spawn = nodeSpawn) {
  return (command, argv, { input, timeoutMs = KUBECTL_TIMEOUT_MS, maxBytes = MAX_OUTPUT_BYTES } = {}) => new Promise((resolveRun) => {
    const started = Date.now();
    let out = Buffer.alloc(0);
    let err = Buffer.alloc(0);
    let truncated = false;
    let timedOut = false;
    let settled = false;
    let child;
    const finish = (status, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveRun({ status, signal, stdout: out.toString('utf8'), stdoutBytes: out, stderr: err.toString('utf8').slice(0, 2000), timedOut, truncated, durationMs: Date.now() - started });
    };
    const timer = setTimeout(() => { timedOut = true; try { child?.kill('SIGKILL'); } catch { /* gone */ } }, timeoutMs);
    try {
      child = spawn(command, argv, { stdio: ['pipe', 'pipe', 'pipe'], shell: false, env: { PATH: process.env.PATH, HOME: process.env.HOME, KUBECONFIG: process.env.KUBECONFIG, DOCKER_HOST: process.env.DOCKER_HOST } });
    } catch { finish(null, null); return; }
    child.stdout?.on('data', (d) => { if (out.length + d.length > maxBytes) { truncated = true; return; } out = Buffer.concat([out, d]); });
    child.stderr?.on('data', (d) => { if (err.length < 4000) err = Buffer.concat([err, d]); });
    child.on('error', () => finish(null, null));
    child.on('close', (code, signal) => finish(code, signal));
    child.stdin?.on?.('error', () => undefined);
    try { child.stdin?.end(input ?? ''); } catch { /* closed */ }
  });
}

export function defaultRunSync() {
  return (command, argv) => spawnSync(command, argv, { encoding: 'utf8', timeout: KUBECTL_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES, shell: false });
}

// ----------------------------------------------------------------- parsers

export function parseQuantity(text) {
  if (typeof text === 'number' && Number.isSafeInteger(text)) return text;
  const m = /^([0-9]+)(Ki|Mi|Gi)?$/.exec(String(text ?? ''));
  if (!m) return null;
  return Number(m[1]) * ({ Ki: 1024, Mi: MIB, Gi: 1024 * MIB }[m[2]] ?? 1);
}

const intOf = (v) => (typeof v === 'string' && /^[0-9]+$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : null);

/** memory.stat / key-value text -> object of integers. */
export function parseKeyValues(text) {
  const out = {};
  for (const line of String(text ?? '').split('\n')) {
    const m = /^([a-z_]+) ([0-9]+)$/.exec(line.trim());
    if (m) out[m[1]] = Number(m[2]);
  }
  return out;
}

/** `cat memory.current memory.stat` output: first line is memory.current. */
export function parseSample(text) {
  const [first, ...rest] = String(text ?? '').split('\n');
  const current = intOf(first.trim());
  const inactiveFile = parseKeyValues(rest.join('\n')).inactive_file;
  if (current === null || !Number.isSafeInteger(inactiveFile)) return null;
  return { current, inactiveFile };
}

const EVENT_NAMES = Object.freeze({
  1: 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED', 2: 'EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED', 3: 'EVENT_TYPE_WORKFLOW_EXECUTION_FAILED',
  4: 'EVENT_TYPE_WORKFLOW_EXECUTION_TIMED_OUT', 7: 'EVENT_TYPE_WORKFLOW_TASK_COMPLETED', 8: 'EVENT_TYPE_WORKFLOW_TASK_TIMED_OUT',
  9: 'EVENT_TYPE_WORKFLOW_TASK_FAILED', 10: 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED', 12: 'EVENT_TYPE_ACTIVITY_TASK_COMPLETED',
  13: 'EVENT_TYPE_ACTIVITY_TASK_FAILED', 14: 'EVENT_TYPE_ACTIVITY_TASK_TIMED_OUT', 16: 'EVENT_TYPE_ACTIVITY_TASK_CANCELED',
  18: 'EVENT_TYPE_WORKFLOW_EXECUTION_TERMINATED', 19: 'EVENT_TYPE_WORKFLOW_EXECUTION_CANCELED', 20: 'EVENT_TYPE_WORKFLOW_EXECUTION_CONTINUED_AS_NEW',
});
const FAILURE_EVENTS = new Set([
  'EVENT_TYPE_WORKFLOW_EXECUTION_FAILED', 'EVENT_TYPE_WORKFLOW_EXECUTION_TIMED_OUT', 'EVENT_TYPE_WORKFLOW_TASK_FAILED',
  'EVENT_TYPE_WORKFLOW_TASK_TIMED_OUT', 'EVENT_TYPE_ACTIVITY_TASK_FAILED', 'EVENT_TYPE_ACTIVITY_TASK_TIMED_OUT',
  'EVENT_TYPE_ACTIVITY_TASK_CANCELED', 'EVENT_TYPE_WORKFLOW_EXECUTION_TERMINATED', 'EVENT_TYPE_WORKFLOW_EXECUTION_CANCELED',
]);

/** Event type as its protobuf name whether the history carries enum names (proto-JSON) or native numbers. */
export function eventTypeName(event) {
  const t = event?.eventType;
  if (typeof t === 'string') return t;
  if (Number.isInteger(t)) return EVENT_NAMES[t] ?? `EVENT_TYPE_UNKNOWN_${t}`;
  return 'EVENT_TYPE_UNSPECIFIED';
}

function decodeJsonPayload(payload) {
  const enc = payload?.metadata?.encoding;
  const decoded = typeof enc === 'string' ? Buffer.from(enc, 'base64').toString('utf8') : null;
  if (decoded !== 'json/plain' || typeof payload?.data !== 'string') throw refuse('history-payload-unsupported');
  return JSON.parse(Buffer.from(payload.data, 'base64').toString('utf8'));
}

/** Normalize replay-compatible proto-JSON history into the driver's exact-run shape. Throws on malformed. */
export function normalizeHistory(historyJson, { workflowId, runId }) {
  let history;
  try { history = typeof historyJson === 'string' ? JSON.parse(historyJson) : historyJson; } catch { throw refuse('history-malformed'); }
  const events = history?.events;
  if (!Array.isArray(events) || events.length === 0) throw refuse('history-malformed');
  if (eventTypeName(events[0]) !== 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED') throw refuse('history-malformed');
  const started = events[0].workflowExecutionStartedEventAttributes;
  if (!isRec(started)) throw refuse('history-malformed');
  const payloads = started.input?.payloads;
  if (!Array.isArray(payloads) || payloads.length !== 1) throw refuse('history-malformed');
  let startArgs;
  try { startArgs = decodeJsonPayload(payloads[0]); } catch { throw refuse('history-payload-unsupported'); }
  const schedules = [];
  const completions = [];
  let failures = 0;
  let executions = 1 + (typeof started.continuedExecutionRunId === 'string' && started.continuedExecutionRunId.length > 0 ? 1 : 0);
  for (const e of events) {
    const name = eventTypeName(e);
    if (FAILURE_EVENTS.has(name)) failures += 1;
    if (name === 'EVENT_TYPE_WORKFLOW_EXECUTION_CONTINUED_AS_NEW') executions += 1;
    if (name === 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED') {
      const a = e.activityTaskScheduledEventAttributes;
      schedules.push({ eventId: Number(e.eventId), type: a?.activityType?.name ?? null, activityId: a?.activityId ?? null });
    }
    if (name === 'EVENT_TYPE_ACTIVITY_TASK_COMPLETED') completions.push({ scheduledEventId: Number(e.activityTaskCompletedEventAttributes?.scheduledEventId) });
  }
  return {
    workflowId, runId, taskQueue: started.taskQueue?.name ?? null, startType: started.workflowType?.name ?? null,
    startArgs, executions, failures, schedules, completions, eventCount: events.length,
  };
}

/** Parse static diagnostic lines; unparsable lines stay in rawText only. */
export function parseLogEvents(text, podUid) {
  const events = [];
  for (const line of String(text).split('\n')) {
    if (!line.startsWith('{')) continue;
    try {
      const o = JSON.parse(line);
      if (isRec(o) && typeof o.event === 'string') events.push({ ...o, podUid });
    } catch { /* not a diagnostic line */ }
  }
  return events;
}

const stripScheme = (id) => String(id ?? '').replace(/^[a-z]+:\/\//, '');

// ------------------------------------------------------------------- owners

async function loadOwners() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'tools', 'dev-environments', 'src');
  const load = (rel) => import(pathToFileURL(join(root, rel)).href);
  const loaderUrl = pathToFileURL(join(root, '..', '..', '..', 'infra', 'images', 'distribution', 'kind-image-loader.mjs')).href;
  const loader = await import(loaderUrl);
  const [registry, session, observation, park, status, client, proof, lifecycle, procs] = await Promise.all([
    load('domain/dev-worktree-registry.mjs'), load('domain/dev-environment-session.mjs'), load('application/dev-agent-observation.mjs'),
    load('application/dev-agent-park.mjs'), load('application/dev-status.mjs'), load('application/dev-agent-client.mjs'),
    load('application/dev-agent-proof-session.mjs'), load('application/dev-lifecycle.mjs'), load('domain/dev-process-identity.mjs'),
  ]);
  return {
    readRegistry: registry.readExistingRegistryV2, acquireLock: registry.acquireSlotOperationLock,
    sessionRoot: session.environmentSessionRoot, readSession: session.readEnvironmentSession,
    // Shared read-only v2 ownership authority (never signals) and the lifecycle's read-only loopback port probe.
    observeOwnership: session.observeV2SessionOwnership, probePort: lifecycle.probeLoopbackPortOccupied,
    assertSession: session.assertSessionAgentWorkerMatchesRecord,
    classify: observation.classifyAgentWorker, collectObservation: observation.collectAgentWorkerObservation,
    loadManifest: observation.loadFrozenAgentManifest, readRecord: park.readSelectedAgentRecord,
    resolveImageIds: (image, runSync) => status.resolveDevImageConfigIds(image, runSync),
    runAgentCommand: client.runAgentCommand, runHistorySession: proof.runHistorySession,
    registryRoot: lifecycle.devWorktreeRegistryRoot, startTicks: procs.readProcessStartTicks,
    // Fresh read-only identity proof and actual-image receipt (loader owner; synchronous bounded docker/kind reads).
    verifyImage: loader.verifyAdmittedAgentImage, readBundleEvidence: loader.readAgentBundleEvidence,
    ...(await loadTemporal(load)),
  };
}

/** Read-only Temporal namespace seams: the tenant derivation, a describe, and the strict WR-E1-05 observer. */
async function loadTemporal(load) {
  const tenant = await load('adapters/dev-temporal-tenant.mjs');
  const ns = await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'infra', 'platform', 'temporal', 'namespaces.mjs')).href);
  return {
    temporalName: (slotId) => tenant.deriveDevTemporalTenant(slotId).temporalNamespace,
    describeTemporal: (name) => ns.describeTemporalNamespace('dev', name),
    observeRegistered: (name, id) => ns.observeRegisteredDevNamespace(name, id),
  };
}

async function loadApp(repoRoot) {
  const dist = join(repoRoot, 'apps', 'agent-worker', 'dist');
  const load = (rel) => import(pathToFileURL(join(dist, rel)).href);
  const [config, execution, profile, build] = await Promise.all([load('config.js'), load('client/execution.js'), load('workloads/storyteller/profile.js'), load('build-bundle.js')]);
  const receipt = JSON.parse(nodeFs.readFileSync(join(dist, 'bundle-receipt.json'), 'utf8'));
  // Expected composition from the trusted host: resolved installed packages and the clean-source lockfile. The host
  // bundle bytes/hash are discarded; they are never compared to the admitted image (hashes may legitimately differ).
  let expected;
  try {
    const composition = build.resolveComposition(join(dist, 'build-bundle.js'));
    build.assertComposition(composition);
    const pluginSnapshot = build.assertLockfileComposition(nodeFs.readFileSync(join(repoRoot, 'pnpm-lock.yaml'), 'utf8'));
    expected = { pins: build.buildReceipt(composition, pluginSnapshot, '', 'workloads/storyteller/workflow.js').pins, pluginSnapshot };
  } catch { throw refuse('stale-composition', 'Host composition or lockfile is not a valid expected composition.'); }
  if (!isDeepStrictEqual(receipt.pins, expected.pins) || receipt.pluginSnapshot !== expected.pluginSnapshot) {
    throw refuse('stale-composition', 'Host receipt pins/pluginSnapshot differ from the resolved composition; rebuild the host app.');
  }
  return {
    queue: config.TASK_QUEUE, env: config.ENV, workflowType: execution.WORKFLOW_TYPE, completedText: profile.COMPLETED_TEXT,
    pins: expected.pins, pluginSnapshot: expected.pluginSnapshot,
  };
}

// ------------------------------------------------------------------ adapters

/**
 * @param {{ instance: string, runId: string, stage: string, twoReplicasNotAdmitted?: boolean }} args
 * @param {object} [deps] every seam; see defaults below
 */
export async function createNativeAdapters(args, deps = {}) {
  const repoRoot = resolve(deps.repoRoot ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'));
  const fsx = deps.fs ?? nodeFs;
  const run = deps.run ?? defaultRun();
  const runSync = deps.runSync ?? defaultRunSync();
  const owners = deps.owners ?? await loadOwners();
  const app = deps.app ?? await loadApp(repoRoot);
  const nowMs = deps.nowMs ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => { setTimeout(r, ms); }));
  const instance = args.instance;
  const namespace = `offscreen-${instance}`;
  const registryRoot = deps.registryRoot ?? owners.registryRoot();
  const runDir = join(repoRoot, '.offscreen', 'qualification', args.runId);
  const journalFile = join(runDir, 'journal.jsonl');
  const kube = (argv, opts) => run('kubectl', ['--context', CONTEXT, ...argv], opts);
  const kubeJson = async (argv, budgetMs) => {
    const r = await kube(argv, budgetMs === undefined ? undefined : { timeoutMs: Math.min(KUBECTL_TIMEOUT_MS, budgetMs) });
    if (r.status !== 0 || r.timedOut || r.truncated) throw refuse('kubectl-failed', `kubectl ${argv[0]} failed`);
    try { return JSON.parse(r.stdout); } catch { throw refuse('kubectl-output-invalid'); }
  };
  // ---- exact Pod/container identity ----------------------------------------
  // The persistent authority is the private run journal (stage-begin/stage-end fence Pod rows). `fresh` holds ONLY the
  // tuple frozen by this invocation's first observation of a new UID, before the driver publishes it; it never
  // overrides or outlives a journaled tuple and is not discovered from live Pod names.
  const TUPLE_KEYS = ['uid', 'name', 'node', 'containerId', 'restartCount', 'generation'];
  const nonEmpty = (v) => typeof v === 'string' && v.length > 0;
  const tupleOf = (row) => {
    if (!isRec(row) || typeof row.uid !== 'string' || !UUID.test(row.uid) || !nonEmpty(row.name) || !nonEmpty(row.node) || !nonEmpty(row.containerId) ||
      !Number.isSafeInteger(row.restartCount) || row.restartCount < 0 || !nonEmpty(row.generation)) return null;
    return Object.fromEntries(TUPLE_KEYS.map((k) => [k, row[k]]));
  };
  const sameTuple = (x, y) => TUPLE_KEYS.every((k) => x[k] === y[k]);
  const fresh = new Map(); // pod uid -> tuple frozen by this invocation, not yet journaled
  /** Strict read of the run journal: every stage fence's ready Pod tuples and the admitted node names. */
  const hydrate = () => {
    const read = readRunJournal(journalFile, fsx);
    if (!read.ok) throw refuse(read.reason, 'Run journal is uncertain; stop.');
    const tuples = new Map();
    let nodes = null;
    for (const rec of read.records) {
      if (rec.type === 'stage-begin' && isRec(rec.artifact?.nodes) && nodes === null) nodes = Object.keys(rec.artifact.nodes);
      if (rec.type !== 'stage-begin' && rec.type !== 'stage-end') continue;
      if (rec.runId !== args.runId) throw refuse('journal-run-mismatch', 'Control record belongs to another run.');
      // An unobserved stage-end carries no identity and is never proof of a new one.
      if (rec.type === 'stage-end' && rec.fence?.unobserved === true) continue;
      if (!Array.isArray(rec.fence?.pods)) throw refuse('journal-fence-malformed', 'Stage fence has no Pod rows.');
      const seen = new Set();
      for (const row of rec.fence.pods) {
        if (!isRec(row) || typeof row.ready !== 'boolean' || typeof row.uid !== 'string' || seen.has(row.uid)) throw refuse('journal-fence-malformed', 'Malformed or duplicate fence Pod row.');
        seen.add(row.uid);
        if (!row.ready) continue; // not a serving identity
        const t = tupleOf(row);
        if (t === null) throw refuse('journal-tuple-invalid', 'A ready fence Pod row lacks the complete identity tuple.');
        const prior = tuples.get(t.uid);
        if (prior !== undefined && !sameTuple(prior, t)) throw refuse('journal-tuple-inconsistent', 'The same Pod UID carries two identities in the journal.');
        tuples.set(t.uid, t);
      }
    }
    return { tuples, nodes };
  };
  /** Freeze a first-observed tuple for this invocation; a different tuple for a frozen UID refuses. */
  const remember = (tuple, journaled) => {
    const prior = journaled.tuples.get(tuple.uid) ?? fresh.get(tuple.uid);
    if (prior !== undefined) {
      if (!sameTuple(prior, tuple)) throw refuse('pod-identity-drift', 'A frozen Pod UID changed container, restart, node or generation.');
      return prior;
    }
    fresh.set(tuple.uid, tuple);
    return tuple;
  };
  /** Frozen tuple of a historical or current-first-observed UID. Never discovers or rebinds a UID by live Pod name. */
  const podInfo = async (uid) => {
    const journaled = hydrate();
    const t = journaled.tuples.get(uid) ?? null;
    const f = fresh.get(uid) ?? null;
    if (t !== null && f !== null && !sameTuple(t, f)) throw refuse('pod-identity-drift', 'In-memory tuple differs from the journaled tuple.');
    const info = t ?? f;
    if (info === null) throw refuse('pod-unknown', 'Pod UID is not in the journaled or first-observed set.');
    return { ...info, admittedNodes: admittedNodes(journaled) };
  };
  const admittedNodes = (journaled) => {
    const names = journaled.nodes ?? Object.keys(readRecord()?.binding?.nodes ?? {});
    if (names.length === 0) throw refuse('admitted-node-unknown', 'No admitted dev node set is known.');
    return names;
  };
  const deadlineOf = (budgetMs) => (budgetMs === undefined ? null : nowMs() + budgetMs);
  /** Per-subprocess timeout: the default cap bounded by what remains of the stage budget. */
  const capMs = (deadline, cap = KUBECTL_TIMEOUT_MS) => {
    if (deadline === null) return cap;
    const left = deadline - nowMs();
    if (left <= 0) throw refuse('window-exhausted', 'measurement budget exhausted');
    return Math.min(cap, left);
  };
  /** Exact Pod by name: the object, null only when positively NotFound, otherwise refusal (unknown is never gone). */
  const getPod = async (name, deadline) => {
    const r = await kube(['-n', namespace, 'get', 'pod', name, '-o', 'json'], { timeoutMs: capMs(deadline), maxBytes: MAX_OUTPUT_BYTES });
    if (r.timedOut || r.truncated) throw refuse('pod-read-failed', 'Pod read timed out or was truncated.');
    if (r.status !== 0) {
      if (/\(NotFound\)|not found/i.test(String(r.stderr ?? ''))) return null;
      throw refuse('pod-read-failed', 'Pod read failed.');
    }
    try { return JSON.parse(r.stdout); } catch { throw refuse('pod-read-failed', 'Pod output is not JSON.'); }
  };
  const namedStatus = (pod) => (pod?.status?.containerStatuses ?? []).find((c) => c?.name === CONTAINER) ?? null;
  /** Live Pod must be exactly the frozen identity: namespace, name, UID, node, container ID, restart, named container, not deleting. */
  const verifyPod = (pod, info) => {
    const cs = namedStatus(pod);
    const same = pod?.metadata?.namespace === namespace && pod.metadata.name === info.name && pod.metadata.uid === info.uid &&
      !pod.metadata.deletionTimestamp && pod.spec?.nodeName === info.node && info.admittedNodes.includes(pod.spec.nodeName) &&
      cs !== null && stripScheme(cs.containerID) !== '' && stripScheme(cs.containerID) === info.containerId && cs.restartCount === info.restartCount;
    if (!same) throw refuse('pod-identity-changed', 'The live Pod is not the frozen identity.');
  };
  const strictText = (r) => {
    if (Buffer.isBuffer(r.stdoutBytes)) {
      try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(r.stdoutBytes); } catch { throw refuse('logs-invalid-utf8', 'Log is not valid UTF-8.'); }
    }
    if (typeof r.stdout !== 'string' || r.stdout.includes('\uFFFD')) throw refuse('logs-invalid-utf8', 'Log is not valid UTF-8.');
    return r.stdout;
  };
  /**
   * Complete current-container log bracketed by exact Pod reads before and after. No server-side limit, tail, since or
   * previous selection: the runner holds the whole output under its cap or the read is refused. `{ gone: true }` only
   * when the Pod is positively NotFound before the read.
   */
  const checkedLog = async (info, deadline) => {
    const pre = await getPod(info.name, deadline);
    if (pre === null) return { gone: true };
    verifyPod(pre, info);
    const r = await kube(['-n', namespace, 'logs', info.name, '-c', CONTAINER, '--tail=-1'], { timeoutMs: capMs(deadline), maxBytes: MAX_OUTPUT_BYTES });
    if (r.status !== 0 || r.timedOut === true || r.truncated === true) throw refuse('logs-unavailable', 'Live log read failed, timed out or was not complete.');
    const text = strictText(r);
    const post = await getPod(info.name, deadline);
    if (post === null) throw refuse('pod-identity-changed', 'The Pod vanished during the log read.');
    verifyPod(post, info);
    return { gone: false, text };
  };
  const generationFromText = (text) => {
    const gens = new Set(parseLogEvents(text, 'x').filter((e) => e.event === 'startup').map((e) => e.generation));
    const [g] = [...gens];
    if (gens.size !== 1 || !nonEmpty(g)) throw refuse('generation-unavailable', 'No unique application startup generation.');
    return g;
  };
  const execRead = (info, argv, timeoutMs = EXEC_TIMEOUT_MS) =>
    kube(['-n', namespace, 'exec', info.name, '-c', CONTAINER, '--', ...argv], { timeoutMs });

  // ---- owner reads ---------------------------------------------------------
  const readOwner = () => {
    const owner = owners.readRegistry(registryRoot).environmentsById?.[instance];
    if (!owner || owner.worktreePath === null) throw refuse('slot-not-attached', `${instance} is not an attached owned slot.`);
    if (resolve(String(owner.worktreePath)) !== repoRoot) throw refuse('foreign-checkout', `${instance} belongs to another checkout.`);
    if (owner.namespace !== namespace || owner.cluster !== CONTEXT) throw refuse('slot-identity', 'Slot namespace or cluster differs from the selected instance.');
    return owner;
  };
  const readRecord = () => owners.readRecord(registryRoot, { slotId: instance, namespace }) ?? null;
  const git = async (argv) => {
    const r = await run('git', ['-C', repoRoot, ...argv], { timeoutMs: 20_000 });
    if (r.status !== null && r.status > 1) throw refuse('git-failed');
    return r;
  };

  const sourceState = async () => {
    const head = await git(['rev-parse', 'HEAD']);
    const sourceSha = head.stdout.trim();
    if (!/^[0-9a-f]{40}$/.test(sourceSha)) throw refuse('source-sha-unavailable');
    // Tracked changes AND untracked files that are not ignored (ignored .offscreen evidence is expected).
    const dirty = await git(['status', '--porcelain']);
    if (dirty.status !== 0) throw refuse('git-failed');
    return { sourceSha, worktreeClean: dirty.stdout.trim().length === 0 };
  };
  // Static contract constants plus the CURRENT source state. Tenant and artifact identity are NOT here: they are
  // journaled once (initial tenant, first admitted artifact) and every later stage must match that journal.
  const expectations = async () => {
    readOwner();
    return Object.freeze({
      ...(await sourceState()), queue: app.queue, workflowType: app.workflowType, owner: instance, replayMemoryBound: REPLAY_MEMORY_BOUND,
      workflowId: (uuid) => `${WORKFLOW_ID_PREFIX}${uuid}`,
      outcomeOf: () => ({ status: 'completed', text: app.completedText, steps: 1, toolCalls: 0 }),
    });
  };
  const temporalIdentity = async () => {
    const name = owners.temporalName(instance);
    const described = await owners.describeTemporal(name);
    if (described?.status !== 'ready' || typeof described.id !== 'string') throw refuse('temporal-namespace-unobserved');
    const strict = await owners.observeRegistered(name, described.id);
    if (strict?.ok !== true || strict.id !== described.id) throw refuse('temporal-not-registered', String(strict?.reason ?? 'unknown'));
    return { name, id: strict.id, registered: true, retentionSeconds: strict.retentionSeconds };
  };
  /** Initial tenant identity from the owned slot and the cluster, valid for a never-selected parked slot. */
  const initialIdentity = async () => {
    readOwner();
    const ns = await kubeJson(['get', 'namespace', namespace, '-o', 'json']);
    const temporal = await temporalIdentity();
    return {
      ...(await sourceState()), owner: instance, namespaceUid: ns.metadata?.uid ?? null, temporalId: temporal.id,
      temporalRetentionSeconds: temporal.retentionSeconds, temporalName: temporal.name, inventory: await inventory(),
    };
  };
  /** The first admitted immutable artifact, from the active owner record. Called once, at the first lean stage. */
  const admittedArtifact = async () => {
    const record = readRecord();
    const binding = record?.binding ?? null;
    if (!binding || record.phase !== 'active') throw refuse('artifact-unadmitted', 'No active admitted record.');
    let proof;
    let actual;
    try {
      proof = owners.verifyImage(binding);
      actual = owners.readBundleEvidence({ ref: binding.ref, expectedDigest: binding.digest });
    } catch { throw refuse('image-proof-failed', 'Fresh admitted-image proof or actual bundle receipt failed.'); }
    if (proof?.digest !== binding.digest || !isDeepStrictEqual(proof?.nodes, binding.nodes)) throw refuse('image-proof-mismatch');
    if (actual?.bundleSha256 !== binding.bundleSha256) throw refuse('bundle-receipt-differs-from-admitted-image');
    if (!isDeepStrictEqual(actual.pins, app.pins) || actual.pluginSnapshot !== app.pluginSnapshot) throw refuse('image-composition-differs-from-host');
    return {
      imageRef: binding.ref, imageFingerprint: binding.fingerprint, loaderDigest: binding.digest, imageId: binding.digest,
      bundleSha256: actual.bundleSha256, pins: actual.pins, pluginSnapshot: actual.pluginSnapshot, nodes: structuredClone(binding.nodes),
      namespaceUid: record.namespaceUid, temporalId: record.temporalNamespaceId,
    };
  };

  // ---- observation fence ---------------------------------------------------
  let baseline = null;
  /** Inventory plus whether exactly the six legacy Deployments are each OBSERVED at zero desired and zero actual replicas. */
  const readInventory = async () => {
    const get = async (kind) => (await kubeJson(['-n', namespace, 'get', kind, '-o', 'json'])).items ?? [];
    const [deployments, statefulsets, secrets, services, ingresses] = await Promise.all([get('deployments'), get('statefulsets'), get('secrets'), get('services'), get('ingresses')]);
    const names = (items, skipAgent = false) => items.filter((i) => !(skipAgent && i.metadata?.name === DEPLOYMENT)).map((i) => `${i.metadata.name}@${i.metadata.uid}`).sort();
    const six = deployments.filter((d) => d.metadata?.name !== DEPLOYMENT);
    const zero = (v) => v === undefined || v === 0;
    const legacySixZero = six.length === WORKLOADS.length && sameSet(six.map((d) => d.metadata?.name), WORKLOADS) &&
      six.every((d) => d.spec?.replicas === 0 && zero(d.status?.replicas) && zero(d.status?.readyReplicas) && zero(d.status?.availableReplicas));
    return { inventory: { six: names(deployments, true), three: names(statefulsets), secrets: names(secrets), services: names(services), ingresses: names(ingresses) }, legacySixZero };
  };
  const inventory = async () => (await readInventory()).inventory;
  const readBaseline = () => {
    if (baseline) return baseline;
    if (!fsx.existsSync(journalFile)) return null;
    for (const line of fsx.readFileSync(journalFile, 'utf8').split('\n')) {
      if (!line.startsWith('{')) continue;
      try { const r = JSON.parse(line); if (r.type === 'stage-begin' && r.fence?.inventory) { baseline = r.fence.inventory; return baseline; } } catch { /* uncertain journal is the driver's refusal */ }
    }
    return null;
  };
  /** Application startup generation from the same checked complete live log read; missing or ambiguous refuses. */
  const generationOf = async (info, deadline = null) => {
    const res = await checkedLog(info, deadline);
    if (res.gone) throw refuse('pod-identity-changed', 'The Pod is gone.');
    return generationFromText(res.text);
  };
  const containerOf = (spec) => (spec?.containers ?? []).find((c) => c.name === CONTAINER) ?? spec?.containers?.[0];
  const envValue = (c, name) => (c?.env ?? []).find((e) => e.name === name)?.value ?? null;

  const WORKLOADS = ['game-api', 'game-authority', 'game-control', 'game-executor', 'game-relay', 'game-web'];
  const SERVICES = ['game-api', 'game-authority', 'game-web'];
  const bare = (list) => list.map((x) => x.split('@')[0]);
  const sameSet = (list, expected) => list.length === expected.length && [...list].sort().every((n, i) => n === expected[i]);
  /**
   * True only on the shared verified parked result with both original processes observed stopped, settled session,
   * exact owner, both loopback ports unoccupied, six legacy replicas observed zero and a known optional UID
   * zero/podless. Missing/corrupt/unreadable session or any unknown probe is false. Never signals, never mutates.
   */
  const ownedProcessesStopped = async ({ owner, rawSession, sessionKnown, sessionMatchesRecord, record, deployment, observation, legacySixZero }) => {
    if (!sessionKnown || rawSession === null || !sessionMatchesRecord || legacySixZero !== true) return false;
    if (record !== null && !['active', 'parked'].includes(record.phase)) return false;
    let ownership;
    try { ownership = owners.observeOwnership({ owner, session: rawSession, processDeps: owners.processDeps }); } catch { return false; }
    const stopped = (o) => ['absent', 'gone', 'reused'].includes(o?.state);
    if (ownership?.state !== 'parked' || ownership.processesStopped !== true || !stopped(ownership.tilt) || !stopped(ownership.forward)) return false;
    // The never-selected optional role has no record; any optional Pod still disqualifies. A selected role must be the exact known UID at zero.
    if ((observation?.pods ?? []).length !== 0) return false;
    if (typeof record?.deploymentUid === 'string' && (deployment === null || deployment?.metadata?.uid !== record.deploymentUid || deployment.spec?.replicas !== 0)) return false;
    for (const port of [owner.ports?.game, owner.ports?.tilt]) {
      if (!Number.isInteger(port)) return false;
      try { if ((await owners.probePort('127.0.0.1', port)) !== false) return false; } catch { return false; }
    }
    return true;
  };
  const observeBody = async ({ budgetMs } = {}) => {
    const journaled = hydrate(); // persistent identity authority before any live evidence or serving observation
    const owner = readOwner();
    const record = readRecord();
    const ns = await kubeJson(['get', 'namespace', namespace, '-o', 'json'], budgetMs);
    const temporal = await temporalIdentity();
    const observation = owners.collectObservation({ namespace, run: (argv) => runSync('kubectl', argv) });
    const sessionRoot = owners.sessionRoot(registryRoot);
    // The raw session read keeps missing distinct from unreadable/corrupt (the shared read throws on the latter).
    let rawSession = null;
    let sessionKnown = false;
    try { rawSession = owners.readSession(sessionRoot, instance) ?? null; sessionKnown = true; } catch { sessionKnown = false; }
    let session = null;
    let sessionMatchesRecord = false;
    try { session = owners.assertSession(rawSession, { slotId: instance, agentWorker: record }) ?? null; sessionMatchesRecord = true; } catch { session = null; }
    let manifest = null;
    try { manifest = record ? owners.loadManifest({ sessionRoot, slotId: instance, record }) : null; } catch { manifest = null; }
    // Fresh identity proof only at this boundary and only for an active record; a parked stage needs none.
    let imageProof = null;
    if (record?.phase === 'active' && record.binding) { try { imageProof = owners.verifyImage(record.binding); } catch { imageProof = null; } }
    const verdict = owners.classify({
      record, observation, namespace, session, manifest, imageProof,
      resolveImageIds: (image) => owners.resolveImageIds(image, (cmd, argv) => runSync(cmd, argv)),
    });
    const deployment = observation?.deployment ?? null;
    const container = containerOf(deployment?.spec?.template?.spec);
    const allowedEnv = new Set(Object.values(app.env));
    const envNames = (container?.env ?? []).map((e) => e.name);
    const pods = [];
    const deadline = deadlineOf(budgetMs);
    const admitted = journaled.nodes ?? Object.keys(record?.binding?.nodes ?? {});
    for (const p of observation?.pods ?? []) {
      if (p.metadata?.deletionTimestamp) continue;
      const cs = namedStatus(p);
      const ready = (p.status?.conditions ?? []).some((c) => c.type === 'Ready' && c.status === 'True') && cs?.ready === true;
      const live = {
        uid: p.metadata?.uid, name: p.metadata?.name, node: p.spec?.nodeName ?? null,
        containerId: stripScheme(cs?.containerID) || null, restartCount: cs?.restartCount ?? null,
      };
      const row = { ...live, ready, owner: (verdict.podUids ?? []).includes(p.metadata?.uid) ? instance : 'unverified', generation: null };
      if (ready) {
        if (tupleOf({ ...live, generation: 'x' }) === null) throw refuse('pod-tuple-incomplete', 'A ready Pod lacks a complete identity.');
        if (!admitted.includes(live.node)) throw refuse('pod-node-not-admitted', 'A ready Pod runs on a node outside the admitted set.');
        // A frozen UID must be the same container, restart count and node; a new UID may not take a frozen Pod name.
        const frozen = journaled.tuples.get(live.uid) ?? fresh.get(live.uid) ?? null;
        for (const [other, t] of journaled.tuples) if (other !== live.uid && t.name === live.name) throw refuse('pod-name-reused', 'A new Pod UID uses the name of a journaled Pod.');
        if (frozen !== null && ['name', 'node', 'containerId', 'restartCount'].some((k) => frozen[k] !== live[k])) throw refuse('pod-identity-drift', 'A frozen Pod UID changed container, restart count or node.');
        if (!isInitialStage) servingWatcherRecords(live); // a serving incarnation needs its exact watch row and follower marker
        const generation = await generationOf({ ...live, admittedNodes: admitted }, deadline);
        row.generation = remember({ ...live, generation }, journaled).generation;
      }
      pods.push(row);
    }
    const { inventory: inv, legacySixZero } = await readInventory();
    const base = readBaseline() ?? inv;
    const diff = (a2, b2) => a2.filter((x) => !b2.includes(x)).length;
    const unchanged = (x, y) => diff(x, y) === 0 && diff(y, x) === 0;
    const binding = record?.binding ?? null;
    const imageRef = container?.image ?? binding?.ref ?? null;
    // Unknown is held: only a successful non-blocking acquire AND release proves the slot lock free.
    let lockHeld = true;
    try { const lock = owners.acquireLock({ registryRoot, slotId: instance, tryOnly: true }); lock.release(); lockHeld = false; } catch { lockHeld = true; }
    const uidRetained = record !== null && typeof record.deploymentUid === 'string' && deployment !== null && deployment.metadata?.uid === record.deploymentUid;
    const processesStopped = await ownedProcessesStopped({
      owner, rawSession, sessionKnown, sessionMatchesRecord, record, deployment, observation, legacySixZero,
    });
    return {
      context: CONTEXT, namespace, namespaceUid: ns.metadata?.uid ?? null,
      // Strict WR-E1-05 observation of the actual registered Temporal namespace (identity, state and retention).
      temporal: { id: temporal.id, registered: temporal.registered, retentionSeconds: temporal.retentionSeconds },
      queue: envValue(container, app.env.queue),
      image: {
        ref: imageRef, fingerprint: /agent-([0-9a-f]{64})$/.exec(String(imageRef ?? ''))?.[1] ?? null, loaderDigest: binding?.digest ?? null,
        imageId: imageProof?.digest ?? null, nodes: imageProof?.nodes ?? null,
        kindTargetEqual: verdict.state === 'ready' && binding !== null && imageProof !== null && imageProof.digest === binding.digest &&
          Object.values(imageProof.nodes ?? {}).length > 0 && Object.values(imageProof.nodes).every((n) => n.targetDigest === imageProof.digest),
      },
      bundleSha256: envValue(container, app.env.bundleSha256),
      replicas: deployment?.spec?.replicas ?? 0, pods, verdict: { state: verdict.state, reasons: verdict.reasons },
      resources: {
        requestBytes: parseQuantity(container?.resources?.requests?.memory), limitBytes: parseQuantity(container?.resources?.limits?.memory),
      },
      // Legacy six workloads and three Services must equal the canonical role sets AND keep their baseline identities.
      legacy: {
        six: sameSet(bare(inv.six), WORKLOADS) && unchanged(base.six, inv.six),
        three: sameSet(bare(inv.services.filter((x) => SERVICES.includes(x.split('@')[0]))), SERVICES) && unchanged(base.services, inv.services),
      },
      extras: {
        secrets: diff(inv.secrets, base.secrets), services: diff(inv.services, base.services), ingress: diff(inv.ingresses, base.ingresses),
        providerEnv: envNames.some((n) => !allowedEnv.has(n)), appOtlp: envNames.some((n) => /^OTEL_/.test(n)),
      },
      inventory: inv,
      capacity: { twoReplicas: args.twoReplicasNotAdmitted === true ? 'not-admitted' : 'admitted' },
      optionalRecord: { uidRetained },
      // Park custody: the retained matching optional Deployment, the owner's parked verdict, no uncertain ownership.
      parked: { verdict: verdict.state, deploymentUidMatches: uidRetained, recordPhase: record?.phase ?? null },
      tenantsRetained: record === null ? ns.metadata?.uid !== undefined : ns.metadata?.uid === record.namespaceUid && temporal.id === record.temporalNamespaceId,
      custody: { pending: record !== null && !['active', 'parked'].includes(record.phase), lockHeld },
      owned: { processesStopped },
    };
  };

  /**
   * Every fresh-qualification boundary after `initial` needs a live exact running watcher before and after. Initial is
   * the only pre-watcher exemption. Missing (legacy), invalid, dead, reused or closed custody refuses.
   */
  const isInitialStage = args.stage === 'initial';
  const requireLiveWatcher = () => {
    if (isInitialStage) return;
    const c = custodyNow();
    if (c.legacy) throw refuse('watcher-missing', 'No watcher custody exists for this run.');
    if (c.state !== 'running') throw refuse('watcher-not-running', `Watcher custody is ${c.state}, not a running watcher.`);
  };
  const observe = async (o = {}) => {
    requireLiveWatcher();
    const fence = await observeBody(o);
    requireLiveWatcher();
    return fence;
  };

  // ---- normal client -------------------------------------------------------
  const client = {
    async run({ command, uuid, payload }) {
      if (!['submit', 'reconcile'].includes(command)) throw refuse('client-command-refused');
      const res = await owners.runAgentCommand(
        { command: `agent-${command}`, instance, agentArgs: { uuid, runUuid: null } },
        { registryRoot, payload, checkout: repoRoot },
      );
      if (res.result?.uncertain === true) return { classification: 'transport-uncertain', code: res.result.classification?.code ?? 'agent-exec-uncertain' };
      let parsed;
      try { parsed = JSON.parse(res.line); } catch { throw refuse('client-output-invalid'); }
      if (!isRec(parsed) || typeof parsed.classification !== 'string') throw refuse('client-output-invalid');
      return parsed;
    },
  };

  // ---- exact-run history ---------------------------------------------------
  const openStage = (records) => {
    const begins = records.filter((r) => r.type === 'stage-begin').length;
    const ends = records.filter((r) => r.type === 'stage-end').length;
    return begins === ends + 1;
  };
  const sessionDeps = { exec: { checkout: repoRoot } };
  const slot = { registryRoot, slotId: instance };
  const history = {
    async collect({ workflowId, runId, budgetMs }) {
      if (typeof workflowId !== 'string' || !workflowId.startsWith(WORKFLOW_ID_PREFIX) || !UUID.test(workflowId.slice(WORKFLOW_ID_PREFIX.length))) throw refuse('history-workflow-id-invalid');
      const missionId = workflowId.slice(WORKFLOW_ID_PREFIX.length);
      const res = await owners.runHistorySession({
        journal: { path: journalFile, fs: fsx }, runId: args.runId, missionId, temporalRunId: runId,
        // a distinct journal operation identity for every intentional read-only observation
        operationId: (deps.uuid ?? randomUUID)(), slot,
        deps: budgetMs === undefined ? sessionDeps : { exec: { ...sessionDeps.exec, timeouts: { proofMs: Math.max(1000, budgetMs) } } }, requirePrefix: openStage,
      });
      if (res?.ok !== true || !res.result?.historyJson) throw refuse(`history-session:${res?.reason ?? 'failed'}`);
      return { ...normalizeHistory(res.result.historyJson, { workflowId, runId }), raw: JSON.parse(res.result.historyJson) };
    },
  };

  // ---- logs ----------------------------------------------------------------
  const logs = {
    async collect({ podUids, budgetMs, retainedOnly = false }) {
      const deadline = deadlineOf(budgetMs);
      const events = [];
      const parts = [];
      const perUid = [];
      for (const uid of podUids) {
        const info = await podInfo(uid);
        let text;
        let custody = 'live';
        // Identity-bracketed complete live read. A mismatch, unknown observation or failed live read refuses; the
        // retained copy is considered only when the exact Pod is positively gone (or explicitly requested).
        if (retainedOnly !== true) requireLiveWatcher();
        const res = retainedOnly === true ? { gone: true } : await checkedLog(info, deadline);
        if (!res.gone) {
          requireLiveWatcher();
          text = res.text;
          if (generationFromText(text) !== info.generation) throw refuse('generation-mismatch', 'Live log generation differs from the frozen tuple.');
        } else {
          const kept = readRetained(info);
          if (kept.legacy) throw refuse('retained-unmarked', 'A legacy unmarked retained log is never a fresh complete candidate.');
          text = kept.text;
          custody = kept.watcherState;
        }
        parts.push(text);
        perUid.push({ uid, text, custody });
        events.push(...parseLogEvents(text, uid));
      }
      return { events, rawText: parts.join('\n'), perUid };
    },
  };

  // ---- cgroup resource measurement ----------------------------------------
  const CG = '/sys/fs/cgroup';
  const metrics = {
    async capture({ podUid, phase, durationMs, budgetMs }) {
      requireLiveWatcher();
      const deadline = deadlineOf(budgetMs);
      const info = await podInfo(podUid);
      // Exact frozen identity before and after every read; any change invalidates the whole capture (no retry).
      const before = await getPod(info.name, deadline);
      if (before === null) throw refuse('pod-identity-changed', 'The Pod is gone.');
      verifyPod(before, info);
      const limit = parseQuantity((before.spec?.containers ?? []).find((c) => c?.name === CONTAINER)?.resources?.limits?.memory);
      const exec = async (argv) => {
        const r = await execRead(info, argv, capMs(deadline, EXEC_TIMEOUT_MS));
        if (r.status !== 0 || r.timedOut === true || r.truncated === true) throw refuse('metrics-read-failed', 'A cgroup read failed, timed out or was truncated.');
        return r.stdout;
      };
      const samples = [];
      if (durationMs > 0) {
        const start = nowMs();
        for (;;) {
          const t = nowMs() - start;
          if (t >= durationMs) break;
          const s = parseSample(await exec(['cat', `${CG}/memory.current`, `${CG}/memory.stat`]));
          if (s === null) throw refuse('metrics-read-failed', 'A memory sample did not parse.');
          samples.push({ tMs: t, ...s });
          const wait = SAMPLE_INTERVAL_MS - ((nowMs() - start) - t);
          if (wait > 0) await sleep(wait);
        }
      }
      const [proc, max, peak, eventsText, cpuText] = await Promise.all([
        exec(['cat', '/proc/1/cgroup']), exec(['cat', `${CG}/memory.max`]), exec(['cat', `${CG}/memory.peak`]), exec(['cat', `${CG}/memory.events`]), exec(['cat', `${CG}/cpu.stat`]),
      ]);
      const after = await getPod(info.name, deadline);
      if (after === null) throw refuse('pod-identity-changed', 'The Pod vanished during the capture.');
      verifyPod(after, info);
      requireLiveWatcher();
      const ev = parseKeyValues(eventsText);
      const cpu = parseKeyValues(cpuText);
      const memoryMax = intOf(String(max ?? '').trim());
      return {
        podUid, phase, samples, peak: intOf(String(peak ?? '').trim()), memoryMax,
        events: { oom: ev.oom, oom_kill: ev.oom_kill },
        restartCount: namedStatus(after)?.restartCount,
        cpu: { nr_throttled: cpu.nr_throttled, throttled_usec: cpu.throttled_usec },
        // Verified only when the container's cgroup namespace root is the file tree read AND the
        // configured container limit equals memory.max (evaluateMemory compares against the expectation).
        cgroup: { verified: String(proc ?? '').trim() === '0::/' && memoryMax !== null && memoryMax === limit, path: String(proc ?? '').trim() || null },
      };
    },
  };

  // ---- shutdown evidence (retained watcher records, then the exact CRI container) ----
  /** Strict parse of the complete private JSONL: a malformed, truncated or non-record row refuses (never skipped). */
  const readWatch = (uid) => {
    const file = join(runDir, 'watch.jsonl');
    if (!fsx.existsSync(file)) return [];
    const data = Buffer.from(fsx.readFileSync(file));
    if (data.length === 0) return [];
    if (data[data.length - 1] !== 0x0a) throw refuse('watch-malformed', 'The watch file ends with a partial row.');
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data); } catch { throw refuse('watch-malformed', 'The watch file is not valid UTF-8.'); }
    const lines = text.split('\n');
    lines.pop();
    const rows = [];
    for (const l of lines) {
      let r;
      try { r = JSON.parse(l); } catch { throw refuse('watch-malformed', 'A watch row is not JSON.'); }
      if (!isRec(r) || typeof r.uid !== 'string') throw refuse('watch-malformed', 'A watch row is not a pod record.');
      if (r.uid === uid) rows.push(r);
    }
    return rows;
  };
  /** Live watcher custody: valid claim + state; running requires the exact claimant incarnation to be live. */
  const custodyNow = () => {
    const c = readWatcherCustody(fsx, runDir, { runId: args.runId, instance });
    if (c.legacy) return { legacy: true, state: null };
    if (c.problem) throw refuse(c.problem, 'Watcher custody is not valid.');
    if (c.state === 'invalid') throw refuse('watcher-invalid', 'The watcher recorded a terminal continuity failure.');
    if (c.state === 'running' && observeProcessIncarnation(c.claim, deps.watcherProcessDeps ?? {}).state !== 'owned') throw refuse('watcher-not-live', 'The watcher claimant is not a live exact process.');
    return { legacy: false, state: c.state };
  };
  /**
   * Exact recorded container on the verified admitted dev node: Kind cluster label, status.id equal to the recorded
   * ID and the three CRI labels equal to the journaled identity. Anything unavailable or different refuses.
   */
  const criTerminated = async (info, deadline) => {
    if (!info.admittedNodes.includes(info.node)) throw refuse('cri-node-not-admitted', 'The recorded node is not an admitted dev node.');
    const label = await run('docker', ['inspect', '--format', '{{ index .Config.Labels "io.x-k8s.kind.cluster" }}', info.node], { timeoutMs: capMs(deadline) });
    if (label.status !== 0 || label.timedOut === true || label.truncated === true || label.stdout.trim() !== CONTEXT.replace(/^kind-/, '')) throw refuse('cri-node-unverified', 'The node is not the verified Kind cluster node.');
    const r = await run('docker', ['exec', info.node, 'crictl', 'inspect', '--output', 'json', info.containerId], { timeoutMs: capMs(deadline) });
    if (r.status !== 0 || r.timedOut === true || r.truncated === true) throw refuse('cri-unavailable', 'CRI inspection failed.');
    let st;
    try { st = JSON.parse(r.stdout)?.status; } catch { throw refuse('cri-malformed', 'CRI output is not JSON.'); }
    const labels = st?.labels;
    if (!isRec(st) || st.id !== info.containerId || !isRec(labels) || labels['io.kubernetes.pod.uid'] !== info.uid ||
      labels['io.kubernetes.pod.namespace'] !== namespace || labels['io.kubernetes.container.name'] !== CONTAINER) throw refuse('cri-identity-mismatch', 'CRI container is not the recorded container.');
    if (!Number.isInteger(st.exitCode) || typeof st.finishedAt !== 'string' || !Number.isFinite(Date.parse(st.finishedAt))) throw refuse('cri-not-terminated', 'CRI status has no actual termination record.');
    return { exitCode: st.exitCode, reason: st.reason, finishedAt: st.finishedAt };
  };
  const nsOf = (e) => (typeof e?.ts === 'string' ? e.ts : null);
  /** Rows of one UID that match the journaled name/node/container/restart; a conflicting or malformed row refuses. */
  const watchRowsFor = (info) => {
    const rows = readWatch(info.uid);
    for (const r of rows) {
      const bad = r.name !== info.name || (r.node !== null && r.node !== undefined && r.node !== info.node) ||
        (r.containerId !== null && r.containerId !== undefined && r.containerId !== info.containerId) ||
        (r.restartCount !== null && r.restartCount !== undefined && r.restartCount !== info.restartCount);
      if (bad) throw refuse('watch-identity-conflict', 'A watcher row conflicts with the journaled Pod identity.');
    }
    return rows;
  };
  const sameContainer = (r, info) => r.containerId === info.containerId && r.restartCount === info.restartCount && r.node === info.node;
  /** Strict parse of one follower marker; `uid` names the file. Refuses a missing or malformed marker. */
  const parseMeta = (uid) => {
    const metaPath = join(runDir, metaFile(uid));
    if (!fsx.existsSync(metaPath)) throw refuse('retained-meta-absent', 'No retained log marker for the Pod.');
    let meta;
    try { meta = JSON.parse(fsx.readFileSync(metaPath, 'utf8')); } catch { throw refuse('retained-meta-invalid', 'The retained log marker is malformed.'); }
    if (!isRec(meta) || Object.keys(meta).length !== 9 || meta.format !== 1 || !META_STATES.includes(meta.state)) throw refuse('retained-meta-invalid', 'The retained log marker is malformed.');
    return meta;
  };
  /**
   * Serving admission: the watcher recorded this exact incarnation (name, node, container, restart count) and its
   * follower marker matches and is pending or complete. An invalid marker or conflicting row refuses.
   */
  const servingWatcherRecords = (live) => {
    const rows = watchRowsFor(live);
    if (!rows.some((r) => sameContainer(r, live) && r.name === live.name)) throw refuse('watcher-row-missing', 'The watcher has no row for the serving incarnation.');
    const meta = parseMeta(live.uid);
    if (meta.uid !== live.uid || meta.name !== live.name || meta.node !== live.node || meta.containerId !== live.containerId || meta.restartCount !== live.restartCount) throw refuse('retained-meta-mismatch', 'The follower marker is for another identity.');
    if (meta.state !== 'pending' && meta.state !== 'complete') throw refuse('watcher-follower-invalid', `The follower marker is ${meta.state}.`);
  };
  /**
   * Retained stream for one frozen Pod: valid watcher custody before and after, exact complete meta, byte length and
   * hash, strictly parsed matching terminal watch rows and the unique original generation. Legacy unmarked runs are
   * returned only as `legacy` historical text and never as a fresh complete candidate.
   */
  const readRetained = (info) => {
    const before = custodyNow();
    const file = join(runDir, `logs-${info.uid}.log`);
    if (before.legacy) {
      if (fsx.existsSync(join(runDir, metaFile(info.uid)))) throw refuse('retained-meta-orphan', 'A meta marker exists without watcher custody.');
      return { legacy: true, text: fsx.existsSync(file) ? strictText({ stdoutBytes: Buffer.from(fsx.readFileSync(file)) }) : '', watcherState: null };
    }
    const meta = parseMeta(info.uid);
    if (meta.uid !== info.uid || meta.name !== info.name || meta.node !== info.node || meta.containerId !== info.containerId || meta.restartCount !== info.restartCount) throw refuse('retained-meta-mismatch', 'The retained log marker is for another identity.');
    if (meta.state !== 'complete') throw refuse('retained-incomplete', `The retained log is ${meta.state}.`);
    if (!fsx.existsSync(file)) throw refuse('retained-incomplete', 'The retained log file is missing.');
    const bytes = Buffer.from(fsx.readFileSync(file));
    if (!Number.isSafeInteger(meta.bytes) || bytes.length !== meta.bytes || meta.sha256 !== createHash('sha256').update(bytes).digest('hex')) throw refuse('retained-hash-mismatch', 'The retained log bytes differ from the marker.');
    const text = strictText({ stdoutBytes: bytes });
    const rows = watchRowsFor(info);
    if (!rows.some((r) => r.terminated && sameContainer(r, info))) throw refuse('retained-no-terminal', 'No terminal watch observation of the original container.');
    if (generationFromText(text) !== info.generation) throw refuse('generation-mismatch', 'The retained generation differs from the frozen tuple.');
    const after = custodyNow();
    if (after.legacy || after.state !== before.state) throw refuse('watcher-custody-changed', 'Watcher custody changed during the retained read.');
    return { legacy: false, text, rows, watcherState: after.state };
  };
  const shutdown = {
    async collect({ podUid, generation, budgetMs }) {
      const deadline = deadlineOf(budgetMs);
      const info = await podInfo(podUid);
      if (generation !== info.generation) throw refuse('generation-mismatch', 'The requested generation differs from the journaled tuple.');
      const rows = watchRowsFor(info);
      if (rows.length === 0) return null; // no read-only watcher record: missing evidence, never success
      const kept = readRetained(info);
      const text = kept.text;
      const events = parseLogEvents(text, podUid).filter((e) => e.generation === generation);
      const draining = events.find((e) => e.event === 'draining');
      const stopped = events.find((e) => e.event === 'stopped');
      const deleting = rows.find((r) => r.deletionTimestamp);
      // Only a state.terminated record of this very container counts; lastState of an earlier container is never mixed in.
      const terminated = [...rows].reverse().find((r) => r.terminated && sameContainer(r, info))?.terminated ?? (kept.legacy ? await criTerminated(info, deadline) : null);
      const dropped = rows.some((r) => r.deletionTimestamp && r.ready === false && r.running === true);
      const t0 = draining ? BigInt(nsOf(draining) ?? '0') : null;
      const t1 = stopped ? BigInt(nsOf(stopped) ?? '0') : null;
      // Kubernetes deletionTimestamp is the graceful deletion deadline.
      const grace = deleting?.deletionGracePeriodSeconds;
      const deleteDeadline = deleting ? Date.parse(deleting.deletionTimestamp) : NaN;
      const del = Number.isFinite(deleteDeadline) &&
        Number.isSafeInteger(grace) && grace > 0 && grace <= 45
        ? deleteDeadline - grace * 1000 : null;
      const fin = terminated?.finishedAt ? Date.parse(terminated.finishedAt) : null;
      return {
        // The first `draining` event is an application-observed signal-handling boundary, NOT an independently
        // measured SIGTERM arrival time; independent readiness comes from the Kubernetes watcher records.
        custody: kept.legacy ? 'legacy' : kept.watcherState,
        sigtermBasis: 'application-draining-event', sigtermTs: nsOf(draining), readyDropTs: nsOf(draining), statusReadinessDropped: dropped,
        drainingObserved: draining !== undefined, stoppedObserved: stopped !== undefined,
        appDurationMs: t0 !== null && t1 !== null && t1 >= t0 ? Number((t1 - t0) / 1_000_000n) : null,
        terminationMs: del !== null && fin !== null && fin >= del ? fin - del : null,
        exitCode: Number.isInteger(terminated?.exitCode) ? terminated.exitCode : null,
        forcedKill: terminated ? terminated.exitCode === 137 || terminated.signal === 9 : null,
        oomKilled: terminated ? terminated.reason === 'OOMKilled' : null,
      };
    },
  };

  // ---- frozen image identity and bounded isolated replay -------------------
  const replay = {
    async imageId(ref) {
      const r = await run('docker', ['image', 'inspect', '--format', '{{.Id}}', ref]);
      if (r.status !== 0) throw refuse('image-inspect-failed');
      return r.stdout.trim();
    },
    async run({ command, stdin }) {
      const meminfo = (deps.readMeminfo ?? (() => fsx.readFileSync('/proc/meminfo', 'utf8')))();
      const avail = /MemAvailable:\s+([0-9]+) kB/.exec(meminfo);
      if (!avail || Number(avail[1]) * 1024 < MIN_REPLAY_HEADROOM_BYTES) throw refuse('replay-host-headroom', 'Host memory headroom is below the replay floor.');
      const [bin, ...rest] = command.argv;
      if (bin !== 'docker' || rest[0] !== 'run' || !rest.includes('--rm') || !rest.includes('-i') || rest[rest.indexOf('--network') + 1] !== 'none' || !/^sha256:[0-9a-f]{64}$/.test(rest[rest.indexOf('--entrypoint') + 2] ?? '')) throw refuse('replay-command-refused');
      const r = await run(bin, rest, { input: stdin, timeoutMs: command.timeoutMs, maxBytes: REPLAY_STDOUT_BYTES });
      return { exitCode: r.status, timedOut: r.timedOut || r.truncated, durationMs: r.durationMs, stdout: r.stdout };
    },
  };

  // ---- private evidence ----------------------------------------------------
  const evidence = {
    async write(receipt) {
      const file = join(runDir, 'receipt.json');
      const tmp = `${file}.${process.pid}.tmp`;
      if (fsx.existsSync(file)) throw refuse('receipt-exists', 'A receipt already exists for this run.');
      const fd = fsx.openSync(tmp, 'wx', 0o600);
      try { fsx.writeSync(fd, `${JSON.stringify(receipt, null, 2)}\n`); fsx.fsyncSync(fd); } finally { fsx.closeSync(fd); }
      fsx.renameSync(tmp, file);
      return file;
    },
  };

  return {
    repoRoot, fs: fsx, slot, sessionDeps, expectations, initialIdentity, admittedArtifact, observe, client, history, logs, metrics, shutdown, replay, evidence,
    isGitIgnored: (dir) => spawnIgnored(deps, repoRoot, join(dir, 'journal.jsonl')),
    clock: { nowIso: () => new Date(nowMs()).toISOString(), nowMs, sleep },
    ids: { uuid: () => (deps.uuid ?? randomUUID)() },
  };
}

function spawnIgnored(deps, repoRoot, file) {
  const r = (deps.runSync ?? defaultRunSync())('git', ['-C', repoRoot, 'check-ignore', '-q', '--', file]);
  if (r.status === 0) return true;
  if (r.status === 1) return false;
  throw refuse('git-check-ignore-failed');
}
