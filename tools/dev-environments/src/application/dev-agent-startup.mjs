/**
 * Optional agent-worker admission, create and startup custody (WR-E1-05 T03).
 * Pure orchestration over injected dependencies: nothing here runs when no
 * agent-worker is selected and no retained record exists, so the legacy
 * six-role startup path is unchanged. Contracts: EXECUTION sections 1-3.
 */

import { createHash, randomUUID } from 'node:crypto';
import {
  isCanonicalUuid,
  validateAgentWorkerReceiptBinding,
  validateAgentWorkerRecord,
} from '../domain/dev-agent-worker.mjs';

export const AGENT_DEPLOYMENT = 'agent-worker';
const DEV_CLUSTER = 'kind-offscreen-dev';
/** Chart resources: request/limit MiB per profile (deployment template). */
export const AGENT_MEMORY_MIB = Object.freeze({
  lean: Object.freeze({ request: 256, limit: 512 }),
  fallback: Object.freeze({ request: 384, limit: 768 }),
});
const AGENT_CPU_MILLI = 100;
/** Existing stack-preflight floor (4 GiB). */
export const AGENT_HOST_FLOOR_KIB = 4 * 1024 * 1024;

const refuse = (id, detail) => ({ ok: false, refusals: [{ id, detail }] });

// ---- path planning -------------------------------------------------------

/**
 * Decide the optional path before any mutation.
 * mode: 'none' (legacy, untouched) | 'default-retained' | 'select'.
 * @returns {{ mode: string, selection?: object, retained?: object|null, refusal?: {id:string,detail:string} }}
 */
export function planAgentPath(selection, owner) {
  const raw = owner?.agentWorker;
  const sel = selection ?? null;
  if (!sel && raw === undefined) return { mode: 'none' };
  let retained = null;
  if (raw !== undefined) {
    try {
      retained = validateAgentWorkerRecord(raw);
    } catch {
      return bad('agent-worker-record', 'retained agent-worker record is invalid');
    }
  }
  if (!sel) {
    if (retained.phase !== 'parked') {
      return bad('agent-worker-custody', `retained agent-worker phase ${retained.phase} requires operator recovery`);
    }
    return { mode: 'default-retained', retained };
  }
  if (
    sel.enabled !== true ||
    ![1, 2].includes(sel.replicas) ||
    !AGENT_MEMORY_MIB[sel.memoryProfile]
  ) {
    return bad('agent-worker-selection', 'agent-worker selection is not valid');
  }
  if (retained) {
    if (retained.phase !== 'parked') {
      return bad('agent-worker-custody', `retained agent-worker phase ${retained.phase} requires operator recovery`);
    }
    if (retained.memoryProfile !== sel.memoryProfile) {
      return bad('agent-worker-profile', 'changing the memory profile of a retained agent-worker is not supported');
    }
  }
  return { mode: 'select', selection: sel, retained };
  function bad(id, detail) {
    return { mode: 'refused', refusal: { id, detail } };
  }
}

// ---- capacity ------------------------------------------------------------

export function parseCpuMilli(q) {
  if (typeof q === 'number' && Number.isFinite(q)) return Math.round(q * 1000);
  const m = /^(\d+(?:\.\d+)?)(m?)$/.exec(String(q ?? ''));
  if (!m) return null;
  return Math.round(Number(m[1]) * (m[2] ? 1 : 1000));
}

const BYTE_UNITS = { Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12, '': 1 };
export function parseMemBytes(q) {
  if (typeof q === 'number' && Number.isFinite(q)) return q;
  const m = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|k|K|M|G|T)?$/.exec(String(q ?? ''));
  if (!m) return null;
  return Math.round(Number(m[1]) * BYTE_UNITS[m[2] ?? '']);
}

function podRequest(pod) {
  const sum = { cpu: 0, mem: 0 };
  const add = (c) => {
    const r = c.resources?.requests ?? {};
    const cpu = r.cpu === undefined ? 0 : parseCpuMilli(r.cpu);
    const mem = r.memory === undefined ? 0 : parseMemBytes(r.memory);
    if (cpu === null || mem === null) return false;
    sum.cpu += cpu;
    sum.mem += mem;
    return true;
  };
  for (const c of pod.spec?.containers ?? []) if (!add(c)) return null;
  const initMax = { cpu: 0, mem: 0 };
  for (const c of pod.spec?.initContainers ?? []) {
    if (c.restartPolicy !== undefined) return null; // special init unsupported
    const before = { ...sum };
    sum.cpu = 0;
    sum.mem = 0;
    const ok = add(c);
    const one = { ...sum };
    sum.cpu = before.cpu;
    sum.mem = before.mem;
    if (!ok) return null;
    initMax.cpu = Math.max(initMax.cpu, one.cpu);
    initMax.mem = Math.max(initMax.mem, one.mem);
  }
  let cpu = Math.max(sum.cpu, initMax.cpu);
  let mem = Math.max(sum.mem, initMax.mem);
  for (const [k, v] of Object.entries(pod.spec?.overhead ?? {})) {
    const n = k === 'cpu' ? parseCpuMilli(v) : k === 'memory' ? parseMemBytes(v) : 0;
    if (n === null) return null;
    if (k === 'cpu') cpu += n;
    if (k === 'memory') mem += n;
  }
  return { cpu, mem };
}

/**
 * Conservative read-only admission: host MemAvailable floor plus requested and
 * other reserved optional limits; then schedulable-node placement from
 * allocatable minus bound nonterminal Pod requests. Unknown refuses.
 */
export function assessHostCapacity(input) {
  const profile = AGENT_MEMORY_MIB[input.memoryProfile];
  if (!profile || ![1, 2].includes(input.replicas)) return { ok: false, id: 'capacity-selection', detail: 'invalid selection' };
  const mem = input.memAvailableKib;
  if (!Number.isFinite(mem) || mem <= 0) return { ok: false, id: 'capacity-unknown', detail: 'host memory pressure is unknown' };
  const other = input.otherReservedMiB;
  if (!Number.isFinite(other) || other < 0) return { ok: false, id: 'capacity-unknown', detail: 'other optional reservations are unknown' };
  const floor = input.floorKib ?? AGENT_HOST_FLOOR_KIB;
  const needKib = floor + (input.replicas * profile.limit + other) * 1024;
  if (mem < needKib) {
    return { ok: false, id: 'capacity-host', detail: `available ${Math.floor(mem / 1024)}MiB is below required ${Math.ceil(needKib / 1024)}MiB` };
  }
  return { ok: true, needKib };
}

/** Sum of OTHER slots' pending optional reservation limits (MiB) in one registry snapshot. */
export function sumOtherReservedMiB(snapshot, slotId) {
  let total = 0;
  for (const [id, env] of Object.entries(snapshot?.environmentsById ?? {})) {
    const a = env?.agentWorker;
    if (id === slotId || !a) continue;
    if (['prepare-pending', 'create-pending', 'activation-pending'].includes(a.phase)) {
      total += a.desiredReplicas * AGENT_MEMORY_MIB[a.memoryProfile].limit;
    }
  }
  return total;
}

export function assessAgentCapacity(input) {
  const host = assessHostCapacity(input);
  if (!host.ok) return host;
  const profile = AGENT_MEMORY_MIB[input.memoryProfile];
  const needKib = host.needKib;
  const cluster = input.cluster;
  if (!cluster?.ok || !Array.isArray(cluster.nodes) || !Array.isArray(cluster.pods)) {
    return { ok: false, id: 'capacity-unknown', detail: 'node and Pod observation failed' };
  }
  const free = [];
  for (const node of cluster.nodes) {
    const ready = (node.status?.conditions ?? []).some((c) => c.type === 'Ready' && c.status === 'True');
    const taints = node.spec?.taints ?? [];
    if (!ready || node.spec?.unschedulable === true || taints.some((t) => t.effect === 'NoSchedule' || t.effect === 'NoExecute')) continue;
    const a = node.status?.allocatable ?? {};
    const cpu = parseCpuMilli(a.cpu);
    const memory = parseMemBytes(a.memory);
    const pods = Number(a.pods);
    if (cpu === null || memory === null || !Number.isInteger(pods)) return { ok: false, id: 'capacity-unknown', detail: 'allocatable quantities unknown' };
    free.push({ name: node.metadata?.name, cpu, mem: memory, pods });
  }
  for (const pod of cluster.pods) {
    if (pod.status?.phase === 'Succeeded' || pod.status?.phase === 'Failed') continue;
    const target = free.find((n) => n.name === pod.spec?.nodeName);
    if (!pod.spec?.nodeName) continue;
    if (!target) continue;
    const req = podRequest(pod);
    if (!req) return { ok: false, id: 'capacity-unknown', detail: 'Pod request quantities unknown' };
    target.cpu -= req.cpu;
    target.mem -= req.mem;
    target.pods -= 1;
  }
  const memReq = profile.request * 1024 * 1024;
  for (let i = 0; i < input.replicas; i += 1) {
    const node = free.find((n) => n.cpu >= AGENT_CPU_MILLI && n.mem >= memReq && n.pods >= 1);
    if (!node) return { ok: false, id: 'capacity-nodes', detail: 'no schedulable node can host the requested Pods' };
    node.cpu -= AGENT_CPU_MILLI;
    node.mem -= memReq;
    node.pods -= 1;
  }
  return { ok: true, needKib };
}

async function checkCapacity(agent, selection) {
  let cluster;
  let mem;
  let other;
  try {
    [mem, other, cluster] = [await agent.readMemAvailableKib(), await agent.readOtherReservedMiB(), await agent.observeCluster()];
  } catch {
    return { ok: false, id: 'capacity-unknown', detail: 'capacity observation failed' };
  }
  const result = assessAgentCapacity({
    memAvailableKib: mem,
    otherReservedMiB: other,
    replicas: selection.replicas,
    memoryProfile: selection.memoryProfile,
    cluster,
  });
  return { ...result, cluster };
}

// ---- manifest ------------------------------------------------------------

/** Frozen active optional manifest: exact JSON text and its SHA-256. */
export function freezeAgentManifest(agent, ctx, binding, replicas, memoryProfile) {
  const document = agent.renderAgentDocument({
    record: ctx.record,
    binding,
    replicas,
    memoryProfile,
    namespaceId: ctx.temporal.id,
  });
  const json = JSON.stringify(document);
  return { document, json, sha256: createHash('sha256').update(json).digest('hex') };
}

// ---- observation helpers -------------------------------------------------

function labelsOwned(item, slotId) {
  const l = item?.metadata?.labels ?? {};
  return l['offscreen.dev/slot'] === slotId && l['offscreen.dev/owner'] === 'offscreen-dev';
}

function exactZero(obs, uid, ctx) {
  const d = obs?.deployment;
  return (
    obs?.ok === true &&
    d &&
    d.metadata?.name === AGENT_DEPLOYMENT &&
    d.metadata?.uid === uid &&
    (d.metadata?.namespace === undefined || d.metadata.namespace === ctx.record.namespace) &&
    labelsOwned(d, ctx.record.slotId) &&
    d.spec?.replicas === 0 &&
    Array.isArray(obs.pods) &&
    obs.pods.length === 0
  );
}

async function safeObserve(agent, namespace) {
  try {
    return await agent.observeOptional(namespace);
  } catch {
    return { ok: false };
  }
}

async function strict(agent, temporal) {
  let result;
  try {
    result = await agent.observeNamespace(temporal.namespace, temporal.id);
  } catch {
    result = { ok: false, reason: 'observation-failed' };
  }
  return result?.ok === true && result.namespace === temporal.namespace && result.id === temporal.id
    ? { ok: true }
    : { ok: false, reason: result?.reason ?? 'observation-failed' };
}

// ---- steps ---------------------------------------------------------------

/** Step A (after ordinary Temporal ensure). Uses the actual ensured name/id. */
export async function observeAgentTemporal(plan, temporal, agent) {
  if (!temporal?.id || !temporal.namespace) return refuse('agent-namespace', 'ordinary ensure returned no namespace identity');
  if (plan.retained && plan.retained.temporalNamespaceId !== temporal.id) {
    return refuse('agent-namespace-drift', 'Temporal namespace ID differs from the retained agent-worker record');
  }
  if (plan.mode !== 'select') return { ok: true };
  const seen = await strict(agent, temporal);
  return seen.ok ? { ok: true } : refuse('agent-namespace', `strict namespace observation failed: ${seen.reason}`);
}

/** Default path with a retained parked optional: verify zero/UID, never apply. */
export async function verifyRetainedParked(plan, ctx, agent) {
  const obs = await safeObserve(agent, ctx.record.namespace);
  return exactZero(obs, plan.retained.deploymentUid, ctx)
    ? { ok: true }
    : refuse('agent-worker-retained', 'retained agent-worker Deployment is missing, replaced, scaled or has Pods');
}

function validateCreated(text, ctx) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const m = value?.metadata;
  const ok =
    value?.kind === 'Deployment' &&
    value.apiVersion === 'apps/v1' &&
    m?.name === AGENT_DEPLOYMENT &&
    m.namespace === ctx.record.namespace &&
    labelsOwned(value, ctx.record.slotId) &&
    isCanonicalUuid(m.uid) &&
    value.spec?.replicas === 0;
  return ok ? m.uid : null;
}

/**
 * Step C: capacity, journal, artifact, refresh, create (first) or exact
 * reuse (parked), acknowledgment. Pending custody is retained on any failure
 * after the journal write except a provable capacity race.
 */
export async function admitAgentWorker(plan, ctx, agent) {
  const { selection, retained } = plan;
  const held = () => agent.lockHeld() === true;
  if (!held()) return refuse('agent-worker-lock', 'slot operation lock is not held');
  const namespaceUid = ctx.projected?.namespaceUid;
  if (!isCanonicalUuid(namespaceUid)) return refuse('agent-namespace-uid', 'owned namespace UID was not observed');
  if (retained && retained.namespaceUid !== namespaceUid) return refuse('agent-namespace-uid', 'namespace UID differs from the retained record');

  const before = await safeObserve(agent, ctx.record.namespace);
  if (retained) {
    if (!exactZero(before, retained.deploymentUid, ctx)) return refuse('agent-worker-retained', 'retained agent-worker Deployment is missing, replaced, scaled or has Pods');
  } else if (before?.ok !== true || before.deployment !== null || !Array.isArray(before.pods) || before.pods.length !== 0) {
    return refuse('agent-worker-foreign', 'a named agent-worker resource exists or inventory is unreadable; no adoption');
  }

  const capacity = await checkCapacity(agent, selection);
  if (!capacity.ok) return refuse(capacity.id, capacity.detail);

  const pending = {
    version: 1,
    namespaceUid,
    temporalNamespaceId: ctx.temporal.id,
    deploymentUid: retained?.deploymentUid ?? null,
    createAttemptId: retained?.createAttemptId ?? agent.newId(),
    phase: 'prepare-pending',
    binding: retained?.binding ?? null,
    desiredReplicas: selection.replicas,
    memoryProfile: selection.memoryProfile,
    manifestSha256: retained?.manifestSha256 ?? null,
  };
  let current;
  // Atomic admission: host headroom and other slots' reservations are judged
  // from the registry snapshot read inside the same synchronous critical
  // section as the prepare-pending write. Nothing async runs under that lock.
  const admit = (snapshot) => {
    let mem;
    try {
      const read = agent.readMemAvailableKibSync ?? agent.readMemAvailableKib;
      mem = read.call(agent);
    } catch {
      mem = Number.NaN;
    }
    if (mem && typeof mem.then === 'function') mem = Number.NaN;
    const host = assessHostCapacity({
      memAvailableKib: mem,
      otherReservedMiB: sumOtherReservedMiB(snapshot, ctx.record.slotId),
      replicas: selection.replicas,
      memoryProfile: selection.memoryProfile,
    });
    return host.ok ? { ok: true } : { ok: false, detail: `${host.id}: ${host.detail}` };
  };
  try {
    agent.cas({ expected: retained, next: pending, admit });
    current = pending;
  } catch (error) {
    if (error?.id === 'agent-worker-capacity') return refuse('agent-worker-capacity', error.message);
    return refuse('agent-journal', `prepare-pending was not persisted: ${error?.id ?? 'refused'}`);
  }

  // Concurrent cooperative launches see each other's journal; recheck.
  const recheck = await checkCapacity(agent, selection);
  if (!recheck.ok) {
    try {
      agent.cas({ expected: current, next: retained, noUnknownMutation: true });
    } catch {
      /* retain pending custody */
    }
    return refuse(recheck.id, recheck.detail);
  }

  let binding;
  try {
    const nodes = recheck.cluster.nodes.map((n) => n.metadata?.name);
    binding = validateAgentWorkerReceiptBinding(await agent.buildArtifact(), { admittedNodes: nodes });
  } catch (error) {
    return refuse('agent-artifact', `agent artifact was not admitted: ${error?.id ?? 'failed'}`);
  }
  if (retained && JSON.stringify(binding) !== JSON.stringify(retained.binding)) {
    return refuse('agent-artifact-changed', 'changed artifact needs the separate compatibility route; frozen binding retained');
  }

  const refreshed = await strict(agent, ctx.temporal);
  if (!refreshed.ok) return refuse('agent-namespace', `refreshed namespace observation failed: ${refreshed.reason}`);
  if (!held()) return refuse('agent-worker-lock', 'slot operation lock was lost');

  const finish = (record, manifest) => ({
    ok: true,
    workloadsTouched: true,
    agentWorker: Object.freeze({
      record,
      binding,
      deploymentUid: record.deploymentUid,
      replicas: selection.replicas,
      memoryProfile: selection.memoryProfile,
      temporalNamespaceId: ctx.temporal.id,
      namespaceUid,
      manifest: Object.freeze({ json: manifest.json, sha256: manifest.sha256 }),
    }),
  });

  if (retained) {
    const again = await safeObserve(agent, ctx.record.namespace);
    if (!exactZero(again, retained.deploymentUid, ctx)) return refuse('agent-worker-retained', 'retained agent-worker changed during admission');
    const manifest = freezeAgentManifest(agent, ctx, binding, selection.replicas, selection.memoryProfile);
    const ack = { ...current, phase: 'activation-pending', manifestSha256: manifest.sha256 };
    try {
      agent.cas({ expected: current, next: ack });
    } catch {
      return refuse('agent-journal', 'activation-pending was not persisted');
    }
    return finish(ack, manifest);
  }

  const createPending = { ...current, phase: 'create-pending', binding };
  try {
    agent.cas({ expected: current, next: createPending });
  } catch {
    return refuse('agent-journal', 'create-pending was not persisted; no optional resource was created');
  }
  const createDoc = agent.renderAgentDocument({
    record: ctx.record,
    binding,
    replicas: 0,
    memoryProfile: selection.memoryProfile,
    namespaceId: ctx.temporal.id,
  });
  let created;
  try {
    created = await agent.createDeployment(ctx.record.namespace, createDoc);
  } catch {
    created = null;
  }
  // Any lost, failed or malformed create stays pending: no retry/adopt/scale.
  if (!created || created.error || created.signal || created.status !== 0) {
    return refuse('agent-create-ambiguous', 'agent-worker create outcome is unknown; create-pending retained');
  }
  const uid = validateCreated(created.stdout ?? '', ctx);
  if (!uid) return refuse('agent-create-ambiguous', 'agent-worker create result is malformed; create-pending retained');
  const readback = await safeObserve(agent, ctx.record.namespace);
  if (!exactZero(readback, uid, ctx)) return refuse('agent-create-ambiguous', 'created agent-worker could not be re-read as the same UID at zero; create-pending retained');
  const manifest = freezeAgentManifest(agent, ctx, binding, selection.replicas, selection.memoryProfile);
  const ack = { ...createPending, deploymentUid: uid, phase: 'activation-pending', manifestSha256: manifest.sha256 };
  try {
    agent.cas({ expected: createPending, next: ack });
  } catch {
    return refuse('agent-journal', 'acknowledgment was not persisted; create-pending retained, no activation');
  }
  return finish(ack, manifest);
}

// ---- live binding --------------------------------------------------------

/** Live dependency set. Not exercised by offline tests except through fakes. */
export async function createLiveAgentDeps(input) {
  const { spawnSync } = await import('node:child_process');
  const { readFileSync } = await import('node:fs');
  const registry = await import('../domain/dev-worktree-registry.mjs');
  const { observeRegisteredDevNamespace } = await import('../../../../infra/platform/temporal/namespaces.mjs');
  const { renderDevSlotAppGraph } = await import('../rendering/dev-slot-app-graph.mjs');
  const kube = (args, options = {}) =>
    spawnSync('kubectl', ['--context', DEV_CLUSTER, ...args], { encoding: 'utf8', timeout: 60_000, ...options });
  const json = (args) => {
    const r = kube([...args, '-o', 'json']);
    if (r.status !== 0 || r.error) return null;
    try {
      return JSON.parse(r.stdout);
    } catch {
      return null;
    }
  };
  const slotId = input.owner?.slotId;
  const memKib = () => {
    try {
      return Number(readFileSync('/proc/meminfo', 'utf8').match(/^MemAvailable:\s+(\d+)\s+kB/m)?.[1] ?? 0);
    } catch {
      return 0;
    }
  };
  return {
    lockHeld: () => input.slotLock?.isHeld?.() === true,
    newId: () => randomUUID(),
    observeNamespace: (name, id) => observeRegisteredDevNamespace(name, id),
    cas: ({ expected, next, noUnknownMutation, admit }) =>
      registry.compareAndWriteAgentWorker({ registryRoot: input.registryRoot, slotId, slotLock: input.slotLock, expected, next, noUnknownMutation, admit }),
    readMemAvailableKibSync: memKib,
    readMemAvailableKib: memKib,
    readOtherReservedMiB: () => sumOtherReservedMiB(registry.readExistingRegistryV2(input.registryRoot), slotId),
    observeCluster: () => {
      const nodes = json(['get', 'nodes']);
      const pods = json(['get', 'pods', '-A']);
      return nodes && pods ? { ok: true, nodes: nodes.items ?? [], pods: pods.items ?? [] } : { ok: false };
    },
    observeOptional: (namespace) => {
      const deployments = json(['-n', namespace, 'get', 'deployments']);
      const pods = json(['-n', namespace, 'get', 'pods', '-l', `app=${AGENT_DEPLOYMENT}`]);
      if (!deployments || !pods) return { ok: false };
      return {
        ok: true,
        deployment: (deployments.items ?? []).find((d) => d.metadata?.name === AGENT_DEPLOYMENT) ?? null,
        pods: pods.items ?? [],
      };
    },
    buildArtifact: () => {
      const built = spawnSync('bash', ['infra/images/development/load-dev-slot-image.sh', '--agent-artifact', slotId], {
        cwd: input.worktree,
        encoding: 'utf8',
        timeout: 1_800_000,
      });
      if (built.status !== 0) throw new Error('agent artifact build failed');
      return JSON.parse(built.stdout.trim().split('\n').at(-1));
    },
    renderAgentDocument: ({ record, binding, replicas, memoryProfile, namespaceId }) =>
      renderDevSlotAppGraph(
        record.slotId,
        { schemaReady: true, ports: record.ports },
        { agentWorker: { ref: binding.ref, bundleSha256: binding.bundleSha256, namespaceId, replicas, memoryProfile } },
      ).documents.find((d) => d.kind === 'Deployment' && d.metadata.name === AGENT_DEPLOYMENT),
    createDeployment: (namespace, document) =>
      kube(['-n', namespace, 'create', '-f', '-', '-o', 'json'], { input: JSON.stringify(document) }),
  };
}
