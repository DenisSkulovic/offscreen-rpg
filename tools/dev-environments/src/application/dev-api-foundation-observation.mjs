/**
 * Optional api-foundation handoff and observation (API-E1-14 T01).
 *
 * Mirrors the Worker precedent (dev-agent-observation.mjs) for the API role
 * without sharing its Worker-only fields: there is no bundle field here. Nothing
 * runs unless an API record exists or is selected. Every dependency is injected
 * (T04); no async work runs inside a registry transaction, and `prepareApiHandoff`
 * runs under the caller-held slot operation lock only.
 *
 * Contracts: API-E1-14 TASKS T01, JOURNAL-CUSTODY section 3, CAPACITY section 1.
 * Journal integrity (15 verifyApiJournal) is continuity evidence only; it is never
 * process authority, and status reports it separately from runtime identity.
 */

import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  assertApiFoundationWorkerCompatible,
  isCanonicalUuid,
  validateApiFoundationRecord,
} from '../domain/dev-api-foundation.mjs';
import { validateAgentWorkerRecord } from '../domain/dev-agent-worker.mjs';
import { environmentSessionRoot } from '../domain/dev-environment-session.mjs';
import { API_FOUNDATION_TILT_ENV, readFrozenApiFoundationManifest } from '../rendering/dev-slot-app-graph.mjs';
import { API_DEPLOYMENT, checkCapacity } from './dev-agent-startup.mjs';
import { imageProofMatchesBinding } from './dev-agent-observation.mjs';
import { apiJournalFreeze, verifyApiJournal } from './dev-api-foundation-journal.mjs';

export { API_DEPLOYMENT };
export const API_CONTAINER = 'api-foundation';
export const API_PROBE_SCRIPT = '/app/apps/api/dist/src/foundation/health/probe.js';
const DEV_CLUSTER = 'kind-offscreen-dev';
const DIGEST_RE = /^sha256:[a-f0-9]{64}$/;
const IMAGE_ID_DIGEST = /(?:^|@)(sha256:[a-f0-9]{64})$/;

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const refuse = (id, detail) => ({ ok: false, id, detail });
const canonicalImage = (s) => String(s ?? '').replace(/^docker\.io\/library\//, '');
const nodeTuple = (n) =>
  n && typeof n === 'object' && DIGEST_RE.test(n.targetDigest ?? '') && DIGEST_RE.test(n.manifestDigest ?? '') && DIGEST_RE.test(n.configId ?? '')
    ? n
    : null;

// ---- fresh image proof -------------------------------------------------------

/**
 * Fresh read-only proof or null. NOTE: no committed API verifier exists
 * (verifyAdmittedAgentImage accepts only agent refs), so `verifyImage` MUST be
 * injected; absent or throwing is a missing proof, never a guess.
 */
export function obtainApiImageProof(verifyImage, binding) {
  if (typeof verifyImage !== 'function') return null;
  try {
    const proof = verifyImage(binding);
    return proof && typeof proof === 'object' ? proof : null;
  } catch {
    return null;
  }
}

// ---- Tilt env and frozen manifest -----------------------------------------------

/** Remove every API Tilt field, then add the exact owner env if any. */
export function buildApiTiltEnv(baseEnv, handoff) {
  const env = { ...baseEnv };
  for (const key of Object.values(API_FOUNDATION_TILT_ENV)) delete env[key];
  if (!handoff) return env;
  return { ...env, ...handoff.tiltEnv };
}

/**
 * Owner-private 0600 manifest `<sessionRoot>/api-foundation/<slot>.json`: refuses a
 * symlinked/non-directory parent or final path, writes a fresh O_EXCL|O_NOFOLLOW
 * temp file fully (fsync), renames, then re-reads and verifies the hash. A
 * partial temp is removed. Never follows a symlink.
 */
export function writeFrozenApiManifestPrivate({ registryRoot, slotId, manifest, io = {} }) {
  if (sha256(manifest.json) !== manifest.sha256) throw new Error('manifest hash differs from its bytes');
  const fs = {
    lstatSync: io.lstatSync ?? lstatSync,
    mkdirSync: io.mkdirSync ?? mkdirSync,
    openSync: io.openSync ?? openSync,
    writeSync: io.writeSync ?? writeSync,
    fsyncSync: io.fsyncSync ?? fsyncSync,
    closeSync: io.closeSync ?? closeSync,
    chmodSync: io.chmodSync ?? chmodSync,
    renameSync: io.renameSync ?? renameSync,
    unlinkSync: io.unlinkSync ?? unlinkSync,
    readFileSync: io.readFileSync ?? readFileSync,
  };
  const dir = join(environmentSessionRoot(registryRoot), 'api-foundation');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dst = fs.lstatSync(dir);
  if (dst.isSymbolicLink() || !dst.isDirectory()) throw new Error('manifest directory is not a plain directory');
  const path = join(dir, `${slotId}.json`);
  try {
    const st = fs.lstatSync(path);
    if (st.isSymbolicLink() || !st.isFile() || st.nlink !== 1) throw new Error('manifest path is not a plain file');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const tmp = `${path}.${process.pid}.tmp`;
  let fd = null;
  try {
    fd = fs.openSync(tmp, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0), 0o600);
    const bytes = Buffer.from(manifest.json, 'utf8');
    let off = 0;
    while (off < bytes.length) off += fs.writeSync(fd, bytes, off, bytes.length - off);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, path);
  } catch (error) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        /* best effort */
      }
    }
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* temp may not exist */
    }
    throw error;
  }
  if (sha256(fs.readFileSync(path, 'utf8')) !== manifest.sha256) throw new Error('manifest readback mismatch');
  return path;
}

/** Frozen manifest document, or null unless bytes match the record hash and shape. */
export function loadFrozenApiManifest({ registryRoot, slotId, record, io = {} }) {
  try {
    const path = join(environmentSessionRoot(registryRoot), 'api-foundation', `${slotId}.json`);
    const st = (io.lstatSync ?? lstatSync)(path);
    if (st.isSymbolicLink() || !st.isFile() || (st.mode & 0o077) !== 0) return null;
    const text = (io.readFileSync ?? readFileSync)(path, 'utf8');
    if (!record?.manifestSha256 || sha256(text) !== record.manifestSha256) return null;
    const doc = JSON.parse(text);
    return doc?.kind === 'Deployment' && doc.metadata?.name === API_DEPLOYMENT ? doc : null;
  } catch {
    return null;
  }
}

// ---- journal continuity (15 verifyApiJournal) -------------------------------------

const UNKNOWN_JOURNAL_IDS = new Set(['api-journal-slot-lock', 'api-journal-busy', 'api-journal-read']);
const CHECKPOINT_KEYS = ['device', 'inode', 'records', 'bytes', 'sha256'];

/**
 * Exact bound-checkpoint continuity of the registry record. Returns
 * `{state:'valid'|'invalid'|'unknown', unresolved, newMissionsAllowed, reasons, checkpoint}`.
 * valid: the verified checkpoint equals record.journal exactly. A valid fold with
 * unresolved/unknown/proof uncertainty is `unresolved:true` and permits only
 * same-artifact read-only reconciliation (never a new mission). Busy/lock/unreadable
 * is `unknown` (not corruption); every other failure is `invalid` (never ready).
 * Synchronous, read-only; the caller supplies the held slot lock in `deps.slotLock`.
 */
export function verifyApiContinuity({ deps, record, slotId }) {
  const none = (state, reasons) => ({ state, unresolved: false, newMissionsAllowed: false, reasons, checkpoint: null });
  if (!record?.journal) return none('invalid', ['journal-unbound']);
  try {
    const v = (deps.verifyJournal ?? verifyApiJournal)({
      registryRoot: deps.registryRoot,
      slotId,
      slotLock: deps.slotLock,
      ...(deps.journalFs ? { fs: deps.journalFs } : {}),
    });
    if (!CHECKPOINT_KEYS.every((k) => v?.checkpoint?.[k] === record.journal[k])) {
      return none('invalid', ['journal-checkpoint-mismatch']);
    }
    const frozen = v.fold?.state ? apiJournalFreeze(v.fold.state).frozen : true;
    return {
      state: 'valid',
      unresolved: frozen,
      newMissionsAllowed: !frozen,
      reasons: frozen ? ['journal-unresolved'] : [],
      checkpoint: v.checkpoint,
    };
  } catch (error) {
    const id = String(error?.id ?? 'journal-unreadable');
    return none(UNKNOWN_JOURNAL_IDS.has(id) ? 'unknown' : 'invalid', [id]);
  }
}

// ---- handoff -----------------------------------------------------------------------

function exactZeroApiGeneration(obs, record, slotId, namespace) {
  const d = obs?.deployment;
  const l = d?.metadata?.labels ?? {};
  const ok =
    obs?.ok === true &&
    d?.metadata?.name === API_DEPLOYMENT &&
    d.metadata.uid === record.deploymentUid &&
    (d.metadata.namespace === undefined || d.metadata.namespace === namespace) &&
    l.app === API_DEPLOYMENT &&
    l['offscreen.dev/slot'] === slotId &&
    l['offscreen.dev/owner'] === 'offscreen-dev' &&
    d.spec?.replicas === 0 &&
    Array.isArray(obs.pods) &&
    obs.pods.length === 0 &&
    Number.isInteger(d.metadata.generation) &&
    d.metadata.generation >= 1;
  return ok ? d.metadata.generation : null;
}

function proofCoversNodes(proof, cluster) {
  const names = (cluster?.nodes ?? []).map((n) => n.metadata?.name).filter(Boolean).sort();
  const keys = Object.keys(proof?.nodes ?? {}).sort();
  return names.length > 0 && names.length === keys.length && names.every((n, i) => n === keys[i]);
}

/**
 * Immediately before spawning Tilt, under the held slot lock: re-read custody,
 * verify the exact activation-pending record and manifest hash, the compatible
 * admitted Worker, the actual namespace UID and registered Temporal UUID, a fresh
 * required-node image proof (target digest per node plus host identity, injected
 * `verifyImage`), the exact-bound journal checkpoint, the exact zero Deployment
 * with no Pods and combined capacity (shared predicate, Worker + API set), then
 * write the frozen manifest. Failure never spawns and never changes the record.
 *
 * `api` deps: lockHeld, readRoleRecords, readMemAvailableKib, readOtherReservedMiB,
 * observeCluster, observeApiOptional, observeNamespaceObject(name)->{name,uid},
 * observeNamespace(name,id), verifyImage, verifyJournal?, slotLock, registryRoot,
 * journalFs?, io?, writeManifest?. `result` is the admitApiFoundation success
 * `apiFoundation` object ({record, manifest, deploymentUid, tiltEnv, ...}).
 */
export async function prepareApiHandoff(input) {
  const { api, result, slotId, namespace } = input;
  const held = () => api.lockHeld() === true;
  if (!held()) return refuse('api-foundation-lock', 'slot operation lock is not held');
  let roles;
  let record;
  let worker;
  try {
    roles = api.readRoleRecords();
    record = validateApiFoundationRecord(roles.apiFoundation);
    worker = roles.agentWorker === null ? null : validateAgentWorkerRecord(roles.agentWorker);
    assertApiFoundationWorkerCompatible(record, worker);
  } catch {
    return refuse('api-foundation-custody', 'durable API/Worker records are unreadable, invalid or incompatible');
  }
  if (
    !worker ||
    (worker.phase !== 'activation-pending' && worker.phase !== 'active') ||
    !isCanonicalUuid(worker.deploymentUid) ||
    record.workerBinding?.deploymentUid !== worker.deploymentUid
  ) {
    return refuse('api-foundation-worker', 'no compatible admitted Worker holds the exact binding');
  }
  if (
    record.phase !== 'activation-pending' ||
    !isDeepStrictEqual(record, result?.record) ||
    !record.manifestSha256 ||
    record.manifestSha256 !== result?.manifest?.sha256 ||
    sha256(result.manifest.json) !== record.manifestSha256 ||
    record.deploymentUid !== result.deploymentUid ||
    record.desiredReplicas !== result.replicas
  ) {
    return refuse('api-foundation-custody', 'durable record is not the exact activation-pending record');
  }
  // Actual namespace identity and registered Temporal UUID.
  let nsObject;
  try {
    nsObject = await api.observeNamespaceObject(namespace);
  } catch {
    nsObject = null;
  }
  if (nsObject?.name !== namespace || nsObject.uid !== record.namespaceUid) {
    return refuse('api-foundation-namespace', 'actual namespace UID differs from the record');
  }
  let seen;
  try {
    seen = await api.observeNamespace(namespace, record.temporalNamespaceId);
  } catch {
    seen = { ok: false };
  }
  if (seen?.ok !== true || seen.namespace !== namespace || seen.id !== record.temporalNamespaceId) {
    return refuse('api-foundation-namespace', 'registered Temporal namespace observation failed');
  }
  // Continuity: exact bound checkpoint before any warm handoff.
  const continuity = verifyApiContinuity({ deps: api, record, slotId });
  if (continuity.state !== 'valid') {
    return refuse('api-journal', `journal does not match the exact bound checkpoint: ${continuity.reasons.join(',')}`);
  }
  // Combined capacity for the whole selected set (Worker not yet active adds its Pods).
  const capacity = await checkCapacity(
    api,
    { replicas: worker.desiredReplicas, memoryProfile: worker.memoryProfile },
    { apiReplicas: record.desiredReplicas, workerNotActive: worker.phase === 'active' ? false : undefined },
  );
  if (!capacity.ok) return refuse(capacity.id, capacity.detail);
  // Fresh required-node target and host identity.
  const proof = obtainApiImageProof(api.verifyImage, record.binding);
  if (!proof || !imageProofMatchesBinding(proof, record.binding) || !proofCoversNodes(proof, capacity.cluster)) {
    return refuse('api-foundation-image', 'fresh required-node image proof is absent or differs from the binding');
  }
  let obs;
  try {
    obs = await api.observeApiOptional(namespace);
  } catch {
    obs = { ok: false };
  }
  const generation = exactZeroApiGeneration(obs, record, slotId, namespace);
  if (generation === null) return refuse('api-foundation-retained', 'API Deployment is not the exact UID at zero with no Pods');
  if (!held()) return refuse('api-foundation-lock', 'slot operation lock was lost');
  let manifestPath;
  try {
    manifestPath = (api.writeManifest ?? ((m) => writeFrozenApiManifestPrivate({ registryRoot: api.registryRoot, slotId, manifest: m, io: api.io })))(result.manifest);
    const tiltEnv = {
      [API_FOUNDATION_TILT_ENV.binding]: result.tiltEnv[API_FOUNDATION_TILT_ENV.binding],
      [API_FOUNDATION_TILT_ENV.manifest]: manifestPath,
      [API_FOUNDATION_TILT_ENV.manifestSha256]: record.manifestSha256,
    };
    const verified = readFrozenApiFoundationManifest(tiltEnv, slotId, namespace, api.io?.manifestIo ?? {});
    if (
      !verified ||
      verified.binding.deploymentUid !== record.deploymentUid ||
      verified.binding.namespaceUid !== record.namespaceUid ||
      verified.binding.namespaceId !== record.temporalNamespaceId ||
      verified.binding.replicas !== record.desiredReplicas ||
      verified.binding.ref !== record.binding.ref
    ) {
      return refuse('api-manifest', 'frozen manifest does not verify against the exact record');
    }
    if (!held()) return refuse('api-foundation-lock', 'slot operation lock was lost');
    return {
      ok: true,
      record,
      generation,
      continuity,
      manifestPath,
      manifestDocument: verified.document,
      manifestSha256: record.manifestSha256,
      tiltBinding: verified.binding,
      tiltEnv: Object.freeze(tiltEnv),
      session: {
        binding: record.binding,
        deploymentUid: record.deploymentUid,
        desiredReplicas: record.desiredReplicas,
        generation,
        workerBinding: record.workerBinding,
      },
    };
  } catch {
    return refuse('api-manifest', 'frozen manifest could not be written owner-private');
  }
}

// ---- activation --------------------------------------------------------------------

/** Active CAS through the injected `api.casApi`; record only becomes active after readiness. */
export function activateApiRecord(api, record) {
  try {
    api.casApi({ expected: record, next: { ...record, phase: 'active' } });
    return { ok: true, record: { ...record, phase: 'active' } };
  } catch {
    return refuse('api-journal', 'active phase was not persisted');
  }
}

/**
 * Persist the verified active generation into the session, then (only then) the
 * active CAS. Requires an exact `ready` classification of THIS record under the
 * pending baseline and a currently valid continuity. Synchronous; the caller holds
 * the slot lock. Failure of either step never reports activation.
 */
export function completeApiActivation({ api, record, session, classification, continuity, persistSession }) {
  if (record?.phase !== 'activation-pending') return refuse('api-journal', 'record is not activation-pending');
  if (classification?.state !== 'ready' || classification.required !== true) return refuse('api-not-ready', 'API is not exactly ready');
  if (continuity?.state !== 'valid') return refuse('api-journal', 'journal continuity is not valid');
  const activeGeneration = classification.generation;
  if (
    !Number.isInteger(activeGeneration) ||
    activeGeneration < 1 ||
    !Number.isInteger(session?.generation) ||
    activeGeneration <= session.generation
  ) {
    return refuse('api-generation', 'verified active generation is absent or not newer than the baseline');
  }
  const next = { ...session, generation: activeGeneration };
  try {
    persistSession(next);
  } catch {
    return refuse('api-session', 'active generation was not persisted to the session');
  }
  const activated = activateApiRecord(api, record);
  return activated.ok ? { ...activated, session: next } : activated;
}

// ---- observation -------------------------------------------------------------------

/** Actual Namespace UID read; null when absent/malformed (never guessed). */
export function readApiNamespaceObject({ namespace, run }) {
  try {
    const r = run(['--context', DEV_CLUSTER, 'get', 'namespace', namespace, '-o', 'json']);
    if (r?.status !== 0) return null;
    const m = JSON.parse(String(r.stdout ?? ''))?.metadata;
    return m && typeof m.name === 'string' && m.name && typeof m.uid === 'string' && m.uid ? { name: m.name, uid: m.uid } : null;
  } catch {
    return null;
  }
}

/** Read-only live observation: Deployment, ReplicaSets, Pods and Services of the role. */
export function collectApiObservation({ namespace, run }) {
  const get = (args) => {
    const r = run(['--context', DEV_CLUSTER, '-n', namespace, 'get', ...args, '-o', 'json']);
    if (r?.status !== 0) return null;
    try {
      return JSON.parse(String(r.stdout ?? ''));
    } catch {
      return null;
    }
  };
  const deployments = get(['deployments']);
  const replicaSets = get(['replicasets', '-l', `app=${API_DEPLOYMENT}`]);
  const pods = get(['pods', '-l', `app=${API_DEPLOYMENT}`]);
  const services = get(['services']);
  if (!deployments || !replicaSets || !pods || !services) return { ok: false };
  return {
    ok: true,
    namespaceObject: readApiNamespaceObject({ namespace, run }),
    deployment: (deployments.items ?? []).find((d) => d.metadata?.name === API_DEPLOYMENT) ?? null,
    replicaSets: replicaSets.items ?? [],
    pods: pods.items ?? [],
    services: services.items ?? [],
  };
}

// ---- authored-vs-observed comparison (same rules as the Worker classifier) -----------

const SERVER_DEFAULT_KEYS = new Set([
  'creationTimestamp', 'dnsPolicy', 'restartPolicy', 'schedulerName', 'serviceAccount', 'serviceAccountName',
  'terminationGracePeriodSeconds', 'terminationMessagePath', 'terminationMessagePolicy', 'imagePullPolicy',
  'revisionHistoryLimit', 'progressDeadlineSeconds', 'nodeName', 'priority', 'preemptionPolicy',
  'protocol', 'scheme', 'successThreshold', 'apiVersion',
]);
const isEmptyObject = (v) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0;
const CONTROLLER_LABEL = (k) => k === 'pod-template-hash' || k === 'app.kubernetes.io/managed-by' || k.startsWith('tilt.dev/') || k.startsWith('tilt-');
const SA_MOUNT = '/var/run/secrets/kubernetes.io/serviceaccount';

function tolerated(key, value) {
  if (SERVER_DEFAULT_KEYS.has(key)) return true;
  if (key === 'securityContext') return isEmptyObject(value);
  if (key === 'tolerations') return Array.isArray(value) && value.every((t) => String(t?.key ?? '').startsWith('node.kubernetes.io/'));
  if (key === 'volumes') {
    return Array.isArray(value) && value.every((v) => /^kube-api-access-/.test(String(v?.name ?? '')) && Object.keys(v).sort().join() === 'name,projected');
  }
  if (key === 'volumeMounts') {
    return Array.isArray(value) && value.every((m) => m?.mountPath === SA_MOUNT && /^kube-api-access-/.test(String(m?.name ?? '')));
  }
  return false;
}

function compareAuthored(a, o, path, out) {
  if (Array.isArray(a)) {
    if (!Array.isArray(o) || o.length !== a.length) {
      out.push(path);
      return;
    }
    a.forEach((item, i) => compareAuthored(item, o[i], `${path}[${i}]`, out));
    return;
  }
  if (a && typeof a === 'object') {
    if (!o || typeof o !== 'object' || Array.isArray(o)) {
      out.push(path);
      return;
    }
    for (const k of Object.keys(a)) {
      if (!(k in o)) out.push(`${path}.${k}`);
      else compareAuthored(a[k], o[k], `${path}.${k}`, out);
    }
    for (const k of Object.keys(o)) if (!(k in a) && !tolerated(k, o[k])) out.push(`${path}.${k}`);
    return;
  }
  if (a !== o) out.push(path);
}

function compareLabels(a, o, path, out) {
  const authored = a ?? {};
  const observed = o ?? {};
  for (const [k, v] of Object.entries(authored)) if (observed[k] !== v) out.push(`${path}.${k}`);
  for (const k of Object.keys(observed)) if (!(k in authored) && !CONTROLLER_LABEL(k)) out.push(`${path}.${k}`);
}

function deploymentDrift(manifest, d) {
  const out = [];
  const m = manifest?.metadata ?? {};
  if (d.metadata?.name !== m.name) out.push('metadata.name');
  if (d.metadata?.namespace !== undefined && d.metadata.namespace !== m.namespace) out.push('metadata.namespace');
  compareLabels(m.labels, d.metadata?.labels, 'metadata.labels', out);
  const ms = manifest?.spec ?? {};
  const ds = d.spec ?? {};
  for (const k of Object.keys(ms)) {
    if (k === 'template') continue;
    if (!(k in ds)) out.push(`spec.${k}`);
    else compareAuthored(ms[k], ds[k], `spec.${k}`, out);
  }
  for (const k of Object.keys(ds)) if (k !== 'template' && !(k in ms) && !tolerated(k, ds[k])) out.push(`spec.${k}`);
  compareLabels(ms.template?.metadata?.labels, ds.template?.metadata?.labels, 'spec.template.metadata.labels', out);
  compareAuthored(ms.template?.spec, ds.template?.spec, 'spec.template.spec', out);
  return out;
}

function podTemplateDrift(manifest, labels, spec) {
  const out = [];
  compareLabels(manifest?.spec?.template?.metadata?.labels, labels, 'labels', out);
  compareAuthored(manifest?.spec?.template?.spec, spec, 'spec', out);
  return out;
}

const ownedBy = (o, kind, uid) => (o?.metadata?.ownerReferences ?? []).some((r) => r.kind === kind && r.uid === uid && r.controller === true);
const envOf = (c, name) => (c?.env ?? []).find((e) => e.name === name)?.value;

/**
 * Approved template (independent of the frozen manifest): one `api-foundation`
 * container with the admitted ref, loopback-free exec probes (`node probe.js <kind>`,
 * no httpGet/tcpSocket/grpc), no container ports, no host namespaces/ports,
 * and the exact namespace identity env. There is no Worker bundle field.
 */
function approvedTemplateDrift(spec, binding, namespace, namespaceId) {
  const cs = spec?.containers ?? [];
  const c = cs[0];
  if (cs.length !== 1 || c?.name !== API_CONTAINER) return true;
  if (c.image !== binding.ref) return true;
  if (envOf(c, 'OFFSCREEN_API_FOUNDATION_NAMESPACE_ID') !== namespaceId || envOf(c, 'OFFSCREEN_API_FOUNDATION_NAMESPACE') !== namespace) return true;
  if (spec.hostNetwork === true || spec.hostPID === true || spec.hostIPC === true) return true;
  if ((c.ports ?? []).length > 0) return true;
  for (const [key, kind] of [['startupProbe', 'startup'], ['readinessProbe', 'ready'], ['livenessProbe', 'live']]) {
    const p = c[key];
    const cmd = p?.exec?.command;
    if (
      !p ||
      p.httpGet || p.tcpSocket || p.grpc ||
      !Array.isArray(cmd) ||
      cmd.length !== 3 ||
      cmd[0] !== 'node' ||
      cmd[1] !== API_PROBE_SCRIPT ||
      cmd[2] !== kind
    ) {
      return true;
    }
  }
  return false;
}

function exposes(service) {
  const sel = service?.spec?.selector ?? {};
  return service?.metadata?.name === API_DEPLOYMENT || sel.app === API_DEPLOYMENT;
}

// ---- classification ----------------------------------------------------------------

/**
 * Classify the optional API role independently of the Worker. state:
 * not-selected | parked | parked-violation | custody-pending | ready | pending |
 * stale | mismatch | unknown. `ok` is true only for a verified parked role or a
 * required ready role; unknown observation is never treated as absent.
 *
 * `ownership` is the DER01 same-incarnation observation (observeV2SessionOwnership
 * result); an active/pending required role is ready only when it is `active` with a
 * non-null incarnation (unobserved/unknown => unknown, conflict/other => mismatch).
 * Journal continuity is NOT part of runtime identity; see `buildApiStatus`.
 */
export function classifyApiFoundation({ record, observation, namespace, session, imageProof, manifest, ownership }) {
  if (record === undefined || record === null) return { state: 'not-selected', required: false, ok: true, reasons: [] };
  let rec;
  try {
    rec = validateApiFoundationRecord(record);
  } catch {
    return { state: 'mismatch', required: false, ok: false, reasons: ['record-invalid'] };
  }
  const out = (state, required, reasons, extra = {}) => ({ state, required, ok: state === 'parked' || (required && state === 'ready'), reasons, ...extra });
  if (rec.phase === 'parked') {
    if (observation?.ok !== true) return out('unknown', false, ['observation-failed']);
    const d = observation.deployment;
    const reasons = [];
    if (!d) reasons.push('deployment-missing');
    else if (d.metadata?.uid !== rec.deploymentUid) reasons.push('uid-mismatch');
    else if (d.spec?.replicas !== 0) reasons.push('not-zero');
    if ((observation.pods ?? []).length > 0) reasons.push('pods-remain');
    return reasons.length ? out('parked-violation', false, reasons) : out('parked', false, []);
  }
  if (rec.phase !== 'active' && rec.phase !== 'activation-pending') return out('custody-pending', false, [`phase-${rec.phase}`]);
  if (observation?.ok !== true) return out('unknown', true, ['observation-failed']);
  if (!manifest || typeof manifest !== 'object') return out('unknown', true, ['manifest-unavailable']);
  const ns = observation.namespaceObject;
  if (!ns || typeof ns.name !== 'string' || typeof ns.uid !== 'string' || ns.uid.length === 0) {
    return out('unknown', true, ['namespace-unavailable']);
  }
  if (!Array.isArray(observation.services)) return out('unknown', true, ['exposure-unobserved']);
  if (!ownership || ownership.state === 'unknown') return out('unknown', true, [`process-${ownership?.reason ?? 'unobserved'}`]);
  const d = observation.deployment;
  if (!d) return out('mismatch', true, ['deployment-missing']);
  const mismatch = [];
  const stale = [];
  const pending = [];
  const desired = rec.desiredReplicas;
  const binding = rec.binding;
  if (ownership.state !== 'active' || !ownership.incarnation) mismatch.push(`process-${ownership.reason ?? ownership.state}`);
  if (d.metadata?.uid !== rec.deploymentUid) mismatch.push('uid-mismatch');
  if (ns.name !== namespace || ns.uid !== rec.namespaceUid) mismatch.push('namespace-uid-mismatch');
  if (d.metadata?.namespace !== undefined && d.metadata.namespace !== namespace) mismatch.push('namespace-mismatch');
  if (imageProof === undefined || imageProof === null) pending.push('image-proof-missing');
  else if (!imageProofMatchesBinding(imageProof, binding)) mismatch.push('image-proof-mismatch');
  if ((observation.services ?? []).some(exposes)) mismatch.push('exposure-service');
  const gen = d.metadata?.generation;
  // session.generation is the zero-replica BASELINE while activation-pending and the
  // exact verified ACTIVE generation once the record is active.
  const baseline = session?.generation;
  if (!Number.isInteger(baseline) || baseline < 1) mismatch.push('session-generation-invalid');
  else if (!Number.isInteger(gen) || gen < baseline) mismatch.push('generation-mismatch');
  else if (rec.phase === 'active' && gen !== baseline) mismatch.push('generation-mismatch');
  else if (rec.phase === 'activation-pending' && gen === baseline) pending.push('generation-not-advanced');
  else if (d.status?.observedGeneration !== gen) pending.push('generation-pending');
  if (d.spec?.replicas !== desired) mismatch.push('desired-mismatch');
  const st = d.status ?? {};
  for (const k of ['replicas', 'updatedReplicas', 'readyReplicas', 'availableReplicas']) {
    const n = st[k] ?? 0;
    if (n > desired) mismatch.push('extra-replica');
    else if (n !== desired) pending.push(`${k}-pending`);
  }
  if ((st.unavailableReplicas ?? 0) > 0) pending.push('unavailable-replicas');
  if (approvedTemplateDrift(d.spec?.template?.spec, binding, namespace, rec.temporalNamespaceId)) stale.push('template-drift');
  if (deploymentDrift(manifest, d).length > 0) stale.push('manifest-drift');
  const revision = d.metadata?.annotations?.['deployment.kubernetes.io/revision'];
  const owned = (observation.replicaSets ?? []).filter((rs) => ownedBy(rs, 'Deployment', d.metadata?.uid));
  const current = owned.filter((rs) => rs.metadata?.annotations?.['deployment.kubernetes.io/revision'] === revision);
  const rs = current.length === 1 ? current[0] : null;
  if (!rs) mismatch.push('replicaset-missing');
  else {
    if (rs.spec?.replicas !== desired || podTemplateDrift(manifest, rs.spec?.template?.metadata?.labels, rs.spec?.template?.spec).length > 0) {
      stale.push('replicaset-drift');
    }
    if (approvedTemplateDrift(rs.spec?.template?.spec, binding, namespace, rec.temporalNamespaceId)) stale.push('replicaset-drift');
  }
  if (owned.some((o) => o !== rs && ((o.spec?.replicas ?? 0) > 0 || (o.status?.replicas ?? 0) > 0))) pending.push('old-replicaset-active');
  const pods = observation.pods ?? [];
  const live = pods.filter((p) => !p.metadata?.deletionTimestamp);
  if (pods.length !== live.length) pending.push('terminating-pods');
  const mine = rs ? live.filter((p) => ownedBy(p, 'ReplicaSet', rs.metadata?.uid)) : [];
  if (live.length !== mine.length) mismatch.push('foreign-pods');
  if (mine.length > desired) mismatch.push('extra-pods');
  else if (mine.length < desired) pending.push('pods-missing');
  const podIdentities = [];
  const podUids = [];
  const uids = new Set();
  for (const p of mine) {
    const uid = p.metadata?.uid;
    if (!isCanonicalUuid(uid) || uids.has(uid)) mismatch.push('pod-uid-invalid');
    uids.add(uid);
    podUids.push(uid);
    if (approvedTemplateDrift(p.spec, binding, namespace, rec.temporalNamespaceId) || podTemplateDrift(manifest, p.metadata?.labels, p.spec).length > 0) {
      stale.push('pod-drift');
    }
    const named = (p.status?.containerStatuses ?? []).filter((c) => c?.name === API_CONTAINER);
    const node = p.spec?.nodeName ?? '';
    const admitted = Object.hasOwn(binding.nodes, node) ? nodeTuple(binding.nodes[node]) : null;
    if (!admitted) mismatch.push('node-not-admitted');
    const cstat = named.length === 1 ? named[0] : null;
    if (named.length > 1) stale.push('container-identity');
    else if (!cstat) {
      if (rec.phase === 'activation-pending') pending.push('container-status-pending');
      else stale.push('image-identity');
    } else {
      const imageSha = String(cstat.imageID ?? '').match(IMAGE_ID_DIGEST)?.[1] ?? null;
      if (
        canonicalImage(cstat.image) !== binding.ref ||
        !imageSha ||
        !admitted ||
        ![admitted.targetDigest, admitted.manifestDigest, admitted.configId].includes(imageSha)
      ) {
        stale.push('image-identity');
      }
      if (typeof cstat.containerID !== 'string' || cstat.containerID.length === 0 || !Number.isInteger(cstat.restartCount) || cstat.restartCount < 0) {
        stale.push('container-identity');
      }
      podIdentities.push({ uid, name: p.metadata?.name, node, containerId: cstat.containerID, restartCount: cstat.restartCount });
    }
    const ready = (p.status?.conditions ?? []).some((c) => c.type === 'Ready' && c.status === 'True');
    if (p.status?.phase !== 'Running' || !ready || cstat?.ready !== true) pending.push('pod-not-ready');
  }
  const uniq = (a) => [...new Set(a)];
  const extra = { podUids, podIdentities, generation: Number.isInteger(gen) ? gen : null, incarnation: ownership.incarnation ?? null };
  if (mismatch.length) return out('mismatch', true, uniq([...mismatch, ...stale, ...pending]), extra);
  if (stale.length) return out('stale', true, uniq([...stale, ...pending]), extra);
  if (pending.length) return out('pending', true, uniq(pending), extra);
  return out('ready', true, [], extra);
}

/**
 * Status view reporting continuity SEPARATELY from runtime identity. `ready` is
 * true only for a required, runtime-ready API with a valid (possibly unresolved)
 * exact-bound journal. An invalid journal is never ready even when the runtime is
 * healthy; unknown continuity is not ready and is not reported as corruption.
 * A verified parked role is reported as ok but never required Ready.
 */
export function buildApiStatus({ runtime, continuity }) {
  const journal = continuity ?? { state: 'unknown', unresolved: false, newMissionsAllowed: false, reasons: ['journal-unobserved'] };
  const runtimeReady = runtime.state === 'ready' && runtime.required === true;
  const required = runtime.required === true;
  const ready = runtimeReady && journal.state === 'valid';
  const ok = required ? ready : runtime.ok === true && (runtime.state === 'not-selected' || journal.state === 'valid' || runtime.state === 'parked');
  return {
    runtime,
    continuity: journal,
    required,
    ready,
    ok,
    reasons: [...runtime.reasons, ...(required && journal.state !== 'valid' ? [`journal-${journal.state}`] : [])],
  };
}

export function formatApiFoundationStatusLine(s) {
  const r = s.runtime ?? s;
  const j = s.continuity ? `; journal ${s.continuity.state}${s.continuity.unresolved ? ' (unresolved: read-only reconciliation only)' : ''}` : '';
  return `api-foundation ${r.state}${r.required ? ' (required)' : ' (not required)'}${r.reasons.length ? `: ${r.reasons.join(',')}` : ''}${j}`;
}

/**
 * Startup/status convenience: observe once, classify structurally with the proof
 * unavailable, and obtain the fresh image proof only when it is the SOLE open
 * item (then reclassify the same observation). Always verifies continuity for a
 * selected role (even a parked one with no unresolved missions) and returns the
 * separated status. `continuityDeps` carry the held-or-try-acquired slot lock.
 */
export function evaluateApiReadiness({ record, namespace, run, session, manifest, verifyImage, ownership, continuityDeps, slotId }) {
  const observation = collectApiObservation({ namespace, run });
  const args = { record, manifest, namespace, session, observation, ownership };
  const first = classifyApiFoundation({ ...args, imageProof: null });
  const soleProof = first.state === 'pending' && first.reasons.length === 1 && first.reasons[0] === 'image-proof-missing';
  const runtime = soleProof ? classifyApiFoundation({ ...args, imageProof: obtainApiImageProof(verifyImage, record?.binding) }) : first;
  const continuity =
    record && continuityDeps ? verifyApiContinuity({ deps: continuityDeps, record, slotId }) : record ? undefined : { state: 'valid', unresolved: false, newMissionsAllowed: false, reasons: [], checkpoint: null };
  return buildApiStatus({ runtime, continuity });
}
