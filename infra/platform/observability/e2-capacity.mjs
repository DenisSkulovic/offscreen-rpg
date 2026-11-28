import { runPlatformCommand } from '../common/commands.mjs';
import {
  MIN_HOST_MEMORY_MIB,
  parseMeminfoMiB,
} from '../../clusters/kind/manager/host-probe.mjs';

/**
 * Bounded real capacity admission for the occupied E1 -> E2 upgrade (OBS-E2-13).
 *
 * The incoming reservation is derived from the exact rendered E2 documents of
 * the prometheus and grafana releases (Prometheus P2, Grafana G2 and the E2
 * helper workloads kube-state-metrics and redis-exporter), with no reclaim
 * credit for the old Prometheus Pod, and must equal the commissioned
 * 250m CPU / 896 MiB memory / 4 Pod slots. The full reservation is required on
 * the node hosting the current Prometheus server Pod. This is an admission
 * check, not a scheduler: no preemption and no cross-node placement search.
 * Unknown accounting or placement evidence refuses.
 */

export const EXPECTED_RESERVATION = Object.freeze({
  cpuMilli: 250n,
  memoryBytes: 896n * 1024n * 1024n,
  pods: 4n,
});
export const HOST_RESERVATION_MIB = 896;

const READ_TIMEOUT_MS = 15_000;
const ADMISSION_BUDGET_MS = 30_000;
const MEMORY_TIMEOUT_MS = 3_000;
const MAX_READ_BYTES = 7 * 1024 * 1024;
const POD_BEARING = new Set(['Deployment', 'StatefulSet', 'DaemonSet', 'Job', 'ReplicaSet', 'Pod']);
const ROLES = new Set(['prometheus', 'grafana']);

class Refusal extends Error {
  /** @param {string} detail */
  constructor(detail) {
    super(detail);
    this.detail = detail;
  }
}

const UNITS = {
  '': [1n, 1n],
  n: [1n, 1_000_000_000n],
  u: [1n, 1_000_000n],
  m: [1n, 1000n],
  k: [1000n, 1n],
  M: [1000n ** 2n, 1n],
  G: [1000n ** 3n, 1n],
  T: [1000n ** 4n, 1n],
  P: [1000n ** 5n, 1n],
  E: [1000n ** 6n, 1n],
  Ki: [1024n, 1n],
  Mi: [1024n ** 2n, 1n],
  Gi: [1024n ** 3n, 1n],
  Ti: [1024n ** 4n, 1n],
  Pi: [1024n ** 5n, 1n],
  Ei: [1024n ** 6n, 1n],
};
const QUANTITY =
  /^(\d+(?:\.\d*)?|\.\d+)(?:(Ki|Mi|Gi|Ti|Pi|Ei|n|u|m|k|M|G|T|P|E)|[eE]([+-]?\d{1,3}))?$/;

/**
 * Exact Kubernetes quantity as a non-negative rational in base units.
 * Throws Refusal('quantity-malformed') on anything else (negative, empty,
 * non-string, unknown suffix).
 * @param {unknown} text
 * @returns {{ n: bigint, d: bigint }}
 */
export function parseQuantity(text) {
  if (typeof text !== 'string' || text.length > 64) {
    throw new Refusal('quantity-malformed');
  }
  const m = QUANTITY.exec(text);
  if (!m) throw new Refusal('quantity-malformed');
  const [intPart, frac = ''] = m[1].split('.');
  let n = BigInt((intPart || '0') + frac);
  let d = 10n ** BigInt(frac.length);
  if (m[3] !== undefined) {
    const e = Number(m[3]);
    if (Math.abs(e) > 40) throw new Refusal('quantity-malformed');
    if (e >= 0) n *= 10n ** BigInt(e);
    else d *= 10n ** BigInt(-e);
  } else {
    const [un, ud] = UNITS[m[2] ?? ''];
    n *= un;
    d *= ud;
  }
  return { n, d };
}

/**
 * Ceiling of quantity * scale as bigint.
 * @param {unknown} text @param {bigint} scale
 */
function ceilScaled(text, scale) {
  const { n, d } = parseQuantity(text);
  return (n * scale + d - 1n) / d;
}
/** @param {unknown} text */
export const cpuMilli = (text) => ceilScaled(text, 1000n);
/** @param {unknown} text */
export const memoryBytes = (text) => ceilScaled(text, 1n);
/** @param {unknown} text */
const podCount = (text) => ceilScaled(text, 1n);

/** @param {any} map @returns {{ cpu: bigint, mem: bigint }} */
function requestsOf(resources) {
  const requests = resources?.requests;
  if (requests == null) return { cpu: 0n, mem: 0n };
  if (typeof requests !== 'object' || Array.isArray(requests)) throw new Refusal('quantity-malformed');
  return {
    cpu: requests.cpu === undefined ? 0n : cpuMilli(requests.cpu),
    mem: requests.memory === undefined ? 0n : memoryBytes(requests.memory),
  };
}

/**
 * Effective Pod request: max(sum(containers + restartable init), each regular
 * init container plus all restartable inits) + spec.overhead.
 * @param {any} spec
 * @param {any} [status] live Pod status, when available
 * @returns {{ cpu: bigint, mem: bigint }}
 */
export function effectivePodRequest(spec, status = {}) {
  if (spec == null || typeof spec !== 'object' || !Array.isArray(spec.containers) || spec.containers.length === 0 || (spec.initContainers != null && !Array.isArray(spec.initContainers))) {
    throw new Refusal('pod-spec-unreadable');
  }
  // Refuse active in-place resize rather than guess which resources the scheduler
  // currently reserves. Ordinary allocated/actuated requests can still be higher
  // than desired; take the conservative per-resource maximum.
  if (status.resize || (status.conditions ?? []).some((c) =>
    ['PodResizePending', 'PodResizeInProgress'].includes(c.type) && c.status === 'True')) {
    throw new Refusal('pod-resize-unevaluable');
  }
  const max = (a, b) => ({ cpu: a.cpu > b.cpu ? a.cpu : b.cpu, mem: a.mem > b.mem ? a.mem : b.mem });
  const withStatus = (containers, states = []) => {
    if (!Array.isArray(states)) throw new Refusal('pod-spec-unreadable');
    const names = new Set(containers.map((c) => c.name));
    if (names.size !== containers.length || names.has(undefined) || new Set(states.map((c) => c.name)).size !== states.length || states.some((c) => !names.has(c.name))) {
      throw new Refusal('pod-spec-unreadable');
    }
    return containers.map((c) => {
      const observed = states.find((x) => x.name === c.name);
      return max(max(requestsOf(c.resources), requestsOf({ requests: observed?.allocatedResources })), requestsOf(observed?.resources));
    });
  };
  const regular = withStatus(spec.containers, status.containerStatuses);
  const init = withStatus(spec.initContainers ?? [], status.initContainerStatuses);
  let cpu = 0n;
  let mem = 0n;
  for (const r of regular) {
    cpu += r.cpu;
    mem += r.mem;
  }
  let sideCpu = 0n;
  let sideMem = 0n;
  const regularInits = [];
  for (const [i, c] of (spec.initContainers ?? []).entries()) {
    const r = init[i];
    if (c.restartPolicy === 'Always') {
      sideCpu += r.cpu;
      sideMem += r.mem;
    } else {
      regularInits.push(r);
    }
  }
  let effCpu = cpu + sideCpu;
  let effMem = mem + sideMem;
  for (const r of regularInits) {
    if (r.cpu + sideCpu > effCpu) effCpu = r.cpu + sideCpu;
    if (r.mem + sideMem > effMem) effMem = r.mem + sideMem;
  }
  // Pod-level resource requests are supported by newer Kubernetes versions.
  // Never subtract a smaller Pod budget from the container/init reservation.
  const pod = max(max({ cpu: effCpu, mem: effMem }, requestsOf(spec.resources)), requestsOf({ requests: status.allocatedResources }));
  const overhead = requestsOf({ requests: spec.overhead });
  return { cpu: pod.cpu + overhead.cpu, mem: pod.mem + overhead.mem };
}

/**
 * Derive the incoming reservation from the rendered prometheus and grafana
 * release documents. Returns the sum, the per-workload rows and the pod
 * templates (for toleration/placement checks).
 * @param {any} desired
 */
export function deriveIncomingReservation(desired) {
  const releases = (desired?.releases ?? []).filter((r) => ROLES.has(r?.role));
  if (releases.length !== 2) throw new Refusal('reservation-underivable');
  let cpu = 0n;
  let mem = 0n;
  let pods = 0n;
  /** @type {{ release: string, kind: string, name: string, replicas: number, cpuMilli: bigint, memoryBytes: bigint }[]} */
  const rows = [];
  /** @type {any[]} */
  const templates = [];
  for (const release of releases) {
    for (const doc of release.documents ?? []) {
      if (!POD_BEARING.has(doc?.kind)) continue;
      if (doc.kind === 'DaemonSet' || doc.kind === 'Job' || doc.kind === 'ReplicaSet' || doc.kind === 'Pod') {
        throw new Refusal('reservation-underivable');
      }
      const spec = doc.spec?.template?.spec;
      const replicas = doc.spec?.replicas ?? 1;
      if (!Number.isInteger(replicas) || replicas < 1 || replicas > 16) {
        throw new Refusal('reservation-underivable');
      }
      const eff = effectivePodRequest(spec);
      const count = BigInt(replicas);
      cpu += eff.cpu * count;
      mem += eff.mem * count;
      pods += count;
      rows.push({
        release: release.name,
        kind: doc.kind,
        name: doc.metadata?.name,
        replicas,
        cpuMilli: eff.cpu * count,
        memoryBytes: eff.mem * count,
      });
      templates.push(spec);
    }
  }
  return { cpuMilli: cpu, memoryBytes: mem, pods, rows, templates };
}

/** @param {{ cpuMilli: bigint, memoryBytes: bigint, pods: bigint }} sum */
function assertCommissionedReservation(sum) {
  if (
    sum.cpuMilli !== EXPECTED_RESERVATION.cpuMilli ||
    sum.memoryBytes !== EXPECTED_RESERVATION.memoryBytes ||
    sum.pods !== EXPECTED_RESERVATION.pods
  ) {
    throw new Refusal('reservation-mismatch');
  }
}

/**
 * @param {any} taint @param {any[]} tolerations
 */
function tolerated(taint, tolerations) {
  return tolerations.some((t) => {
    if (t.effect !== undefined && t.effect !== '' && t.effect !== taint.effect) return false;
    const operator = t.operator ?? 'Equal';
    if (operator === 'Exists') {
      return t.key === undefined || t.key === '' || t.key === taint.key;
    }
    if (operator === 'Equal') {
      return t.key === taint.key && (t.value ?? '') === (taint.value ?? '');
    }
    throw new Refusal('toleration-unknown');
  });
}

/**
 * @param {any} node @param {any[]} templates
 */
function assertPlacement(node, templates) {
  const conditions = node.status?.conditions;
  if (!Array.isArray(conditions)) throw new Refusal('node-unready');
  const cond = (type) => conditions.find((c) => c?.type === type)?.status;
  if (cond('Ready') !== 'True') throw new Refusal('node-unready');
  if (node.spec?.unschedulable === true) throw new Refusal('node-unschedulable');
  for (const type of ['MemoryPressure', 'DiskPressure', 'PIDPressure']) {
    if (cond(type) !== 'False') throw new Refusal('node-pressure');
  }
  const labels = node.metadata?.labels ?? {};
  for (const spec of templates) {
    if (Object.keys(spec?.affinity ?? {}).length > 0 || (spec?.topologySpreadConstraints ?? []).length > 0 || (spec?.schedulerName != null && spec.schedulerName !== 'default-scheduler') || spec?.runtimeClassName != null) {
      throw new Refusal('placement-unevaluable');
    }
    if (spec?.nodeName !== undefined) throw new Refusal('placement-unevaluable');
    for (const [k, v] of Object.entries(spec?.nodeSelector ?? {})) {
      if (labels[k] !== v) throw new Refusal('node-selector-mismatch');
    }
    for (const taint of node.spec?.taints ?? []) {
      if (taint?.effect !== 'NoSchedule' && taint?.effect !== 'NoExecute') {
        if (taint?.effect === 'PreferNoSchedule') continue;
        throw new Refusal('toleration-unknown');
      }
      if (!tolerated(taint, spec?.tolerations ?? [])) throw new Refusal('node-taint');
    }
  }
}

/**
 * @param {any} deps
 * @param {{ snapshotPath: string, contextName: string }} identity
 * @param {string[]} resourceArgs
 * @param {number} deadline
 * @param {() => number} now
 */
function readList(deps, identity, resourceArgs, deadline, now) {
  const left = deadline - now();
  if (!(left > 0)) throw new Refusal('read-timeout');
  const run = deps.observeRun ?? runPlatformCommand;
  const result = run(
    'kubectl',
    [
      '--kubeconfig',
      identity.snapshotPath,
      '--context',
      identity.contextName,
      'get',
      ...resourceArgs,
      '-o',
      'json',
      '--chunk-size=0',
    ],
    { timeoutMs: Math.max(1, Math.min(READ_TIMEOUT_MS, left)) },
  );
  return Promise.resolve(result).then((r) => {
    if (!r || r.missing || r.timedOut || !r.ok) throw new Refusal('read-failed');
    if (r.stderr && String(r.stderr).trim().length > 0) throw new Refusal('read-failed');
    const out = r.stdout ?? '';
    if (typeof out !== 'string' || out.length === 0 || out.length > MAX_READ_BYTES) {
      throw new Refusal('read-truncated');
    }
    let parsed;
    try {
      parsed = JSON.parse(out);
    } catch {
      throw new Refusal('read-truncated');
    }
    if (
      parsed?.kind !== 'List' ||
      !Array.isArray(parsed.items) ||
      (typeof parsed.metadata?.continue === 'string' && parsed.metadata.continue !== '') ||
      parsed.metadata?.remainingItemCount > 0
    ) {
      throw new Refusal('read-truncated');
    }
    return parsed.items;
  });
}

/**
 * Pure evaluation over already-read node and Pod lists.
 * @param {{ desired: any, nodes: any[], pods: any[], namespace: string }} input
 */
export function evaluateCapacity({ desired, nodes, pods, namespace }) {
  const incoming = deriveIncomingReservation(desired);
  assertCommissionedReservation(incoming);

  const servers = pods.filter(
    (p) =>
      p?.metadata?.namespace === namespace &&
      /^obs-prometheus-[a-z0-9]+-[a-z0-9]+$/.test(p?.metadata?.name ?? '') &&
      (p?.spec?.containers ?? []).some((c) => c?.name === 'prometheus-server') &&
      p?.status?.phase !== 'Succeeded' &&
      p?.status?.phase !== 'Failed',
  );
  if (servers.length !== 1) throw new Refusal('prometheus-pod-ambiguous');
  const nodeName = servers[0].spec?.nodeName;
  if (typeof nodeName !== 'string' || nodeName === '') {
    throw new Refusal('prometheus-pod-unscheduled');
  }
  const matches = nodes.filter((n) => n?.metadata?.name === nodeName);
  if (matches.length !== 1) throw new Refusal('node-missing');
  const node = matches[0];
  assertPlacement(node, incoming.templates);

  const allocatable = node.status?.allocatable;
  if (
    allocatable == null ||
    allocatable.cpu === undefined ||
    allocatable.memory === undefined ||
    allocatable.pods === undefined
  ) {
    throw new Refusal('allocatable-missing');
  }
  const allocCpu = cpuMilli(allocatable.cpu);
  const allocMem = memoryBytes(allocatable.memory);
  const allocPods = podCount(allocatable.pods);

  let usedCpu = 0n;
  let usedMem = 0n;
  let usedPods = 0n;
  for (const pod of pods) {
    const phase = pod?.status?.phase;
    if (!['Pending', 'Running', 'Unknown', 'Succeeded', 'Failed'].includes(phase)) throw new Refusal('pod-unreadable');
    if (phase === 'Succeeded' || phase === 'Failed') continue;
    const where = pod?.spec?.nodeName;
    if (where === undefined || where === '') {
      if (phase === 'Pending') continue;
      throw new Refusal('pod-unreadable');
    }
    if (where !== nodeName) continue;
    const eff = effectivePodRequest(pod.spec, pod.status);
    usedCpu += eff.cpu;
    usedMem += eff.mem;
    usedPods += 1n;
  }
  const short = [];
  if (allocCpu - usedCpu < incoming.cpuMilli) short.push('cpu');
  if (allocMem - usedMem < incoming.memoryBytes) short.push('memory');
  if (allocPods - usedPods < incoming.pods) short.push('pods');
  if (short.length > 0) throw new Refusal(`insufficient-${short[0]}`);
  return {
    ok: true,
    node: nodeName,
    incoming: {
      cpuMilli: incoming.cpuMilli,
      memoryBytes: incoming.memoryBytes,
      pods: incoming.pods,
    },
  };
}

/**
 * Production admission. Never passes without evidence.
 * Resolves `{ ok: true, ... }` or `{ ok: false, detail }` (bounded detail).
 * @param {{ snapshotPath: string, contextName: string }} identity
 * @param {any} desired the dev-e2 bundle
 * @param {{
 *   run?: Function, observeRun?: Function, now?: () => number,
 *   namespace: string, expectedContextName: string,
 *   verifyIdentity?: () => unknown,
 * }} deps
 */
export async function checkE2Capacity(identity, desired, deps) {
  try {
    if (
      identity?.contextName !== deps.expectedContextName ||
      typeof identity?.snapshotPath !== 'string' ||
      identity?.namespace !== deps.namespace
    ) {
      throw new Refusal('identity-mismatch');
    }
    const now = deps.now ?? (() => Date.now());
    const deadline = now() + ADMISSION_BUDGET_MS;
    // Reservation derivation and commissioned-sum verification need no I/O.
    const incoming = deriveIncomingReservation(desired);
    assertCommissionedReservation(incoming);

    const run = deps.run ?? runPlatformCommand;
    const mem = await run('cat', ['/proc/meminfo'], { timeoutMs: MEMORY_TIMEOUT_MS });
    const available = mem?.ok ? parseMeminfoMiB(mem.stdout ?? '').memAvailableMiB : null;
    if (!Number.isInteger(available)) throw new Refusal('host-memory-unreadable');
    if (available < MIN_HOST_MEMORY_MIB + HOST_RESERVATION_MIB) {
      throw new Refusal('insufficient-host-memory');
    }

    try {
      if (deps.verifyIdentity) deps.verifyIdentity();
    } catch {
      throw new Refusal('identity-mismatch');
    }
    const nodes = await readList(deps, identity, ['nodes'], deadline, now);
    const pods = await readList(deps, identity, ['pods', '-A'], deadline, now);
    const result = evaluateCapacity({
      desired,
      nodes,
      pods,
      namespace: deps.namespace,
    });
    try {
      if (deps.verifyIdentity) deps.verifyIdentity();
    } catch {
      throw new Refusal('identity-mismatch');
    }
    return result;
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, detail: error.detail };
    return { ok: false, detail: 'capacity-unreadable' };
  }
}
