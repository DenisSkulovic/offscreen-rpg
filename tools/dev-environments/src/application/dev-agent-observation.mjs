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
import { AGENT_DEPLOYMENT, assessAgentCapacity } from './dev-agent-startup.mjs';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const refuse = (id, detail) => ({ ok: false, id, detail });
const canonicalImage = (s) => String(s ?? '').replace(/^docker\.io\/library\//, '');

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

/** Read-only live observation: Deployment, ReplicaSets and Pods of the role. */
export function collectAgentWorkerObservation({ namespace, run }) {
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
  return {
    ok: true,
    deployment: (deployments.items ?? []).find((d) => d.metadata?.name === AGENT_DEPLOYMENT) ?? null,
    replicaSets: replicaSets.items ?? [],
    pods: pods.items ?? [],
  };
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
export function classifyAgentWorker({ record, observation, namespace, session, resolveImageIds, manifest }) {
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
  const d = observation.deployment;
  if (!d) return out('mismatch', true, ['deployment-missing']);
  const mismatch = [];
  const stale = [];
  const pending = [];
  const desired = rec.desiredReplicas;
  const binding = rec.binding;
  if (d.metadata?.uid !== rec.deploymentUid) mismatch.push('uid-mismatch');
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
  const accepted = resolveImageIds ? resolveImageIds(binding.ref).filter(Boolean) : [];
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
    const cstat = p.status?.containerStatuses?.[0];
    const imageSha = String(cstat?.imageID ?? '').match(/sha256:[a-f0-9]{64}/)?.[0] ?? null;
    if (canonicalImage(cstat?.image) !== binding.ref || !imageSha || !accepted.includes(imageSha)) stale.push('image-identity');
    if (!Object.hasOwn(binding.nodes, p.spec?.nodeName ?? '')) mismatch.push('node-not-admitted');
    const ready = (p.status?.conditions ?? []).some((c) => c.type === 'Ready' && c.status === 'True');
    if (p.status?.phase !== 'Running' || !ready || cstat?.ready !== true) pending.push('pod-not-ready');
  }
  const uniq = (a) => [...new Set(a)];
  const extra = { podUids, generation: Number.isInteger(gen) ? gen : null };
  if (mismatch.length) return out('mismatch', true, uniq([...mismatch, ...stale, ...pending]), extra);
  if (stale.length) return out('stale', true, uniq([...stale, ...pending]), extra);
  if (pending.length) return out('pending', true, uniq(pending), extra);
  return out('ready', true, [], extra);
}

export function formatAgentWorkerStatusLine(c) {
  return `agent-worker ${c.state}${c.required ? ' (required)' : ' (not required)'}${c.reasons.length ? `: ${c.reasons.join(',')}` : ''}`;
}

/** Convenience for startup polling and status callers. */
export function evaluateAgentReadiness({ record, namespace, run, resolveImageIds, session, manifest }) {
  return classifyAgentWorker({
    record,
    manifest,
    namespace,
    session,
    resolveImageIds,
    observation: collectAgentWorkerObservation({ namespace, run }),
  });
}
