/**
 * Optional agent-worker handoff and observation (WR-E1-05 T04).
 * Nothing here runs unless an optional selection or retained record exists.
 * Contracts: EXECUTION sections 1 and 4.
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import {
  isCanonicalUuid,
  validateAgentWorkerRecord,
} from '../domain/dev-agent-worker.mjs';
import { readAgentWorkerRecord } from '../domain/dev-worktree-registry.mjs';
import { AGENT_TILT_ENV } from '../rendering/dev-slot-app-graph.mjs';
import { resolveRuntimePlatformConfig, verifyAdmittedAgentImage } from '../../../../infra/images/distribution/kind-image-loader.mjs';
import { AGENT_DEPLOYMENT, assessAgentCapacity } from './dev-agent-startup.mjs';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const refuse = (id, detail) => ({ ok: false, id, detail });
const canonicalImage = (s) => String(s ?? '').replace(/^docker\.io\/library\//, '');
const AGENT_CONTAINER = 'agent-worker';
const DIGEST_RE = /^sha256:[a-f0-9]{64}$/;
const IMAGE_ID_DIGEST = /(?:^|@)(sha256:[a-f0-9]{64})$/;

/** Production fresh-proof seam (DER-E1-02): read-only loader verification. */
export const defaultVerifyAgentImage = verifyAdmittedAgentImage;

/**
 * Production runtime-digest resolution seam: read-only, hash-verified platform
 * configuration of an observed digest on the Pod's actual dev node, or null.
 */
export const defaultResolveRuntimeConfig = ({ node, digest }) =>
  resolveRuntimePlatformConfig({ profileId: 'dev', node, digest });

/** Fresh proof or null: any verifier exception is a missing proof, never a guess. */
export function obtainAgentImageProof(verifyImage, binding) {
  try {
    const proof = (verifyImage ?? defaultVerifyAgentImage)(binding);
    return proof && typeof proof === 'object' ? proof : null;
  } catch {
    return null;
  }
}

const nodeTuple = (n) =>
  n && typeof n === 'object' && DIGEST_RE.test(n.targetDigest ?? '') && DIGEST_RE.test(n.manifestDigest ?? '') && DIGEST_RE.test(n.configId ?? '')
    ? n
    : null;

/** Structural scalar equality of a fresh proof against the durable binding. */
export function imageProofMatchesBinding(proof, binding) {
  if (!proof || !binding || typeof proof !== 'object') return false;
  if (proof.ref !== binding.ref || proof.fingerprint !== binding.fingerprint || proof.digest !== binding.digest) return false;
  const a = proof.nodes;
  const b = binding.nodes;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return false;
  const an = Object.keys(a).sort();
  const bn = Object.keys(b).sort();
  if (an.length === 0 || an.length !== bn.length || an.some((k, i) => k !== bn[i])) return false;
  return bn.every((k) => {
    const x = nodeTuple(a[k]);
    const y = nodeTuple(b[k]);
    return x && y && x.targetDigest === y.targetDigest && x.manifestDigest === y.manifestDigest && x.configId === y.configId;
  });
}

/** Remove every optional Tilt field, then add the exact owner binding if any. */
export function buildAgentTiltEnv(baseEnv, handoff) {
  const env = { ...baseEnv };
  for (const key of Object.values(AGENT_TILT_ENV)) delete env[key];
  if (!handoff) return env;
  env[AGENT_TILT_ENV.binding] = JSON.stringify(handoff.tiltBinding);
  env[AGENT_TILT_ENV.manifest] = handoff.manifestPath;
  env[AGENT_TILT_ENV.manifestSha256] = handoff.manifestSha256;
  return env;
}

/** Owner-private, mode 0600 manifest file; bytes re-read and hash verified. */
export function writeFrozenAgentManifest({ sessionRoot, slotId, manifest }) {
  if (sha256(manifest.json) !== manifest.sha256) throw new Error('manifest hash differs from its bytes');
  const dir = join(sessionRoot, 'agent-worker');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${slotId}.json`);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, manifest.json, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
  if (sha256(readFileSync(path, 'utf8')) !== manifest.sha256) throw new Error('manifest readback mismatch');
  return path;
}

function zeroGeneration(obs, record, slotId, namespace) {
  const d = obs?.deployment;
  const l = d?.metadata?.labels ?? {};
  const ok =
    obs?.ok === true &&
    d?.metadata?.name === AGENT_DEPLOYMENT &&
    d.metadata.uid === record.deploymentUid &&
    (d.metadata.namespace === undefined || d.metadata.namespace === namespace) &&
    l['offscreen.dev/slot'] === slotId &&
    d.spec?.replicas === 0 &&
    Array.isArray(obs.pods) &&
    obs.pods.length === 0 &&
    Number.isInteger(d.metadata.generation) &&
    d.metadata.generation >= 1;
  return ok ? d.metadata.generation : null;
}

/**
 * Immediately before spawning Tilt: re-read custody under the held slot lock,
 * recheck capacity, verify the retained zero Deployment, write the frozen
 * manifest, then perform the strict namespace refresh last. Failure never
 * spawns and never changes the activation-pending record.
 */
export async function prepareAgentHandoff(input) {
  const { agent, result, slotId, namespace, registryRoot, sessionRoot } = input;
  if (agent.lockHeld() !== true) return refuse('agent-worker-lock', 'slot operation lock is not held');
  let record;
  try {
    record = validateAgentWorkerRecord((input.readRecord ?? readAgentWorkerRecord)(registryRoot, slotId));
  } catch {
    return refuse('agent-worker-custody', 'durable agent-worker record is unreadable or invalid');
  }
  if (
    record.phase !== 'activation-pending' ||
    JSON.stringify(record) !== JSON.stringify(result.record) ||
    record.manifestSha256 !== result.manifest.sha256 ||
    sha256(result.manifest.json) !== record.manifestSha256 ||
    record.deploymentUid !== result.deploymentUid ||
    !isCanonicalUuid(record.deploymentUid)
  ) {
    return refuse('agent-worker-custody', 'durable record is not the exact activation-pending record');
  }
  let mem;
  let other;
  let cluster;
  try {
    [mem, other, cluster] = [await agent.readMemAvailableKib(), await agent.readOtherReservedMiB(), await agent.observeCluster()];
  } catch {
    return refuse('capacity-unknown', 'capacity observation failed before handoff');
  }
  const capacity = assessAgentCapacity({
    memAvailableKib: mem,
    otherReservedMiB: other,
    replicas: record.desiredReplicas,
    memoryProfile: record.memoryProfile,
    cluster,
  });
  if (!capacity.ok) return refuse(capacity.id, capacity.detail);
  let obs;
  try {
    obs = await agent.observeOptional(namespace);
  } catch {
    obs = { ok: false };
  }
  const generation = zeroGeneration(obs, record, slotId, namespace);
  if (generation === null) return refuse('agent-worker-retained', 'agent-worker Deployment is not the exact UID at zero');
  let manifestPath;
  try {
    manifestPath = writeFrozenAgentManifest({ sessionRoot, slotId, manifest: result.manifest });
  } catch {
    return refuse('agent-manifest', 'frozen manifest could not be written owner-private');
  }
  let seen;
  try {
    seen = await agent.observeNamespace(namespace, record.temporalNamespaceId);
  } catch {
    seen = { ok: false, reason: 'observation-failed' };
  }
  if (seen?.ok !== true || seen.namespace !== namespace || seen.id !== record.temporalNamespaceId) {
    return refuse('agent-namespace', `pre-handoff strict namespace observation failed: ${seen?.reason ?? 'observation-failed'}`);
  }
  if (agent.lockHeld() !== true) return refuse('agent-worker-lock', 'slot operation lock was lost');
  return {
    ok: true,
    record,
    generation,
    manifestPath,
    manifestDocument: JSON.parse(result.manifest.json),
    manifestSha256: record.manifestSha256,
    tiltBinding: {
      bundleSha256: record.binding.bundleSha256,
      deploymentUid: record.deploymentUid,
      memoryProfile: record.memoryProfile,
      namespace,
      namespaceId: record.temporalNamespaceId,
      namespaceUid: record.namespaceUid,
      ref: record.binding.ref,
      replicas: record.desiredReplicas,
      slotId,
    },
    session: {
      binding: record.binding,
      deploymentUid: record.deploymentUid,
      desiredReplicas: record.desiredReplicas,
      generation,
      memoryProfile: record.memoryProfile,
    },
  };
}

/** Record becomes active only after current exact readiness. */
export function activateAgentRecord(agent, record) {
  try {
    agent.cas({ expected: record, next: { ...record, phase: 'active' } });
    return { ok: true, record: { ...record, phase: 'active' } };
  } catch {
    return refuse('agent-journal', 'active phase was not persisted');
  }
}

/**
 * Persist the verified ACTIVE generation into the session, then (and only
 * then) move the durable record to active. The caller holds the slot lock and
 * passes a classification that was `ready` under the pending baseline. The
 * session generation is the pre-activation baseline until this succeeds.
 * Failure of either step never reports activation; the record stays pending
 * (or the CAS refusal is returned) for the existing park custody.
 */
export function completeAgentActivation({ agent, record, session, activeGeneration, persistSession }) {
  if (record?.phase !== 'activation-pending') return refuse('agent-journal', 'record is not activation-pending');
  if (
    !Number.isInteger(activeGeneration) ||
    activeGeneration < 1 ||
    !Number.isInteger(session?.generation) ||
    activeGeneration <= session.generation
  ) {
    return refuse('agent-generation', 'verified active generation is absent or not newer than the baseline');
  }
  const next = { ...session, generation: activeGeneration };
  try {
    persistSession(next);
  } catch {
    return refuse('agent-session', 'active generation was not persisted to the session');
  }
  const activated = activateAgentRecord(agent, record);
  return activated.ok ? { ...activated, session: next } : activated;
}

/** Read the owner-private frozen manifest; null unless its bytes match the record hash. */
export function loadFrozenAgentManifest({ sessionRoot, slotId, record }) {
  try {
    const text = readFileSync(join(sessionRoot, 'agent-worker', `${slotId}.json`), 'utf8');
    if (!record?.manifestSha256 || sha256(text) !== record.manifestSha256) return null;
    const doc = JSON.parse(text);
    return doc?.kind === 'Deployment' && doc.metadata?.name === AGENT_DEPLOYMENT ? doc : null;
  } catch {
    return null;
  }
}

// ---- observation ---------------------------------------------------------

/**
 * Fresh runtime-digest evidence for each exact observed named Worker container,
 * bound to Pod UID, node, container ID, restart count and observed image digest.
 * Identical node/digest reads are shared within this one observation only. A
 * resolver failure or non-digest answer yields no evidence (never a guess).
 */
function collectRuntimeImageEvidence(pods, resolve) {
  const reads = new Map();
  const evidence = [];
  for (const p of pods) {
    const named = (p?.status?.containerStatuses ?? []).filter((c) => c?.name === AGENT_CONTAINER);
    const c = named.length === 1 ? named[0] : null;
    const digest = String(c?.imageID ?? '').match(IMAGE_ID_DIGEST)?.[1] ?? null;
    const node = p?.spec?.nodeName;
    if (
      !c || !digest || typeof node !== 'string' || node.length === 0 || !isCanonicalUuid(p?.metadata?.uid) ||
      typeof c.containerID !== 'string' || c.containerID.length === 0 || !Number.isInteger(c.restartCount) || c.restartCount < 0
    ) {
      continue;
    }
    const key = `${node}\0${digest}`;
    if (!reads.has(key)) {
      let config = null;
      try {
        config = resolve({ node, digest });
      } catch {
        config = null;
      }
      reads.set(key, typeof config === 'string' && DIGEST_RE.test(config) ? config : null);
    }
    const platformConfig = reads.get(key);
    if (platformConfig) {
      evidence.push({ podUid: p.metadata.uid, node, containerId: c.containerID, restartCount: c.restartCount, observedDigest: digest, platformConfig });
    }
  }
  return evidence;
}

/** Read-only live observation: Deployment, ReplicaSets and Pods of the role. */
export function collectAgentWorkerObservation({ namespace, run, resolveRuntimeConfig = defaultResolveRuntimeConfig }) {
  const get = (args) => {
    const r = run(['--context', 'kind-offscreen-dev', '-n', namespace, 'get', ...args, '-o', 'json']);
    if (r?.status !== 0) return null;
    try {
      return JSON.parse(String(r.stdout ?? ''));
    } catch {
      return null;
    }
  };
  const deployments = get(['deployments']);
  const replicaSets = get(['replicasets', '-l', `app=${AGENT_DEPLOYMENT}`]);
  const pods = get(['pods', '-l', `app=${AGENT_DEPLOYMENT}`]);
  if (!deployments || !replicaSets || !pods) return { ok: false };
  // Exact Namespace read (no -n, no mutation). Missing or malformed stays null;
  // the active classifier and exec refuse a null Namespace identity.
  let namespaceObject = null;
  try {
    const r = run(['--context', 'kind-offscreen-dev', 'get', 'namespace', namespace, '-o', 'json']);
    if (r?.status === 0) {
      const doc = JSON.parse(String(r.stdout ?? ''));
      const m = doc?.metadata;
      if (m && typeof m.name === 'string' && m.name.length > 0 && typeof m.uid === 'string' && m.uid.length > 0) {
        namespaceObject = { name: m.name, uid: m.uid };
      }
    }
  } catch {
    namespaceObject = null;
  }
  return {
    ok: true,
    namespaceObject,
    deployment: (deployments.items ?? []).find((d) => d.metadata?.name === AGENT_DEPLOYMENT) ?? null,
    replicaSets: replicaSets.items ?? [],
    pods: pods.items ?? [],
    runtimeImageEvidence: collectRuntimeImageEvidence(pods.items ?? [], resolveRuntimeConfig),
  };
}

/**
 * A reported digest different from the admitted tuple is acceptable only with
 * exactly one observation evidence entry bound to this Pod, node, container,
 * restart count and digest whose resolved platform config is the admitted node
 * config. Anything absent, malformed, duplicated or different is not identity.
 */
function runtimeEvidenceEquivalent(observation, uid, node, cstat, imageSha, admitted) {
  const list = observation?.runtimeImageEvidence;
  if (!Array.isArray(list) || !admitted) return false;
  const bound = list.filter((e) => e && e.podUid === uid);
  if (bound.length !== 1) return false;
  const e = bound[0];
  return (
    e.node === node &&
    e.containerId === cstat.containerID &&
    e.restartCount === cstat.restartCount &&
    e.observedDigest === imageSha &&
    DIGEST_RE.test(e.platformConfig ?? '') &&
    e.platformConfig === admitted.configId
  );
}

const envOf = (c, name) => (c?.env ?? []).find((e) => e.name === name)?.value;
function templateDrift(spec, binding, namespace, namespaceId) {
  const cs = spec?.containers ?? [];
  const c = cs[0];
  return (
    cs.length !== 1 ||
    c.image !== binding.ref ||
    envOf(c, 'OFFSCREEN_AGENT_NAMESPACE_ID') !== namespaceId ||
    envOf(c, 'OFFSCREEN_AGENT_BUNDLE_SHA256') !== binding.bundleSha256 ||
    envOf(c, 'OFFSCREEN_AGENT_NAMESPACE') !== namespace
  );
}

// ---- authored-vs-observed comparison ---------------------------------------
// Every authored field must be present and equal. An observed field the manifest
// did not author is tolerated only when it is a known server default or
// controller-managed field below. Anything else is material drift.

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
  if (key === 'tolerations') {
    return Array.isArray(value) && value.every((t) => String(t?.key ?? '').startsWith('node.kubernetes.io/'));
  }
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

/** Deployment object vs the frozen manifest document. Returns drifting paths. */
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

/** Pod (or ReplicaSet template) against the manifest's pod template. */
function podTemplateDrift(manifest, labels, spec) {
  const out = [];
  compareLabels(manifest?.spec?.template?.metadata?.labels, labels, 'labels', out);
  compareAuthored(manifest?.spec?.template?.spec, spec, 'spec', out);
  return out;
}
const owner = (o, kind, uid) => (o?.metadata?.ownerReferences ?? []).some((r) => r.kind === kind && r.uid === uid && r.controller === true);

/**
 * Classify the optional role. Never part of the six-role readiness.
 * state: not-selected | parked | parked-violation | custody-pending | ready |
 * pending | stale | mismatch | unknown. ok is false for anything an operator
 * must act on; parked at zero is ok and never required Ready.
 */
export function classifyAgentWorker({ record, observation, namespace, session, imageProof, manifest }) {
  if (record === undefined || record === null) return { state: 'not-selected', required: false, ok: true, reasons: [] };
  let rec;
  try {
    rec = validateAgentWorkerRecord(record);
  } catch {
    return { state: 'mismatch', required: false, ok: false, reasons: ['record-invalid'] };
  }
  const out = (state, required, reasons, extra = {}) => ({ state, required, ok: state === 'parked' || (required && state === 'ready'), reasons, ...extra });
  if (rec.phase === 'parked') {
    const d = observation?.deployment;
    if (observation?.ok !== true) return out('parked-violation', false, ['observation-failed']);
    const reasons = [];
    if (!d || d.metadata?.uid !== rec.deploymentUid) reasons.push('uid-mismatch');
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
  const d = observation.deployment;
  if (!d) return out('mismatch', true, ['deployment-missing']);
  const mismatch = [];
  const stale = [];
  const pending = [];
  const desired = rec.desiredReplicas;
  const binding = rec.binding;
  if (d.metadata?.uid !== rec.deploymentUid) mismatch.push('uid-mismatch');
  if (ns.name !== namespace || ns.uid !== rec.namespaceUid) mismatch.push('namespace-uid-mismatch');
  // Fresh proof is a pure input: absent is pending (never ready), different is mismatch.
  if (imageProof === undefined || imageProof === null) pending.push('image-proof-missing');
  else if (!imageProofMatchesBinding(imageProof, binding)) mismatch.push('image-proof-mismatch');
  if (d.metadata?.namespace !== undefined && d.metadata.namespace !== namespace) mismatch.push('namespace-mismatch');
  const gen = d.metadata?.generation;
  // session.generation is the zero-replica BASELINE while activation-pending and
  // the exact verified ACTIVE generation once the record is active.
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
  if (templateDrift(d.spec?.template?.spec, binding, namespace, rec.temporalNamespaceId)) stale.push('template-drift');
  if (deploymentDrift(manifest, d).length > 0) stale.push('manifest-drift');
  const revision = d.metadata?.annotations?.['deployment.kubernetes.io/revision'];
  const owned = (observation.replicaSets ?? []).filter((rs) => owner(rs, 'Deployment', d.metadata?.uid));
  const current = owned.filter((rs) => rs.metadata?.annotations?.['deployment.kubernetes.io/revision'] === revision);
  const rs = current.length === 1 ? current[0] : null;
  if (!rs) mismatch.push('replicaset-missing');
  else if (
    rs.spec?.replicas !== desired ||
    podTemplateDrift(manifest, rs.spec?.template?.metadata?.labels, rs.spec?.template?.spec).length > 0
  ) {
    stale.push('replicaset-drift');
  }
  const pods = observation.pods ?? [];
  const live = pods.filter((p) => !p.metadata?.deletionTimestamp);
  if (pods.length !== live.length) pending.push('terminating-pods');
  const mine = rs ? live.filter((p) => owner(p, 'ReplicaSet', rs.metadata?.uid)) : [];
  if (live.length !== mine.length) mismatch.push('foreign-pods');
  if (mine.length > desired) mismatch.push('extra-pods');
  else if (mine.length < desired) pending.push('pods-missing');
  const podIdentities = [];
  const uids = new Set();
  const podUids = [];
  for (const p of mine) {
    const uid = p.metadata?.uid;
    if (!isCanonicalUuid(uid) || uids.has(uid)) mismatch.push('pod-uid-invalid');
    uids.add(uid);
    podUids.push(uid);
    if (
      templateDrift(p.spec, binding, namespace, rec.temporalNamespaceId) ||
      podTemplateDrift(manifest, p.metadata?.labels, p.spec).length > 0
    ) {
      stale.push('pod-drift');
    }
    const named = (p.status?.containerStatuses ?? []).filter((c) => c?.name === AGENT_CONTAINER);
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
        (![admitted.targetDigest, admitted.manifestDigest, admitted.configId].includes(imageSha) &&
          !runtimeEvidenceEquivalent(observation, uid, node, cstat, imageSha, admitted))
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
  const extra = { podUids, podIdentities, generation: Number.isInteger(gen) ? gen : null };
  if (mismatch.length) return out('mismatch', true, uniq([...mismatch, ...stale, ...pending]), extra);
  if (stale.length) return out('stale', true, uniq([...stale, ...pending]), extra);
  if (pending.length) return out('pending', true, uniq(pending), extra);
  return out('ready', true, [], extra);
}

export function formatAgentWorkerStatusLine(c) {
  return `agent-worker ${c.state}${c.required ? ' (required)' : ' (not required)'}${c.reasons.length ? `: ${c.reasons.join(',')}` : ''}`;
}

/**
 * Startup/status convenience. Classify structurally with the proof unavailable
 * first; only when the missing image proof is the SOLE open item is the fresh
 * proof obtained (once, at the readiness boundary) and the same observation
 * reclassified. Never ready without a proof; a verifier exception is a
 * missing proof.
 */
export function evaluateAgentReadiness({ record, namespace, run, session, manifest, verifyImage, resolveRuntimeConfig }) {
  const observation = collectAgentWorkerObservation({ namespace, run, ...(resolveRuntimeConfig ? { resolveRuntimeConfig } : {}) });
  const args = { record, manifest, namespace, session, observation };
  const first = classifyAgentWorker({ ...args, imageProof: null });
  const soleProof = first.state === 'pending' && first.reasons.length === 1 && first.reasons[0] === 'image-proof-missing';
  if (!soleProof) return first;
  const binding = record?.binding;
  return classifyAgentWorker({ ...args, imageProof: obtainAgentImageProof(verifyImage, binding) });
}
