/**
 * Owned API-foundation park (API-E1-14 T02).
 *
 * Synchronous and dependency-injected so it runs inside the synchronous slot
 * lock of stop and rollback. It runs only AFTER the owning Tilt and forwarder
 * are verified gone (the domain park orders that, and refuses pendingSpawn /
 * unknown / conflicting session ownership first) and only for a record whose
 * exact Deployment UID is durably known. It never deletes, never scales another
 * resource, never retries an uncertain mutation, never signals a process, never
 * adopts an unknown or foreign role and never activates. The journal checkpoint
 * is never touched: an invalid or unresolved journal is a lane freeze that is
 * reported next to the park outcome, not a reason to skip a safe owned park and
 * not process authority (JOURNAL-CUSTODY section 3).
 */

import { spawnSync } from 'node:child_process';
import { validateApiFoundationRecord } from '../domain/dev-api-foundation.mjs';
import {
  compareAndWriteApiFoundation,
  readApiFoundationRecord,
  readRegistryJson,
} from '../domain/dev-worktree-registry.mjs';
import { API_DEPLOYMENT, collectApiObservation, verifyApiContinuity } from './dev-api-foundation-observation.mjs';

const DEV_CLUSTER = 'kind-offscreen-dev';
const SLOT_NAMESPACE = /^offscreen-dev-[1-9][0-9]*$/;
/** Same quiescence budget as the Worker (45s termination grace plus margin). */
export const API_QUIESCENCE_TIMEOUT_MS = 60_000;
const POLL_MS = 1_000;

/**
 * The selected current durable record. A registry that is absent or v1 cannot
 * hold an API role (null); any other read failure propagates so callers refuse.
 *
 * @param {string} registryRoot
 * @param {{ slotId: string }} owner
 * @param {(registryRoot: string, slotId: string) => object | null} [reader]
 */
export function readSelectedApiFoundationRecord(registryRoot, owner, reader = readApiFoundationRecord) {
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
export function createLiveApiParkDeps(namespace) {
  return {
    observe: () => collectApiObservation({ namespace, run: (args) => spawnSync('kubectl', args, { encoding: 'utf8', timeout: 60_000 }) }),
    patchReplicasZero: (ns, ops) =>
      kube(['-n', ns, 'patch', 'deployment', API_DEPLOYMENT, '--type=json', '-p', JSON.stringify(ops)]),
    sleep: defaultSleep,
    now: () => Date.now(),
  };
}

const refuse = (reason, extra = {}) => ({ ok: false, reason, ...extra });

/**
 * Exact namespace and Deployment identity against the durable record.
 * @returns {string | null} refusal reason or null when exact
 */
function identityRefusal(obs, record, slotId, namespace) {
  if (obs.namespaceObject?.uid !== record.namespaceUid) return 'api_foundation_namespace_mismatch';
  const d = obs.deployment;
  if (!d) return 'api_foundation_missing';
  const labels = d.metadata?.labels ?? {};
  if (
    d.metadata?.name !== API_DEPLOYMENT ||
    d.metadata?.uid !== record.deploymentUid ||
    (d.metadata?.namespace !== undefined && d.metadata.namespace !== namespace) ||
    labels['offscreen.dev/slot'] !== slotId
  ) {
    return 'api_foundation_uid_mismatch';
  }
  return null;
}

/**
 * Settlement of the actual children: no Pod of the role, and every
 * ReplicaSet owned by this exact Deployment UID at zero. A Pod or ReplicaSet
 * of the role that no owned ReplicaSet/Deployment accounts for is foreign.
 * @returns {{ settled: boolean, foreign: boolean }}
 */
function childSettlement(obs, record) {
  const uid = record.deploymentUid;
  const ownedBy = (o, kind, ownerUid) =>
    (o.metadata?.ownerReferences ?? []).some((r) => r.kind === kind && r.uid === ownerUid);
  const sets = obs.replicaSets ?? [];
  const ownedSets = sets.filter((rs) => ownedBy(rs, 'Deployment', uid));
  const ownedSetUids = new Set(ownedSets.map((rs) => rs.metadata?.uid));
  const foreignSet = sets.some((rs) => !ownedBy(rs, 'Deployment', uid) && Number(rs.status?.replicas ?? rs.spec?.replicas ?? 0) > 0);
  const pods = obs.pods ?? [];
  const foreignPod = pods.some((p) => !(p.metadata?.ownerReferences ?? []).some((r) => r.kind === 'ReplicaSet' && ownedSetUids.has(r.uid)));
  const setsZero = ownedSets.every(
    (rs) =>
      Number(rs.spec?.replicas ?? 0) === 0 &&
      Number(rs.status?.replicas ?? 0) === 0 &&
      Number(rs.status?.readyReplicas ?? 0) === 0 &&
      Number(rs.status?.availableReplicas ?? 0) === 0,
  );
  return { settled: pods.length === 0 && setsZero && !foreignSet, foreign: foreignPod || foreignSet };
}

/**
 * Read-only, separately reported journal continuity. Never gates the park and
 * never repairs. A missing or invalid checkpoint is a lane freeze.
 */
function reportContinuity({ record, slotId, registryRoot, slotLock, deps }) {
  let continuity;
  try {
    continuity = verifyApiContinuity({
      deps: { registryRoot, slotLock, verifyJournal: deps.verifyJournal, journalFs: deps.journalFs },
      record,
      slotId,
    });
  } catch {
    continuity = { state: 'unknown', unresolved: false, newMissionsAllowed: false, reasons: ['continuity-unobservable'], checkpoint: null };
  }
  return {
    continuity,
    // Any retained record holds the exclusive lane; it is never released here.
    laneReleased: false,
    laneFrozen: continuity.state !== 'valid' || continuity.unresolved === true,
  };
}

/**
 * Park the API role for a record. Transitions follow the 10 table:
 * active | activation-pending | create-pending | prepare-pending(known UID)
 * -> park-incomplete (journaled before any mutation) -> parked (after zero
 * readback AND child settlement). A parked record is verified with the same
 * evidence and never rewritten. A record without an acknowledged UID is
 * unresolved create custody: it stays park-incomplete (where representable)
 * and nothing is scaled or adopted.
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
export function parkOwnedApiFoundation(input) {
  const { slotId, namespace } = input;
  const deps = { ...createLiveApiParkDeps(namespace), ...(input.deps ?? {}) };
  const report = (outcome) =>
    Object.assign(outcome, reportContinuity({ record: outcome.record ?? input.record, slotId, registryRoot: input.registryRoot, slotLock: input.slotLock, deps }));
  let record;
  try {
    record = validateApiFoundationRecord(input.record);
  } catch {
    return refuse('api_foundation_record_invalid', { laneReleased: false, laneFrozen: true, continuity: null });
  }
  if (!SLOT_NAMESPACE.test(namespace)) return report(refuse('api_foundation_namespace_mismatch'));
  if (!input.slotLock || input.slotLock.isHeld?.() !== true) return report(refuse('api_foundation_lock'));

  const cas = deps.cas ?? ((args) => compareAndWriteApiFoundation({ registryRoot: input.registryRoot, slotId, slotLock: input.slotLock, ...args }));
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

  // Uncertain create custody: journal the incomplete park where representable,
  // never scale a name whose UID was not acknowledged, never adopt.
  if (record.deploymentUid === null) {
    if (record.phase === 'create-pending') {
      const next = { ...record, phase: 'park-incomplete' };
      return report(refuse('api_foundation_unconfirmed', { record: write(record, next) ? next : record }));
    }
    return report(refuse('api_foundation_unconfirmed'));
  }

  // 1. Verify namespace UID and Deployment identity before any mutation.
  let obs = observe();
  if (!obs.ok) return report(refuse('api_foundation_unobservable'));
  const wrong = identityRefusal(obs, record, slotId, namespace);
  if (wrong) return report(refuse(wrong));
  const live = obs.deployment;
  if (record.phase === 'parked' && live.spec?.replicas !== 0) {
    // parked -> park-incomplete is not in the table: report, do not mutate.
    return report(refuse('api_foundation_parked_violation'));
  }

  // 2. Journal the incomplete park before any mutation.
  let current = record;
  if (record.phase !== 'parked' && record.phase !== 'park-incomplete') {
    const next = { ...record, phase: 'park-incomplete' };
    if (!write(record, next)) return report(refuse('api_foundation_journal'));
    current = next;
  }

  // 3. UID/resourceVersion guarded zero of only the exact owned Deployment. One attempt.
  let patched = false;
  if (live.spec?.replicas !== 0) {
    const rv = live.metadata?.resourceVersion;
    if (typeof rv !== 'string' || rv === '') return report(refuse('api_foundation_unobservable', { record: current }));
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
      const still = obs.ok ? identityRefusal(obs, record, slotId, namespace) : 'api_foundation_unobservable';
      if (still || obs.deployment?.spec?.replicas !== 0) {
        return report(refuse('api_foundation_scale_failed', { record: current, patched }));
      }
    }
  }

  // 4. Independent zero readback and child settlement, bounded.
  const timeoutMs = input.timeoutMs ?? API_QUIESCENCE_TIMEOUT_MS;
  const started = deps.now();
  for (;;) {
    obs = observe();
    if (obs.ok) {
      const mismatch = identityRefusal(obs, record, slotId, namespace);
      if (mismatch) return report(refuse(mismatch, { record: current, patched }));
      const kids = childSettlement(obs, record);
      if (kids.foreign) return report(refuse('api_foundation_foreign_child', { record: current, patched }));
      if (obs.deployment.spec?.replicas === 0 && kids.settled) break;
    }
    if (deps.now() - started >= timeoutMs) {
      return report(refuse(obs.ok ? 'api_foundation_not_quiescent' : 'api_foundation_unobservable', { record: current, patched }));
    }
    deps.sleep(POLL_MS);
  }

  // 5. Only now does the record say parked; UID, binding, manifest and journal are retained.
  if (current.phase === 'parked') return report({ ok: true, reason: 'parked', record: current, patched });
  const parked = { ...current, phase: 'parked', desiredReplicas: 0 };
  if (!write(current, parked)) return report(refuse('api_foundation_journal', { record: current, patched }));
  return report({ ok: true, reason: 'parked', record: parked, patched });
}

/**
 * Park inputs for the domain park, from the selected current record read under
 * the held slot lock. A read failure becomes a refusal, never a no-API view.
 *
 * @param {{
 *   registryRoot: string,
 *   owner: { slotId: string, namespace: string },
 *   slotLock?: { isHeld: () => boolean } | null,
 *   deps?: { readApiFoundationRecord?: Function, apiPark?: Record<string, any>, apiParkTimeoutMs?: number },
 * }} input
 */
export function buildApiParkInputs(input) {
  let record;
  try {
    record = readSelectedApiFoundationRecord(input.registryRoot, input.owner, input.deps?.readApiFoundationRecord);
  } catch {
    return { apiFoundationRecord: null, apiFoundationReadError: 'api_foundation_record_unreadable' };
  }
  return {
    apiFoundationRecord: record,
    ...(record
      ? {
          parkApiFoundation: (rec) =>
            parkOwnedApiFoundation({
              record: rec,
              slotId: input.owner.slotId,
              namespace: input.owner.namespace,
              registryRoot: input.registryRoot,
              slotLock: input.slotLock ?? null,
              deps: input.deps?.apiPark,
              timeoutMs: input.deps?.apiParkTimeoutMs,
            }),
        }
      : {}),
  };
}
