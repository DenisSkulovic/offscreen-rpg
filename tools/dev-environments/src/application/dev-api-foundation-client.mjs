/**
 * Owner-side exec route for the API foundation operator helper (API-E1-16 T02).
 *
 * `withOwnedApiExec` is the one custody helper: it acquires the existing slot
 * operation lock HANDLE (never the synchronous wrappers) BEFORE reading the attached
 * owner, opens the exact-bound API journal, and releases both exactly once in
 * `finally`, only after the callback settled. If a local child fails to close the
 * lock is retained until process exit. The callback receives a context that
 * lock-held pieces (`verifyApiIdentity`, `runApiHelperFrame`, `appendApiRecord`, ...)
 * reuse, so T03's burst/proof functions never lock recursively.
 *
 * Role identity is explicit API identity (API record, compatible Worker record,
 * namespace, image, current ReplicaSet/Pod/container, node); only the low-level
 * child mechanics follow the Worker precedent. No raw logs, no automatic reissue,
 * no remote cancellation. Cooperative slot custody, not a remote atomic Pod fence.
 */

import { randomUUID } from 'node:crypto';
import { spawn as nodeSpawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { verifyAdmittedApiImage } from '../../../../infra/images/distribution/kind-image-loader.mjs';
import { validateAgentWorkerRecord } from '../domain/dev-agent-worker.mjs';
import {
  assertApiFoundationWorkerCompatible,
  validateApiFoundationRecord,
} from '../domain/dev-api-foundation.mjs';
import {
  assertSessionAgentWorkerMatchesRecord,
  assertSessionApiFoundationMatchesRecord,
  environmentSessionRoot,
  hasPendingSpawn,
  observeV2SessionOwnership,
  readEnvironmentSession,
} from '../domain/dev-environment-session.mjs';
import { readProcessStartTicks } from '../domain/dev-process-identity.mjs';
import {
  acquireSlotOperationLock,
  readExistingRegistryV2,
  refusal,
} from '../domain/dev-worktree-registry.mjs';
import {
  API_CONTAINER,
  classifyApiFoundation,
  collectApiObservation,
  loadFrozenApiManifest,
  obtainApiImageProof,
} from './dev-api-foundation-observation.mjs';
import {
  API_JOURNAL_REFUSED_CODES,
  appendCommitted,
  canStartNewApiMission,
  closeApiJournal,
  isCanonicalSyntheticInput,
  openApiJournal,
  revalidateApiJournal,
} from './dev-api-foundation-journal.mjs';

export const API_EXEC_CONTEXT = 'kind-offscreen-dev';
export const API_EXEC_CONTAINER = API_CONTAINER;
export const API_HELPER_PATH = '/app/apps/api/dist/src/foundation/operator/http-client.js';
export const API_ATTEMPT_MS = 25_000;
export const API_TERM_GRACE_MS = 5_000;
export const API_SETTLE_MS = 5_000;
export const API_MAX_FRAME_BYTES = 65_536;
export const API_MAX_OUTPUT_BYTES = 20 * 1024;
export const API_MAX_STDERR_BYTES = 4 * 1024;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const POD_NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;
const UNCERTAIN_CODE = /^[a-z][a-z0-9-]{0,63}$/;
const DENIAL_CODE = /^[a-z][a-z0-9-]{0,63}$/;
const COMPLETED_TEXT = '[synthetic] Hello, traveller.';
const GATE = ['invalid-request', 'body-too-large', 'unsupported-media', 'admission-busy'];
const ERROR_STATUS = Object.freeze({
  'invalid-request': 400,
  'body-too-large': 413,
  'unsupported-media': 415,
  'admission-busy': 429,
  'not-ready': 503,
  'already-started': 409,
  'execution-mismatch': 409,
  'execution-unknown': 404,
  'start-uncertain': 503,
  'observation-unavailable': 503,
});
const ALLOWED_ERRORS = Object.freeze({
  submit: [...GATE, 'not-ready', 'already-started', 'start-uncertain'],
  reconcile: [...GATE, 'execution-mismatch', 'execution-unknown', 'observation-unavailable'],
  get: [...GATE, 'execution-mismatch', 'execution-unknown', 'observation-unavailable'],
});
const TERMINAL_CODE = Object.freeze({
  failed: 'workflow-failed',
  cancelled: 'workflow-cancelled',
  terminated: 'workflow-terminated',
  'timed-out': 'workflow-timed-out',
});

const isRecordObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const exactKeys = (v, keys) =>
  isRecordObject(v) && Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));

function sortedJson(v) {
  if (Array.isArray(v)) return v.map(sortedJson);
  if (isRecordObject(v)) {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = sortedJson(v[k]);
    return out;
  }
  return v;
}
const canon = (v) => JSON.stringify(sortedJson(v));

/** Refusal raised before any child exists: nothing was dispatched. */
function preSpawn(id, message) {
  const error = refusal(id, message);
  error.preSpawn = true;
  return error;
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

// ---- lock-held custody -------------------------------------------------------

/**
 * Run `fn(ctx)` under the explicit slot lock handle with the bound journal open.
 * The lock is acquired before any registry read. `ctx.retainLock()` (called when a
 * local child failed to close) skips release and journal close.
 *
 * @param {{ registryRoot: string, slotId: string, journal?: 'rw' | 'ro' | 'none' }} input
 * @param {(ctx: object) => Promise<unknown>} fn
 * @param {object} [deps] injection (acquireLock, openJournal, journalFs, spawn, observe, verifyImage,
 *   loadManifest, readSession, processDeps, checkout, now, randomUUID, timeouts, setTimer, clearTimer, appendCommitted)
 */
export async function withOwnedApiExec(input, fn, deps = {}) {
  const { registryRoot, slotId } = input;
  const mode = input.journal ?? 'rw';
  const lock = (deps.acquireLock ?? acquireSlotOperationLock)({ registryRoot, slotId, tryOnly: true });
  const ctx = {
    registryRoot,
    slotId,
    lock,
    deps,
    journal: null,
    retained: false,
    retainLock() {
      ctx.retained = true;
    },
  };
  try {
    if (mode !== 'none') {
      ctx.journal = (deps.openJournal ?? openApiJournal)({
        registryRoot,
        slotId,
        slotLock: lock,
        readOnly: mode === 'ro',
        ...(deps.journalFs ? { fs: deps.journalFs } : {}),
      });
    }
    return await fn(ctx);
  } finally {
    if (!ctx.retained) {
      try {
        if (ctx.journal) closeApiJournal(ctx.journal);
      } finally {
        lock.release();
      }
    }
  }
}

// ---- identity -------------------------------------------------------------------

/**
 * Verify the exact current owned API identity. Pure reads; caller holds the lock.
 * `options.podUid` selects one exact current owned Pod (proof/burst); otherwise the
 * lexicographically first ready owned Pod. Throws a refusal naming the failed gate.
 */
export function verifyApiIdentity(ctx, options = {}) {
  const { registryRoot, slotId, deps } = ctx;
  let owner;
  try {
    owner = readExistingRegistryV2(registryRoot).environmentsById?.[slotId];
  } catch {
    throw refusal('api-exec-registry', 'Registry is unreadable.');
  }
  if (!owner || owner.worktreePath === null) throw refusal('api-exec-slot', `${slotId} is not an attached owned slot.`);
  if (deps.checkout && resolve(String(owner.worktreePath)) !== resolve(deps.checkout)) {
    throw refusal('foreign-checkout', `${slotId} belongs to another checkout.`);
  }
  let api;
  try {
    api = validateApiFoundationRecord(owner.apiFoundation ?? null);
  } catch {
    throw refusal('api-exec-record', 'Durable API-foundation record is absent or invalid.');
  }
  if (api.phase !== 'active') throw refusal('api-exec-record', 'API-foundation is not active.');
  let worker;
  try {
    worker = validateAgentWorkerRecord(owner.agentWorker ?? null);
    if (!worker || worker.phase !== 'active') throw new Error('worker');
    assertApiFoundationWorkerCompatible(api, worker);
  } catch {
    throw refusal('api-exec-worker', 'Compatible active Worker record is absent or mismatched.');
  }
  const sessionRoot = environmentSessionRoot(registryRoot);
  let session;
  try {
    session = (deps.readSession ?? readEnvironmentSession)(sessionRoot, slotId);
    if (
      !session ||
      assertSessionApiFoundationMatchesRecord(session, owner) === null ||
      assertSessionAgentWorkerMatchesRecord(session, owner) === null
    ) {
      throw new Error('session');
    }
  } catch {
    throw refusal('api-exec-session', 'Active session is missing or does not match the durable records.');
  }
  // pendingSpawn is an unknown even when stale flags look active; only the owning spawn settles it.
  if (hasPendingSpawn(session)) throw refusal('api-exec-session', 'Session has a pending spawn; ownership is unknown.');
  const procs = deps.processDeps ?? defaultProcessDeps();
  const ticksText = (v) => (v === null || v === undefined ? null : String(v));
  const lease = owner.lease;
  const contradictory =
    (lease && (lease.pid !== Number(session.pid) || ticksText(lease.startTimeJiffies) !== ticksText(session.processStartTicks))) ||
    (owner.processIdentity &&
      (owner.processIdentity.pid !== Number(session.pid) ||
        ticksText(owner.processIdentity.startTimeJiffies) !== ticksText(session.processStartTicks)));
  if (contradictory) throw refusal('api-exec-lease', 'Slot lease or process identity does not match the active session.');
  const authority = observeV2SessionOwnership({ owner, session, processDeps: procs, checkout: deps.checkout });
  if (authority.state !== 'active' || !authority.incarnation) {
    throw refusal('api-exec-session', `Session ownership is ${authority.state}: ${authority.reason}.`);
  }
  const observation = (deps.observe ?? defaultObserve)({ namespace: owner.namespace });
  const manifest = (deps.loadManifest ?? loadFrozenApiManifest)({ registryRoot, slotId, record: api });
  const imageProof = obtainApiImageProof(deps.verifyImage ?? verifyAdmittedApiImage, api.binding);
  const verdict = classifyApiFoundation({
    record: api,
    observation,
    namespace: owner.namespace,
    session: session.apiFoundation,
    imageProof,
    manifest,
    ownership: authority,
  });
  if (verdict.state !== 'ready' || verdict.ok !== true) {
    throw refusal('api-exec-not-ready', `api-foundation is ${verdict.state}: ${verdict.reasons.join(',')}`);
  }
  const live = (observation.pods ?? []).filter(
    (p) => !p.metadata?.deletionTimestamp && POD_NAME.test(String(p.metadata?.name ?? '')) && verdict.podUids.includes(p.metadata?.uid),
  );
  if (live.length !== verdict.podUids.length || live.length < 1) throw refusal('api-exec-pod', 'Verified pod set is incomplete.');
  const sorted = [...live].sort((a, b) => (a.metadata.name < b.metadata.name ? -1 : a.metadata.name > b.metadata.name ? 1 : 0));
  const pod =
    options.podUid === undefined ? sorted[0] : sorted.find((p) => p.metadata.uid === options.podUid);
  if (!pod) throw refusal('api-exec-pod', 'Requested Pod is not a current verified owned Pod.');
  const container = (verdict.podIdentities ?? []).find((c) => c.uid === pod.metadata.uid);
  const node = pod.spec?.nodeName ?? null;
  const admitted = node !== null && Object.hasOwn(api.binding.nodes, node) ? api.binding.nodes[node] : null;
  if (!container || container.node !== node || !admitted) {
    throw refusal('api-exec-pod', 'Selected pod has no verified container or node identity.');
  }
  if (ctx.journal) {
    try {
      revalidateApiJournal(ctx.journal);
    } catch {
      throw refusal('api-exec-journal', 'Journal continuity is not the exact bound checkpoint.');
    }
  }
  const { journal: _journal, ...apiRole } = api;
  void _journal;
  return Object.freeze({
    slotId,
    namespace: owner.namespace,
    namespaceUid: api.namespaceUid,
    temporalNamespaceId: api.temporalNamespaceId,
    podName: pod.metadata.name,
    podUid: pod.metadata.uid,
    readyPodUids: Object.freeze(sorted.map((p) => p.metadata.uid)),
    deploymentUid: api.deploymentUid,
    deploymentGeneration: verdict.generation,
    sessionGeneration: session.apiFoundation.generation,
    imageDigest: api.binding.digest,
    imageRef: api.binding.ref,
    workerBinding: api.workerBinding,
    nodeTarget: canon([node, admitted.targetDigest, admitted.manifestDigest, admitted.configId]),
    selectedNode: node,
    containerId: container.containerId,
    restartCount: container.restartCount,
    roleFingerprint: canon({ api: apiRole, worker }),
    incarnation: Object.freeze({ ...authority.incarnation }),
  });
}

function defaultObserve({ namespace }) {
  return collectApiObservation({
    namespace,
    run: (args) => spawnSync('kubectl', args, { encoding: 'utf8', timeout: 20_000 }),
  });
}

const INCARNATION_KEYS = ['slotId', 'namespace', 'checkoutPath', 'gamePort', 'tiltPort', 'pid', 'processStartTicks', 'startedAt'];
const sameIncarnation = (a, b) =>
  Boolean(a && b) && INCARNATION_KEYS.every((k) => a[k] === b[k] && a[k] !== undefined && a[k] !== null);

/**
 * Immutable role/session/container tuple (PID/ticks/generation/UID/image/Worker).
 * Excludes only the mutable journal watermark (stripped from the role fingerprint).
 */
export const sameApiIdentity = (a, b) =>
  Boolean(a && b) &&
  [
    'slotId', 'namespace', 'namespaceUid', 'temporalNamespaceId', 'podName', 'podUid', 'deploymentUid',
    'deploymentGeneration', 'sessionGeneration', 'imageDigest', 'imageRef', 'nodeTarget', 'selectedNode',
    'containerId', 'restartCount', 'roleFingerprint',
  ].every((k) => a[k] === b[k]) &&
  isDeepStrictEqual(a.workerBinding, b.workerBinding) &&
  sameIncarnation(a.incarnation, b.incarnation);

/** Fixed argv for kubectl. No TTY, no shell, no input. */
export function buildApiExecArgs(identity) {
  return [
    '--context', API_EXEC_CONTEXT, '-n', identity.namespace,
    'exec', '-i', identity.podName, '-c', API_EXEC_CONTAINER, '--', 'node', API_HELPER_PATH,
  ];
}

// ---- reply validation -----------------------------------------------------------

/**
 * Strictly validate one helper reply for `item`. Returns one of
 * {kind:'uncertain',code} | {kind:'error',status,code} | {kind:'accepted',runId} |
 * {kind:'observed',runId,state,outcome?,code?}. Anything else is `response-invalid`.
 */
export function classifyHelperReply(item, reply) {
  const invalid = { kind: 'uncertain', code: 'response-invalid' };
  if (!isRecordObject(reply)) return invalid;
  if (exactKeys(reply, ['uncertain'])) {
    return typeof reply.uncertain === 'string' && UNCERTAIN_CODE.test(reply.uncertain)
      ? { kind: 'uncertain', code: reply.uncertain }
      : invalid;
  }
  if (!exactKeys(reply, ['status', 'body']) || !Number.isInteger(reply.status) || !isRecordObject(reply.body)) return invalid;
  const { status, body } = reply;
  if (status !== 200 && status !== 202) {
    const code = body.code;
    if (!exactKeys(body, ['code']) || typeof code !== 'string' || !Object.hasOwn(ERROR_STATUS, code)) return invalid;
    if (!ALLOWED_ERRORS[item.verb].includes(code) || ERROR_STATUS[code] !== status) return invalid;
    return { kind: 'error', status, code };
  }
  const { missionId, workflowId, runId, state } = body;
  if (
    missionId !== item.missionId ||
    workflowId !== `agent-core-e1-${item.missionId}` ||
    typeof runId !== 'string' ||
    !RUN_ID.test(runId) ||
    (item.verb === 'get' && runId !== item.runId)
  ) {
    return invalid;
  }
  const idKeys = ['missionId', 'workflowId', 'runId', 'state'];
  if (item.verb === 'submit') {
    return status === 202 && state === 'accepted' && exactKeys(body, idKeys) ? { kind: 'accepted', runId } : invalid;
  }
  if (status !== 200) return invalid;
  if (state === 'running') return exactKeys(body, idKeys) ? { kind: 'observed', runId, state } : invalid;
  if (state === 'completed') {
    const o = body.outcome;
    return exactKeys(body, [...idKeys, 'outcome']) &&
      exactKeys(o, ['status', 'text', 'steps', 'toolCalls']) &&
      o.status === 'completed' && o.text === COMPLETED_TEXT && o.steps === 1 && o.toolCalls === 0
      ? { kind: 'observed', runId, state, outcome: { status: 'completed', text: o.text, steps: 1, toolCalls: 0 } }
      : invalid;
  }
  if (state === 'denied') {
    const o = body.outcome;
    return exactKeys(body, [...idKeys, 'outcome']) &&
      exactKeys(o, ['status', 'code', 'steps', 'toolCalls']) &&
      o.status === 'denied' && typeof o.code === 'string' && DENIAL_CODE.test(o.code) && o.steps === 0 && o.toolCalls === 0
      ? { kind: 'observed', runId, state, outcome: { status: 'denied', code: o.code, steps: 0, toolCalls: 0 } }
      : invalid;
  }
  if (Object.hasOwn(TERMINAL_CODE, state)) {
    return exactKeys(body, [...idKeys, 'code']) && body.code === TERMINAL_CODE[state]
      ? { kind: 'observed', runId, state, code: body.code }
      : invalid;
  }
  return invalid;
}

/** Parse helper stdout into one validated classification per item (never raw text). */
function parseHelperOutput(text, items) {
  const uncertainAll = (code) => items.map(() => ({ kind: 'uncertain', code }));
  if (typeof text !== 'string' || text.length === 0 || !text.endsWith('\n')) return uncertainAll('response-missing');
  const lines = text.slice(0, -1).split('\n');
  if (lines.length !== items.length) return uncertainAll('response-invalid');
  const out = [];
  for (let i = 0; i < items.length; i += 1) {
    let parsed;
    try {
      parsed = JSON.parse(lines[i]);
    } catch {
      return uncertainAll('response-invalid');
    }
    if (!exactKeys(parsed, ['opId', 'reply']) || parsed.opId !== items[i].opId) return uncertainAll('response-invalid');
    out.push(classifyHelperReply(items[i], parsed.reply));
  }
  return out;
}

// ---- child exec -------------------------------------------------------------------

async function boundedWait(promise, ms, deps) {
  let handle;
  const timer = deps.setTimer ?? setTimeout;
  const clear = deps.clearTimer ?? clearTimeout;
  const timeout = new Promise((r) => {
    handle = timer(() => r(false), ms);
  });
  const result = await Promise.race([promise.then(() => true), timeout]);
  clear(handle);
  return result;
}

/**
 * Lock-held: run ONE fixed helper child on the exact pod of `identity` with `items`
 * (1 or 2 helper items). Re-reads identity before spawn and after close and compares
 * the immutable tuple; journal checkpoint is rechecked at both points. Throws a
 * `preSpawn` refusal (nothing dispatched) before spawn; after spawn it never throws
 * except `api-exec-unsettled` (child failed to close: lock retained).
 *
 * @returns {Promise<{identity:object, finalIdentity:object|null, finalOk:boolean,
 *   replies:object[], exit:object, reasons:string[], spawned:boolean}>}
 *   `replies[i]` is already downgraded to uncertain when the final identity is not exact.
 */
export async function runApiHelperFrame(ctx, identity, items) {
  const { deps } = ctx;
  if (!Array.isArray(items) || items.length < 1 || items.length > 2) throw preSpawn('api-exec-frame', 'Frame must carry 1 or 2 items.');
  const frameBytes = Buffer.from(`${JSON.stringify({ v: 1, items })}\n`, 'utf8');
  if (frameBytes.length > API_MAX_FRAME_BYTES) throw preSpawn('api-exec-frame', 'Frame exceeds 64 KiB.');
  let again;
  try {
    again = verifyApiIdentity(ctx, { podUid: identity.podUid });
  } catch (error) {
    throw preSpawn(error?.id ?? 'api-exec-identity', 'Identity could not be re-verified before exec; no exec performed.');
  }
  if (!sameApiIdentity(identity, again)) throw preSpawn('api-exec-pod', 'Identity changed before exec; no exec performed.');

  const timeouts = { attemptMs: API_ATTEMPT_MS, termGraceMs: API_TERM_GRACE_MS, settleMs: API_SETTLE_MS, ...(deps.timeouts ?? {}) };
  const reasons = [];
  let child;
  try {
    child = (deps.spawn ?? nodeSpawn)('kubectl', buildApiExecArgs(identity), {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, KUBECONFIG: process.env.KUBECONFIG },
    });
  } catch {
    child = undefined;
    reasons.push('spawn-failed');
  }
  let exit = { code: null, signal: null };
  let out = Buffer.alloc(0);
  let overflow = false;
  let stderrBytes = 0;
  if (child) {
    let closed = false;
    let closeResolve;
    const closedPromise = new Promise((r) => {
      closeResolve = r;
    });
    const settle = (code, signal) => {
      if (closed) return;
      closed = true;
      exit = { code, signal };
      closeResolve();
    };
    child.on?.('error', () => {
      reasons.push('child-error');
      if (child.pid === undefined) settle(null, null); // no process ever existed
    });
    child.on?.('close', (code, signal) => settle(code, signal));
    child.stdout?.on?.('data', (d) => {
      if (out.length + d.length > API_MAX_OUTPUT_BYTES) {
        overflow = true;
        return;
      }
      out = Buffer.concat([out, Buffer.from(d)]);
    });
    child.stderr?.on?.('data', (d) => {
      stderrBytes += d.length; // drained and discarded, never retained or printed
      if (stderrBytes > API_MAX_STDERR_BYTES) stderrBytes = API_MAX_STDERR_BYTES;
    });
    child.stdin?.on?.('error', () => reasons.push('stdin-error'));
    const terminate = async () => {
      try { child.stdin?.end?.(); } catch { /* closed */ }
      try { child.kill?.('SIGTERM'); } catch { /* gone */ }
      if (!(await boundedWait(closedPromise, timeouts.termGraceMs, deps))) {
        try { child.kill?.('SIGKILL'); } catch { /* gone */ }
        await boundedWait(closedPromise, timeouts.settleMs, deps);
      }
    };
    const writeDone = new Promise((resolveWrite) => {
      try {
        child.stdin.end(frameBytes, (error) => {
          if (error) reasons.push('stdin-error');
          resolveWrite();
        });
      } catch {
        reasons.push('stdin-error');
        resolveWrite();
      }
    });
    const timer = deps.setTimer ?? setTimeout;
    const clear = deps.clearTimer ?? clearTimeout;
    let handle;
    const timeoutPromise = new Promise((r) => {
      handle = timer(() => r('timeout'), timeouts.attemptMs);
    });
    const first = await Promise.race([closedPromise.then(() => 'closed'), timeoutPromise]);
    clear(handle);
    if (first === 'timeout') {
      reasons.push('deadline');
      await terminate();
    }
    await boundedWait(writeDone, timeouts.settleMs, deps);
    if (!closed) await terminate();
    if (!closed) {
      ctx.retainLock();
      throw refusal('api-exec-unsettled', 'The local exec child did not settle; slot lock retained until process exit.');
    }
  }

  // ---- final identity + checkpoint, then classification ----
  let finalIdentity = null;
  try {
    finalIdentity = verifyApiIdentity(ctx, { podUid: identity.podUid });
  } catch {
    reasons.push('final-identity-unverified');
  }
  if (finalIdentity && !sameApiIdentity(identity, finalIdentity)) {
    reasons.push('final-identity-changed');
    finalIdentity = null;
  }
  const finalOk = finalIdentity !== null;
  let replies;
  if (!child) replies = items.map(() => ({ kind: 'uncertain', code: 'spawn-failed' }));
  else if (overflow) replies = items.map(() => ({ kind: 'uncertain', code: 'response-too-large' }));
  else replies = parseHelperOutput(out.toString('utf8'), items);
  if (!finalOk) replies = replies.map(() => ({ kind: 'uncertain', code: 'identity-drift' }));
  return { identity, finalIdentity, finalOk, replies, exit, reasons, spawned: Boolean(child) };
}

// ---- durable records ---------------------------------------------------------------

const nowOf = (ctx) => (ctx.deps.now ?? (() => new Date().toISOString()))();

/**
 * Append one typed record (n/v/at filled) via `appendCommitted`; the handle's own
 * returned record/checkpoint is threaded by the journal. Throws on any failure
 * (handle poisoned by the journal); never retries.
 */
export function appendApiRecord(ctx, fields, options) {
  const rec = { v: 1, n: ctx.journal.fold.state.recordCount, ...fields, at: nowOf(ctx) };
  return (ctx.deps.appendCommitted ?? appendCommitted)(ctx.journal, rec, options);
}

/** Intent record for a submit; opId and missionId are the caller's fresh UUIDs. */
export function buildApiIntentFields({ opId, missionId, input, identity }) {
  return {
    type: 'intent',
    opId,
    missionId,
    workflowId: `agent-core-e1-${missionId}`,
    input,
    slotId: identity.slotId,
    namespaceUid: identity.namespaceUid,
    temporalNamespaceId: identity.temporalNamespaceId,
    apiDeploymentUid: identity.deploymentUid,
    apiImageDigest: identity.imageDigest,
    workerBinding: identity.workerBinding,
    podUid: identity.podUid,
  };
}

/** Map a validated submit reply to the settlement record fields for `opId`. */
export function submitSettlementFields(opId, reply) {
  if (reply.kind === 'accepted') return { type: 'ack', opId, runId: reply.runId };
  if (reply.kind === 'error' && API_JOURNAL_REFUSED_CODES.includes(reply.code)) {
    return { type: 'refused', opId, code: reply.code };
  }
  const code = reply.kind === 'uncertain' ? reply.code : reply.kind === 'error' ? reply.code : 'response-invalid';
  return { type: 'unknown', opId, code };
}

/** Settle a dispatched submit (after the child closed) and return the static outcome. */
export function settleSubmit(ctx, opId, missionId, frameResult) {
  const reply = frameResult.replies[0];
  const fields = submitSettlementFields(opId, reply);
  appendApiRecord(ctx, fields);
  return fields.type === 'ack'
    ? staticResult('submit', 'acknowledged', { missionId, opId, runId: fields.runId, podUid: frameResult.identity.podUid })
    : staticResult('submit', fields.type, { missionId, opId, code: fields.code, podUid: frameResult.identity.podUid });
}

function staticResult(verb, outcome, extra = {}) {
  const ok = outcome === 'acknowledged' || outcome === 'observed';
  return { ok, exitCode: ok ? 0 : 1, verb, outcome, durable: extra.durable ?? true, ...extra };
}

const refusedResult = (verb, code, extra = {}) => staticResult(verb, 'refused', { code, durable: false, ...extra });

function findOp(ctx, missionId) {
  for (const [opId, op] of ctx.journal.fold.state.ops) {
    if (op.intent.missionId === missionId) return { opId, op };
  }
  return null;
}

function terminalFields(opId, reply) {
  const f = { type: 'observation', opId, runId: reply.runId, state: reply.state };
  if (reply.outcome !== undefined) f.outcome = reply.outcome;
  if (reply.code !== undefined) f.code = reply.code;
  return f;
}

// ---- operator command ---------------------------------------------------------------

/**
 * Execute ONE operator item (submit | reconcile | get) through the owned exec route.
 * Returns a static result `{ ok, exitCode, verb, outcome, durable, missionId?, opId?, runId?,
 * state?, code?, outcomeBody?, podUid? }`; never raw logs, input or responses. The result is
 * returned only after any required durable record is committed. Ordinary refusals before
 * spawn make zero HTTP calls.
 *
 * @param {{ registryRoot: string, slotId: string, verb: 'submit'|'reconcile'|'get',
 *   missionId: string, runId?: string, input?: string }} input
 * @param {object} [deps] see {@link withOwnedApiExec}
 */
export async function runApiOperatorCommand(input, deps = {}) {
  const { registryRoot, slotId, verb, missionId } = input;
  if (verb !== 'submit' && verb !== 'reconcile' && verb !== 'get') throw refusal('api-exec-args', 'Unknown API operator verb.');
  if (typeof missionId !== 'string' || !UUID_V4.test(missionId)) throw refusal('api-exec-args', 'missionId must be a canonical UUIDv4.');
  if (verb === 'get') {
    if (typeof input.runId !== 'string' || !RUN_ID.test(input.runId) || input.input !== undefined) {
      throw refusal('api-exec-args', 'get takes exactly a canonical Run id and no input.');
    }
  } else if (input.runId !== undefined || !isCanonicalSyntheticInput(input.input)) {
    throw refusal('api-exec-args', `${verb} takes exactly canonical synthetic input.`);
  }
  try {
    return await withOwnedApiExec({ registryRoot, slotId, journal: 'rw' }, (ctx) => runItem(ctx, input), deps);
  } catch (error) {
    if (error?.id === 'api-exec-unsettled') return refusedResult(verb, 'api-exec-unsettled', { missionId });
    if (error?.refusal === true && typeof error.id === 'string') return refusedResult(verb, error.id, { missionId });
    throw error;
  }
}

async function runItem(ctx, input) {
  const { verb, missionId } = input;
  const identity = verifyApiIdentity(ctx);
  const found = findOp(ctx, missionId);
  const makeOpId = () => {
    const id = (ctx.deps.randomUUID ?? randomUUID)();
    if (!UUID_V4.test(id)) throw refusal('api-exec-opid', 'Operation id must be a UUIDv4.');
    return id;
  };

  if (verb === 'submit') {
    if (found) return refusedResult(verb, 'api-mission-known', { missionId });
    if (!canStartNewApiMission(ctx.journal.fold)) return refusedResult(verb, 'api-journal-frozen', { missionId });
    const opId = makeOpId();
    // Intent is fsynced and checkpoint-CAS'd BEFORE any spawn.
    try {
      appendApiRecord(ctx, buildApiIntentFields({ opId, missionId, input: input.input, identity }));
    } catch (error) {
      return refusedResult(verb, error?.id ?? 'api-journal-failed', { missionId });
    }
    let frame;
    try {
      frame = await runApiHelperFrame(ctx, identity, [{ opId, verb: 'submit', missionId, input: input.input }]);
    } catch (error) {
      if (error?.id === 'api-exec-unsettled') throw error;
      if (error?.preSpawn) {
        // Positive evidence: no child existed. Record not-dispatched; on failure the intent stays unsettled.
        try {
          appendApiRecord(ctx, { type: 'not-dispatched', opId, code: 'identity-changed' });
          return staticResult(verb, 'not-dispatched', { missionId, opId, code: 'identity-changed', podUid: identity.podUid });
        } catch {
          return staticResult(verb, 'unknown', { missionId, opId, code: 'journal-failure', durable: false });
        }
      }
      return staticResult(verb, 'unknown', { missionId, opId, code: 'exec-failed', durable: false });
    }
    try {
      return settleSubmit(ctx, opId, missionId, frame);
    } catch {
      // Settlement not durable: the committed intent stays unknown/unsettled; never claim an ack.
      return staticResult(verb, 'unknown', { missionId, opId, code: 'journal-failure', durable: false });
    }
  }

  // reconcile / get: read-only dispatch of the original mission; never a new intent.
  if (!found) return refusedResult(verb, 'api-mission-unknown', { missionId });
  const { opId, op } = found;
  if (verb === 'reconcile') {
    if (op.status !== 'unsettled' && op.status !== 'unknown' && op.status !== 'ack') {
      return refusedResult(verb, 'api-op-not-reconcilable', { missionId, opId });
    }
    if (input.input !== op.intent.input) return refusedResult(verb, 'api-input-mismatch', { missionId, opId });
  } else if (op.status !== 'ack' || op.runId !== input.runId) {
    return refusedResult(verb, 'api-run-unknown', { missionId, opId });
  }
  const item =
    verb === 'reconcile'
      ? { opId: makeOpId(), verb, missionId, input: op.intent.input }
      : { opId: makeOpId(), verb, missionId, runId: input.runId };
  const frame = await runApiHelperFrame(ctx, identity, [item]);
  const reply = frame.replies[0];
  if (reply.kind === 'uncertain') return staticResult(verb, 'unknown', { missionId, opId, code: reply.code, durable: false });
  if (reply.kind === 'error') return staticResult(verb, 'unknown', { missionId, opId, code: reply.code, durable: false, status: reply.status });
  if (reply.kind !== 'observed') return staticResult(verb, 'unknown', { missionId, opId, code: 'response-invalid', durable: false });
  if (op.runId !== null && op.runId !== reply.runId) {
    return refusedResult(verb, 'api-run-mismatch', { missionId, opId });
  }
  try {
    if (op.status === 'unsettled' || op.status === 'unknown') {
      appendApiRecord(ctx, { type: 'ack', opId, runId: reply.runId }); // committed before any return
    }
    if (reply.state !== 'running') {
      // appendCommitted returns an identical already-committed terminal read-only and refuses a conflicting one.
      appendApiRecord(ctx, terminalFields(opId, reply));
    }
  } catch {
    return staticResult(verb, 'unknown', { missionId, opId, code: 'journal-failure', durable: false });
  }
  return staticResult(verb, 'observed', {
    missionId,
    opId,
    runId: reply.runId,
    state: reply.state,
    ...(reply.outcome ? { outcomeBody: reply.outcome } : {}),
    ...(reply.code ? { code: reply.code } : {}),
    podUid: frame.identity.podUid,
  });
}
