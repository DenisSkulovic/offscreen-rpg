/**
 * Optional agent-worker park (WR-E1-05 T05, EXECUTION section 5).
 *
 * Synchronous and dependency-injected so it runs inside the synchronous slot
 * lock of stop and rollback. It runs only AFTER the owning Tilt and forwarder
 * are gone (the domain park orders that) and only for a record whose exact
 * Deployment UID is durably known. It never deletes, never scales another
 * resource, never retries an uncertain mutation, and never activates.
 */

import { spawnSync } from 'node:child_process';
import { validateAgentWorkerRecord } from '../domain/dev-agent-worker.mjs';
import {
  compareAndWriteAgentWorker,
  readAgentWorkerRecord,
  readRegistryJson,
} from '../domain/dev-worktree-registry.mjs';
import { collectAgentWorkerObservation } from './dev-agent-observation.mjs';
import { AGENT_DEPLOYMENT } from './dev-agent-startup.mjs';

const DEV_CLUSTER = 'kind-offscreen-dev';
const SLOT_NAMESPACE = /^offscreen-dev-[1-9][0-9]*$/;
/** 45s termination grace plus margin (EXECUTION section 5). */
export const AGENT_QUIESCENCE_TIMEOUT_MS = 60_000;
const POLL_MS = 1_000;

/**
 * The selected current durable record. A registry that is absent or v1 cannot
 * hold an optional role (null); any other read failure propagates so callers
 * refuse instead of defaulting to the six-role view.
 *
 * @param {string} registryRoot
 * @param {{ slotId: string }} owner
 * @param {(registryRoot: string, slotId: string) => object | null} [reader]
 */
export function readSelectedAgentRecord(registryRoot, owner, reader = readAgentWorkerRecord) {
  try {
    return reader(registryRoot, owner.slotId) ?? null;
  } catch (error) {
    let version = 'unreadable';
    try {
      const parsed = /** @type {any} */ (readRegistryJson(registryRoot));
      version = parsed === null ? 'missing' : (parsed?.version ?? 'unknown');
    } catch {
      // unreadable registry stays a refusal
    }
    if (version === 'missing' || version === 1) return null;
    throw error;
  }
}

const defaultSleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function kube(args, options = {}) {
  return spawnSync('kubectl', ['--context', DEV_CLUSTER, ...args], { encoding: 'utf8', timeout: 60_000, ...options });
}

/**
 * Live dependencies. Tests inject every member; nothing here is a bypass.
 * @param {string} namespace
 */
export function createLiveAgentParkDeps(namespace) {
  return {
    observe: () => collectAgentWorkerObservation({ namespace, run: (args) => spawnSync('kubectl', args, { encoding: 'utf8', timeout: 60_000 }) }),
    readNamespaceUid: () => {
      const r = kube(['get', 'namespace', namespace, '-o', 'jsonpath={.metadata.uid}']);
      return r.status === 0 ? String(r.stdout).trim() : null;
    },
    patchReplicasZero: (ns, ops) =>
      kube(['-n', ns, 'patch', 'deployment', AGENT_DEPLOYMENT, '--type=json', '-p', JSON.stringify(ops)]),
    sleep: defaultSleep,
    now: () => Date.now(),
  };
}

const refuse = (reason, extra = {}) => ({ ok: false, reason, ...extra });

/**
 * Identity of the observed Deployment against the durable record.
 * @returns {string | null} refusal reason or null when exact
 */
function identityRefusal(obs, record, slotId, namespace) {
  const d = obs.deployment;
  if (!d) return 'agent_worker_missing';
  const labels = d.metadata?.labels ?? {};
  if (
    d.metadata?.name !== AGENT_DEPLOYMENT ||
    d.metadata?.uid !== record.deploymentUid ||
    (d.metadata?.namespace !== undefined && d.metadata.namespace !== namespace) ||
    labels['offscreen.dev/slot'] !== slotId
  ) {
    return 'agent_worker_uid_mismatch';
  }
  return null;
}

/**
 * Park the optional role for a record with a known UID.
 *
 * Record transitions follow the T01 table: active | activation-pending |
 * prepare-pending -> park-incomplete (journaled before any mutation) ->
 * parked (after zero readback AND quiescence). An already parked record is
 * verified with the same evidence and never rewritten.
 *
 * @param {{
 *   record: object,
 *   slotId: string,
 *   namespace: string,
 *   registryRoot: string,
 *   slotLock: { isHeld: () => boolean } | null,
 *   deps?: Record<string, any>,
 *   timeoutMs?: number,
 * }} input
 */
export function parkOptionalAgentWorker(input) {
  const { slotId, namespace } = input;
  const deps = { ...createLiveAgentParkDeps(namespace), ...(input.deps ?? {}) };
  let record;
  try {
    record = validateAgentWorkerRecord(input.record);
  } catch {
    return refuse('agent_worker_record_invalid');
  }
  if (!SLOT_NAMESPACE.test(namespace)) return refuse('agent_worker_namespace_mismatch');
  // Unknown custody: never mutate a name whose UID was not acknowledged.
  if (record.deploymentUid === null) return refuse('agent_worker_unconfirmed');
  if (!input.slotLock || input.slotLock.isHeld?.() !== true) return refuse('agent_worker_lock');

  const cas = deps.cas ?? ((args) => compareAndWriteAgentWorker({ registryRoot: input.registryRoot, slotId, slotLock: input.slotLock, ...args }));
  const write = (expected, next) => {
    try {
      cas({ expected, next });
      return true;
    } catch {
      return false;
    }
  };
  const observe = () => {
    try {
      const obs = deps.observe();
      return obs?.ok === true ? obs : { ok: false };
    } catch {
      return { ok: false };
    }
  };

  // 1. Verify namespace and Deployment identity before any mutation.
  let nsUid = null;
  try {
    nsUid = deps.readNamespaceUid();
  } catch {
    nsUid = null;
  }
  if (nsUid !== record.namespaceUid) return refuse('agent_worker_namespace_mismatch');
  let obs = observe();
  if (!obs.ok) return refuse('agent_worker_unobservable');
  const wrong = identityRefusal(obs, record, slotId, namespace);
  if (wrong) return refuse(wrong);
  const live = obs.deployment;
  if (record.phase === 'parked' && live.spec?.replicas !== 0) {
    // parked -> park-incomplete is not in the T01 table: report, do not mutate.
    return refuse('agent_worker_parked_violation');
  }

  // 2. Journal the incomplete park before any mutation.
  let current = record;
  if (record.phase !== 'parked' && record.phase !== 'park-incomplete') {
    const next = { ...record, phase: 'park-incomplete' };
    if (!write(record, next)) return refuse('agent_worker_journal');
    current = next;
  }

  // 3. UID/resourceVersion guarded zero. One attempt, never retried.
  let patched = false;
  if (live.spec?.replicas !== 0) {
    const rv = live.metadata?.resourceVersion;
    if (typeof rv !== 'string' || rv === '') return refuse('agent_worker_unobservable', { record: current });
    patched = true;
    let patchOk = false;
    try {
      const r = deps.patchReplicasZero(namespace, [
        { op: 'test', path: '/metadata/uid', value: record.deploymentUid },
        { op: 'test', path: '/metadata/resourceVersion', value: rv },
        { op: 'replace', path: '/spec/replicas', value: 0 },
      ]);
      patchOk = r?.status === 0 && !r?.error;
    } catch {
      patchOk = false;
    }
    if (!patchOk) {
      // Uncertain mutation: readback may still prove the exact UID at zero.
      obs = observe();
      const still = obs.ok ? identityRefusal(obs, record, slotId, namespace) : 'agent_worker_unobservable';
      if (still || obs.deployment?.spec?.replicas !== 0) {
        return refuse('agent_worker_scale_failed', { record: current, patched });
      }
    }
  }

  // 4. Zero readback and quiescence of every owned old Pod, bounded.
  const timeoutMs = input.timeoutMs ?? AGENT_QUIESCENCE_TIMEOUT_MS;
  const started = deps.now();
  for (;;) {
    obs = observe();
    if (obs.ok) {
      const mismatch = identityRefusal(obs, record, slotId, namespace);
      if (mismatch) return refuse(mismatch, { record: current, patched });
      if (obs.deployment.spec?.replicas === 0 && (obs.pods ?? []).length === 0) break;
    }
    if (deps.now() - started >= timeoutMs) {
      return refuse(obs.ok ? 'agent_worker_not_quiescent' : 'agent_worker_unobservable', { record: current, patched });
    }
    deps.sleep(POLL_MS);
  }

  // 5. Only now does the record say parked; UID, binding and hash are retained.
  if (current.phase === 'parked') return { ok: true, reason: 'parked', record: current, patched };
  const parked = { ...current, phase: 'parked', desiredReplicas: 0 };
  if (!write(current, parked)) return refuse('agent_worker_journal', { record: current, patched });
  return { ok: true, reason: 'parked', record: parked, patched };
}

/**
 * Park inputs for the domain park, from the selected current record read under
 * the held slot lock. A read failure becomes a refusal, never a six-role view.
 *
 * @param {{
 *   registryRoot: string,
 *   owner: { slotId: string, namespace: string },
 *   slotLock?: { isHeld: () => boolean } | null,
 *   deps?: { readAgentWorkerRecord?: Function, agentPark?: Record<string, any>, agentParkTimeoutMs?: number },
 * }} input
 */
export function buildAgentParkInputs(input) {
  let record;
  try {
    record = readSelectedAgentRecord(input.registryRoot, input.owner, input.deps?.readAgentWorkerRecord);
  } catch {
    return { agentWorkerRecord: null, agentWorkerReadError: 'agent_worker_record_unreadable' };
  }
  return {
    agentWorkerRecord: record,
    ...(record
      ? {
          parkAgentWorker: (rec) =>
            parkOptionalAgentWorker({
              record: rec,
              slotId: input.owner.slotId,
              namespace: input.owner.namespace,
              registryRoot: input.registryRoot,
              slotLock: input.slotLock ?? null,
              deps: input.deps?.agentPark,
              timeoutMs: input.deps?.agentParkTimeoutMs,
            }),
        }
      : {}),
  };
}
