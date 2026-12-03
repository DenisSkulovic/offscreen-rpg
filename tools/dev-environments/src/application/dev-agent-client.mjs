/**
 * Operator exec route for the optional agent-worker (WR-E1-05 T06).
 *
 * `withOwnedAgentExec` is the one asynchronous custody helper. It acquires an
 * explicit slot-operation lock HANDLE (never the synchronous wrappers, which
 * release on callback return) and releases it exactly once in `finally`,
 * only after beforeSpawn, the bounded child close (stdio settled), the final
 * identity observation and the finalize callback have all settled.
 * Cooperative slot custody, not a remote atomic Pod-UID fence.
 * Contract: EXECUTION sections 5 and 7. This module has no proof command or
 * framing; the proof mode is an internal invocation seam only.
 */

import { createHash } from 'node:crypto';
import { spawn as nodeSpawn, spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  isCanonicalUuid,
  validateAgentWorkerRecord,
} from '../domain/dev-agent-worker.mjs';
import {
  assertSessionAgentWorkerMatchesRecord,
  environmentSessionRoot,
  observeV2SessionOwnership,
  readEnvironmentSession,
} from '../domain/dev-environment-session.mjs';
import { validateD08SessionFixture } from '../domain/d08-fixture.mjs';
import { inspectD08Layout, readD08Inventory } from './d08-zero-barrier.mjs';
import { readProcessStartTicks } from '../domain/dev-process-identity.mjs';
import { validateApiFoundationRecord } from '../domain/dev-api-foundation.mjs';
import {
  acquireSlotOperationLock,
  readApiFoundationRecord,
  readExistingRegistryV2,
  refusal,
} from '../domain/dev-worktree-registry.mjs';
import {
  classifyAgentWorker,
  loadFrozenAgentManifest,
  collectAgentWorkerObservation,
  obtainAgentImageProof,
} from './dev-agent-observation.mjs';

export const AGENT_EXEC_CONTEXT = 'kind-offscreen-dev';
export const AGENT_EXEC_CONTAINER = 'agent-worker';
/** Retired with the synthetic agent-worker experiment (HOR-WORKER-01). */
export const NORMAL_CLIENT_PATH = null;
export const PROOF_CLIENT_PATH = null;
export const NORMAL_TIMEOUT_MS = 50_000;
export const PROOF_TIMEOUT_MS = 90_000;
export const SETTLE_MS = 10_000;
export const KILL_GRACE_MS = 2_000;
export const MAX_STDIN_BYTES = 16 * 1024;
export const MAX_STDIN_CODE_UNITS = 4096;
export const MAX_OUTPUT_BYTES = 64 * 1024;
export const MAX_RECEIPTS = 1000;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const POD_NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;
const CLASSIFICATIONS = new Set([
  'completed', 'denied', 'workflow-failed', 'cancelled', 'terminated', 'timed-out',
  'duplicate', 'ambiguous-start', 'unknown', 'mismatch', 'refused',
  'observation-timeout', 'transport-uncertain', 'usage',
]);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/** Validate the 03 client argv. Only submit|reconcile UUID or get UUID RUN. */
export function validateClientArgs(args) {
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) {
    throw refusal('agent-exec-args', 'Client arguments are invalid.');
  }
  const [command, uuid, run, ...rest] = args;
  const ok =
    typeof uuid === 'string' &&
    UUID_V4.test(uuid) &&
    rest.length === 0 &&
    (((command === 'submit' || command === 'reconcile') && run === undefined) ||
      (command === 'get' && typeof run === 'string' && isCanonicalUuid(run)));
  if (!ok) throw refusal('agent-exec-args', 'Client arguments are invalid.');
  return Object.freeze([...args]);
}

/** Read stdin bounded (16 KiB, 4096 code units, strict UTF-8, never trimmed). */
export async function readBoundedStdin(source) {
  const chunks = [];
  let size = 0;
  for await (const chunk of source) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_STDIN_BYTES) throw refusal('agent-stdin-too-large', 'stdin exceeds 16 KiB.');
    chunks.push(buffer);
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
  } catch {
    throw refusal('agent-stdin-invalid', 'stdin is not valid UTF-8.');
  }
  if (text.length > MAX_STDIN_CODE_UNITS) throw refusal('agent-stdin-too-large', 'stdin exceeds 4096 code units.');
  return text;
}

function defaultProcessDeps() {
  return {
    pidAlive: (pid) => {
      if (!Number.isInteger(pid) || pid <= 0) return false;
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    },
    readStartTicks: (pid) => readProcessStartTicks(pid),
  };
}

/**
 * Exclusive-lane gate (API-E1-12). Caller holds the slot lock. Reads the retained
 * apiFoundation field directly (never through an injected hook). Absent field:
 * ordinary Worker slot, old behavior. Any present record, in every phase, refuses
 * normal submit and unrestricted proof; an invalid record refuses. Only normal
 * get/reconcile and the fixed history-only proof invocation are permitted.
 * Returns whether the slot is an API-foundation lane.
 */
function assertApiLane(input) {
  let record;
  try {
    record = readApiFoundationRecord(input.registryRoot, input.slotId);
  } catch {
    throw refusal('agent-exec-api-record', 'apiFoundation record is unreadable.');
  }
  if (record === null || record === undefined) return false;
  try {
    validateApiFoundationRecord(record);
  } catch {
    throw refusal('agent-exec-api-record', 'apiFoundation record is invalid.');
  }
  if (input.mode === 'normal') {
    const verb = input.clientArgs?.[0];
    if (verb !== 'get' && verb !== 'reconcile') {
      throw refusal('agent-exec-api-lane', 'API-foundation lane refuses normal submit.');
    }
  } else if (!input.historyOnly) {
    throw refusal('agent-exec-api-lane', 'API-foundation lane refuses unrestricted proof mode.');
  } else if (!UUID_V4.test(input.historyOnly.missionId)) {
    // Enforced here, before beforeSpawn and any intent, so a non-v4 mission never journals.
    throw refusal('agent-exec-api-lane', 'API-foundation history requires a UUIDv4 mission.');
  }
  return true;
}


/**
 * D08 optional-role fence (read-only). The optional operator exec is allowed only
 * on an ordinary disabled layout with absent or verified-disabled D08 metadata.
 * Fresh raw inventory is injected via `deps.readD08Inventory`; the default is the
 * bounded read-only kubectl observation.
 */
function assertD08OrdinaryDisabled(owner, session, priorUid, deps, code) {
  let fixture = null;
  try {
    fixture = validateD08SessionFixture(session, owner);
  } catch {
    throw refusal(code, 'D08 fixture metadata is invalid.');
  }
  if (fixture && fixture.phase !== 'disabled') {
    throw refusal(code, `D08 fixture is ${fixture.phase}; optional role refused.`);
  }
  const run = deps.d08Run ?? ((args, opts) => spawnSync('kubectl', args, { encoding: 'utf8', ...(opts ?? {}) }));
  let inventory;
  try {
    inventory = (deps.readD08Inventory ?? readD08Inventory)(owner, { run });
  } catch {
    throw refusal(code, 'D08 inventory is unobservable.');
  }
  const lay = inspectD08Layout(owner, inventory, fixture?.namespaceUid ?? priorUid ?? null);
  if (!lay.ok || (lay.state !== 'disabled' && lay.state !== 'absent')) {
    throw refusal(code, `D08 layout is ${lay.ok ? lay.state : lay.reason}; optional role refused.`);
  }
}

/**
 * Verify the exact current owned identity. Pure reads; caller holds the lock.
 * Returns the identity or throws a refusal naming the first failed gate.
 */
function verifyIdentity(input, deps) {
  const { registryRoot, slotId } = input;
  const apiLane = assertApiLane(input);
  let owner;
  try {
    owner = readExistingRegistryV2(registryRoot).environmentsById?.[slotId];
  } catch {
    throw refusal('agent-exec-registry', 'Registry is unreadable.');
  }
  if (!owner || owner.worktreePath === null) throw refusal('agent-exec-slot', `${slotId} is not an attached owned slot.`);
  if (deps.checkout && resolve(String(owner.worktreePath)) !== resolve(deps.checkout)) {
    throw refusal('foreign-checkout', `${slotId} belongs to another checkout.`);
  }
  let record;
  try {
    record = validateAgentWorkerRecord(owner.agentWorker ?? null);
  } catch {
    throw refusal('agent-exec-record', 'Durable agent-worker record is absent or invalid.');
  }
  if (!record || record.phase !== 'active') throw refusal('agent-exec-record', 'Agent-worker is not active.');
  const sessionRoot = environmentSessionRoot(registryRoot);
  let session;
  try {
    session = deps.readSession ? deps.readSession(sessionRoot, slotId) : readEnvironmentSession(sessionRoot, slotId);
    if (!session || assertSessionAgentWorkerMatchesRecord(session, owner) === null) {
      throw refusal('agent-exec-session', 'No matching active session.');
    }
  } catch {
    throw refusal('agent-exec-session', 'Active session is missing or does not match the durable record.');
  }
  const procs = deps.processDeps ?? defaultProcessDeps();
  const lease = owner.lease;
  const ticksText = (v) => (v === null || v === undefined ? null : String(v));
  const contradictory =
    (lease && (lease.pid !== Number(session.pid) || ticksText(lease.startTimeJiffies) !== ticksText(session.processStartTicks))) ||
    (owner.processIdentity && (owner.processIdentity.pid !== Number(session.pid) || ticksText(owner.processIdentity.startTimeJiffies) !== ticksText(session.processStartTicks)));
  if (contradictory) {
    throw refusal('agent-exec-lease', 'Slot lease or process identity does not match the active session.');
  }
  const authority = observeV2SessionOwnership({ owner, session, processDeps: procs, checkout: deps.checkout });
  if (authority.state !== 'active' || !authority.incarnation) {
    throw refusal('agent-exec-session', `Session ownership is ${authority.state}: ${authority.reason}.`);
  }
  assertD08OrdinaryDisabled(owner, session, record.namespaceUid, deps, 'agent-exec-d08');
  const observation = deps.observe({ namespace: owner.namespace });
  const manifest = (deps.loadManifest ?? loadFrozenAgentManifest)({ sessionRoot, slotId, record });
  // Fresh read-only proof on every verification (before hook, before spawn, after close).
  const imageProof = obtainAgentImageProof(deps.verifyImage, record.binding);
  const verdict = classifyAgentWorker({
    record, observation, namespace: owner.namespace, session: session.agentWorker, imageProof, manifest,
  });
  if (verdict.state !== 'ready' || verdict.ok !== true) {
    throw refusal('agent-exec-not-ready', `agent-worker is ${verdict.state}: ${verdict.reasons.join(',')}`);
  }
  const live = (observation.pods ?? []).filter(
    (p) => !p.metadata?.deletionTimestamp && POD_NAME.test(String(p.metadata?.name ?? '')) && verdict.podUids.includes(p.metadata?.uid),
  );
  if (live.length !== verdict.podUids.length || live.length < 1) throw refusal('agent-exec-pod', 'Verified pod set is incomplete.');
  const pod = [...live].sort((a, b) => (a.metadata.name < b.metadata.name ? -1 : a.metadata.name > b.metadata.name ? 1 : 0))[0];
  const container = (verdict.podIdentities ?? []).find((c) => c.uid === pod.metadata.uid);
  if (!container || container.node !== (pod.spec?.nodeName ?? null)) {
    throw refusal('agent-exec-pod', 'Selected pod has no verified container identity.');
  }
  return Object.freeze({
    slotId,
    apiLane,
    namespace: owner.namespace,
    podName: pod.metadata.name,
    podUid: pod.metadata.uid,
    deploymentUid: record.deploymentUid,
    desiredReplicas: record.desiredReplicas,
    sessionGeneration: session.agentWorker.generation,
    deploymentGeneration: verdict.generation,
    bindingDigest: record.binding.digest,
    bindingFingerprint: record.binding.fingerprint,
    bindingNodes: canonicalNodes(record.binding.nodes),
    namespaceUid: record.namespaceUid,
    selectedNode: container.node,
    containerId: container.containerId,
    restartCount: container.restartCount,
    incarnation: Object.freeze({ ...authority.incarnation }),
  });
}

const INCARNATION_KEYS = ['slotId', 'namespace', 'checkoutPath', 'gamePort', 'tiltPort', 'pid', 'processStartTicks', 'startedAt'];
const sameIncarnation = (a, b) =>
  Boolean(a && b) && INCARNATION_KEYS.every((k) => a[k] === b[k] && a[k] !== undefined && a[k] !== null);

const canonicalNodes = (nodes) =>
  JSON.stringify(
    Object.keys(nodes).sort().map((k) => [k, nodes[k].targetDigest, nodes[k].manifestDigest, nodes[k].configId]),
  );

/** Exact 01 tuple plus the 02 artifact/container tuple. */
export const sameIdentity = (a, b) =>
  a.bindingDigest === b.bindingDigest && a.bindingFingerprint === b.bindingFingerprint &&
  a.bindingNodes === b.bindingNodes && a.namespaceUid === b.namespaceUid && a.selectedNode === b.selectedNode &&
  a.containerId === b.containerId && a.restartCount === b.restartCount &&
  a.apiLane === b.apiLane && a.slotId === b.slotId && a.namespace === b.namespace && a.podName === b.podName && a.podUid === b.podUid &&
  a.deploymentUid === b.deploymentUid && a.sessionGeneration === b.sessionGeneration &&
  a.deploymentGeneration === b.deploymentGeneration && sameIncarnation(a.incarnation, b.incarnation);

/** Fixed argv for kubectl. No TTY, no shell. */
export function buildAgentExecArgs(identity, mode, clientArgs, historyOnly = null) {
  if (NORMAL_CLIENT_PATH === null || PROOF_CLIENT_PATH === null) {
    throw refusal(
      'agent-worker-retired',
      'the synthetic agent-worker client is retired; operator exec is unavailable',
    );
  }
  let command;
  if (mode === 'proof') {
    command = ['node', PROOF_CLIENT_PATH];
    if (identity.apiLane === true) {
      if (!historyOnly || !UUID_V4.test(historyOnly.missionId) || !isCanonicalUuid(historyOnly.temporalRunId)) {
        throw refusal('agent-exec-api-lane', 'API-foundation lane permits only fixed history-only proof.');
      }
      command.push('--history-only', historyOnly.missionId, historyOnly.temporalRunId);
    }
  } else {
    command = ['node', NORMAL_CLIENT_PATH, ...clientArgs];
  }
  return [
    '--context', AGENT_EXEC_CONTEXT, '-n', identity.namespace,
    'exec', '-i', identity.podName, '-c', AGENT_EXEC_CONTAINER, '--', ...command,
  ];
}

function parseClassification(stdout, exit) {
  const text = String(stdout ?? '').trim();
  if (text.length === 0 || text.includes('\n')) return { classification: 'unknown', code: 'agent-exec-unknown-output', line: null };
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { classification: 'unknown', code: 'agent-exec-unknown-output', line: null };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value) || !CLASSIFICATIONS.has(value.classification)) {
    return { classification: 'unknown', code: 'agent-exec-unknown-output', line: null };
  }
  const clean = value.classification === 'completed' || value.classification === 'denied';
  if ((exit === 0) !== clean) return { classification: 'unknown', code: 'agent-exec-exit-mismatch', line: null };
  return { classification: value.classification, code: value.code, line: text };
}

/**
 * @param {{ registryRoot: string, slotId: string, mode: 'normal' | 'proof', clientArgs?: readonly string[] }} input
 * @param {{
 *   beforeSpawn?: (identity: object) => unknown,
 *   exchange?: (child: object, identity: object, io: { stdoutText: () => string }) => unknown,
 *   finalize?: (info: { identity: object, classification: object, exit: object, finalIdentity: object | null }) => unknown,
 * }} hooks
 * @param {object} [deps] injection for offline tests only
 */
export async function withOwnedAgentExec(input, hooks = {}, deps = {}) {
  const { registryRoot, slotId, mode } = input;
  if (mode !== 'normal' && mode !== 'proof') throw refusal('agent-exec-mode', 'Unknown exec mode.');
  let historyOnly = null;
  if (input.historyOnly !== undefined && input.historyOnly !== null) {
    const h = input.historyOnly;
    if (mode !== 'proof' || typeof h !== 'object' || typeof h.missionId !== 'string' || typeof h.temporalRunId !== 'string' ||
      !isCanonicalUuid(h.missionId) || !isCanonicalUuid(h.temporalRunId)) {
      throw refusal('agent-exec-args', 'History-only identity is invalid.');
    }
    historyOnly = Object.freeze({ missionId: h.missionId, temporalRunId: h.temporalRunId });
  }
  input = { ...input, historyOnly };
  let clientArgs = [];
  if (mode === 'normal') clientArgs = validateClientArgs(input.clientArgs);
  else if (input.clientArgs !== undefined && input.clientArgs.length !== 0) {
    throw refusal('agent-exec-args', 'Proof mode accepts no arbitrary arguments.');
  }
  const timeouts = {
    normalMs: NORMAL_TIMEOUT_MS, proofMs: PROOF_TIMEOUT_MS, settleMs: SETTLE_MS, killGraceMs: KILL_GRACE_MS,
    ...(deps.timeouts ?? {}),
  };
  const attemptMs = mode === 'proof' ? timeouts.proofMs : timeouts.normalMs;
  const full = {
    ...deps,
    observe: deps.observe ?? (({ namespace }) =>
      collectAgentWorkerObservation({
        namespace,
        run: (args) => spawnSync('kubectl', args, { encoding: 'utf8', timeout: 20_000 }),
      })),
  };

  // Explicit async lock handle, acquired before any read.
  const handle = (deps.acquireLock ?? acquireSlotOperationLock)({ registryRoot, slotId, tryOnly: true });
  let releaseAllowed = true;
  try {
    const identity = verifyIdentity(input, full);
    if (hooks.beforeSpawn) await hooks.beforeSpawn(identity);
    const again = verifyIdentity(input, full);
    if (!sameIdentity(identity, again)) throw refusal('agent-exec-pod', 'Pod identity changed before exec; no exec performed.');

    // ---- one started attempt from here ----
    const args = buildAgentExecArgs(identity, mode, clientArgs, historyOnly);
    const reasons = [];
    let child;
    let spawnFailed = false;
    try {
      child = (deps.spawn ?? nodeSpawn)('kubectl', args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: false,
        env: { PATH: process.env.PATH, HOME: process.env.HOME, KUBECONFIG: process.env.KUBECONFIG },
      });
    } catch {
      spawnFailed = true;
      reasons.push('spawn-failed');
    }
    let exit = { code: null, signal: null };
    let io = { stdoutText: () => '' };
    let exchangeError = null;
    let timedOut = false;
    if (!spawnFailed) {
      let out = Buffer.alloc(0);
      let overflow = false;
      let closed = false;
      let closeResolve;
      const closedPromise = new Promise((r) => { closeResolve = r; });
      const settle = (code, signal) => {
        if (closed) return;
        closed = true;
        exit = { code, signal };
        closeResolve();
      };
      child.on?.('error', (e) => {
        reasons.push('child-error');
        void e;
        // An error event alone is not close; only a failed spawn (no pid) settles.
        if (child.pid === undefined) { spawnFailed = true; settle(null, null); }
      });
      child.on?.('close', (code, signal) => settle(code, signal));
      child.stdout?.on?.('data', (d) => {
        if (out.length + d.length > MAX_OUTPUT_BYTES) { overflow = true; return; }
        out = Buffer.concat([out, Buffer.from(d)]);
      });
      child.stderr?.on?.('data', () => {});
      child.stdin?.on?.('error', () => reasons.push('stdin-error'));
      io = { stdoutText: () => (overflow ? '' : out.toString('utf8')) };

      let terminating = null;
      const terminate = () => { terminating ??= terminateOnce(); return terminating; };
      const terminateOnce = async () => {
        try { child.stdin?.end?.(); } catch { /* closed */ }
        try { child.kill?.('SIGTERM'); } catch { /* gone */ }
        const grace = await boundedWait(closedPromise, timeouts.killGraceMs);
        if (!grace) {
          try { child.kill?.('SIGKILL'); } catch { /* gone */ }
          await boundedWait(closedPromise, timeouts.settleMs);
        }
      };

      let exchangeDone;
      const exchangePromise = (async () => {
        try {
          if (hooks.exchange) await hooks.exchange(child, identity, io);
        } catch {
          exchangeError = true;
          reasons.push('exchange-failed');
        }
      })();
      exchangeDone = exchangePromise.then(async () => { if (exchangeError) await terminate(); });
      const timer = deps.setTimer ?? setTimeout;
      const clear = deps.clearTimer ?? clearTimeout;
      let handleT;
      const timeoutPromise = new Promise((r) => { handleT = timer(() => r('timeout'), attemptMs); });
      const first = await Promise.race([closedPromise.then(() => 'closed'), timeoutPromise]);
      clear(handleT);
      if (first === 'timeout') {
        timedOut = true;
        reasons.push('timeout');
        await terminate();
      }
      await exchangeDone;
      if (!closed) await terminate();
      if (!closed) {
        // Local child cannot settle: do not release, do not claim clean return.
        releaseAllowed = false;
        throw refusal('agent-exec-unsettled', 'The local exec child did not settle; slot lock retained until process exit.');
      }
    }

    // ---- final identity observation, then classification, then finalize ----
    let finalIdentity = null;
    try {
      finalIdentity = verifyIdentity(input, full);
    } catch {
      reasons.push('final-identity-unverified');
    }
    if (finalIdentity && !sameIdentity(identity, finalIdentity)) {
      reasons.push('final-identity-changed');
      finalIdentity = null;
    }
    let classification = parseClassification(io.stdoutText(), exit.code);
    if (spawnFailed || timedOut || exchangeError || reasons.includes('child-error')) {
      classification = { classification: 'transport-uncertain', code: spawnFailed ? 'agent-exec-spawn-failed' : 'agent-exec-transport', line: null };
    } else if (!finalIdentity) {
      classification = { classification: 'transport-uncertain', code: 'agent-exec-identity-lost', line: null };
    }
    let finalizeFailed = false;
    try {
      if (hooks.finalize) await hooks.finalize({ identity, classification, exit, finalIdentity });
    } catch {
      finalizeFailed = true;
      reasons.push('finalize-failed');
      classification = { classification: 'transport-uncertain', code: 'agent-exec-finalize-failed', line: null };
    }
    const uncertain = finalizeFailed || !finalIdentity || reasons.length > 0 || classification.line === null;
    return { started: true, identity, finalIdentity, exit, classification, reasons, uncertain };
  } finally {
    if (releaseAllowed) handle.release();
  }
}

async function boundedWait(promise, ms) {
  let t;
  const timeout = new Promise((r) => { t = setTimeout(() => r(false), ms); });
  const result = await Promise.race([promise.then(() => true), timeout]);
  clearTimeout(t);
  return result;
}

// ---- operator command ------------------------------------------------------

const COMMAND_OF = Object.freeze({ 'agent-submit': 'submit', 'agent-reconcile': 'reconcile', 'agent-get': 'get' });

function receiptPath(registryRoot, slotId) {
  return join(environmentSessionRoot(registryRoot), 'agent-worker-receipts', `${slotId}.jsonl`);
}

function appendReceipt(registryRoot, slotId, entry) {
  const dir = join(environmentSessionRoot(registryRoot), 'agent-worker-receipts');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = receiptPath(registryRoot, slotId);
  const count = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).length : 0;
  if (count >= MAX_RECEIPTS) throw refusal('agent-receipts-full', 'Private receipt file is full; archive it before further exec.');
  appendFileSync(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
}

/**
 * Execute one operator command through the owned exec route. Returns
 * `{ exitCode, line }`; `line` is the one JSON classification (no payload).
 *
 * @param {{ command: string, instance: string, agentArgs: { uuid: string, runUuid: string | null } }} parsed
 * @param {{ registryRoot: string, payload?: string, checkout?: string, now?: () => string } & Record<string, unknown>} options
 */
export async function runAgentCommand(parsed, options) {
  const verb = COMMAND_OF[parsed.command];
  if (!verb) throw refusal('invalid-arguments', `Unknown agent command: ${parsed.command}`);
  const clientArgs = [verb, parsed.agentArgs.uuid, ...(parsed.agentArgs.runUuid ? [parsed.agentArgs.runUuid] : [])];
  const needsPayload = verb !== 'get';
  const payload = options.payload ?? '';
  if (needsPayload && payload.length === 0) throw refusal('agent-stdin-invalid', `${verb} requires stdin text.`);
  if (!needsPayload && payload.length !== 0) throw refusal('agent-stdin-invalid', 'get takes no stdin.');
  const { registryRoot } = options;
  const slotId = parsed.instance;
  const now = options.now ?? (() => new Date().toISOString());
  const base = {
    command: verb, uuid: parsed.agentArgs.uuid, runUuid: parsed.agentArgs.runUuid,
    payloadSha256: needsPayload ? sha256(payload) : null, payloadBytes: Buffer.byteLength(payload, 'utf8'),
  };
  const result = await withOwnedAgentExec(
    { registryRoot, slotId, mode: 'normal', clientArgs },
    {
      beforeSpawn: (identity) => appendReceipt(registryRoot, slotId, {
        at: now(), phase: 'intent', ...base, podName: identity.podName, podUid: identity.podUid, deploymentUid: identity.deploymentUid,
      }),
      exchange: (child) => new Promise((resolveIo, rejectIo) => {
        if (!needsPayload) { child.stdin?.end?.(); resolveIo(); return; }
        child.stdin.end(payload, (error) => (error ? rejectIo(error) : resolveIo()));
      }),
      finalize: ({ classification, exit, finalIdentity }) => appendReceipt(registryRoot, slotId, {
        at: now(), phase: 'result', ...base, classification: classification.classification, code: classification.code ?? null,
        exit: exit.code, finalIdentityVerified: Boolean(finalIdentity),
      }),
    },
    { checkout: options.checkout, ...(options.deps ?? {}) },
  );
  const line = result.classification.line ?? JSON.stringify({
    classification: result.classification.classification, code: result.classification.code,
  });
  const clean = result.classification.line !== null && !result.uncertain;
  return { exitCode: clean && (result.classification.classification === 'completed' || result.classification.classification === 'denied') ? 0 : 1, line, result };
}
