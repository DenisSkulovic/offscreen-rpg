import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkE2Capacity,
  cpuMilli,
  deriveIncomingReservation,
  effectivePodRequest,
  evaluateCapacity,
  memoryBytes,
} from '../e2-capacity.mjs';

const NS = 'obs-ns';
const CTX = 'kind-x';
const MIB = 1024n * 1024n;

const dep = (name, container, cpu, memory, extra = {}) => ({
  kind: 'Deployment',
  metadata: { name },
  spec: {
    replicas: 1,
    template: {
      spec: { containers: [{ name: container, resources: { requests: { cpu, memory } } }], ...extra },
    },
  },
});
function desiredBundle(over = {}) {
  return {
    artifactId: 'dev-e2',
    releases: [
      {
        role: 'prometheus',
        name: 'obs-prometheus',
        documents: [
          dep('obs-prometheus', 'prometheus-server', '100m', '256Mi', over.promSpec),
          dep('obs-kube-state-metrics', 'kube-state-metrics', '50m', '64Mi'),
          dep('obs-redis-exporter', 'redis-exporter', '50m', '64Mi'),
        ],
      },
      { role: 'grafana', name: 'obs-grafana', documents: [dep('obs-grafana', 'grafana', '50m', '512Mi')] },
      { role: 'loki', name: 'obs-loki', documents: [dep('obs-loki', 'loki', '100m', '256Mi')] },
    ],
  };
}
const node = (alloc = {}, over = {}) => ({
  metadata: { name: 'n1', labels: { zone: 'a' } },
  spec: {},
  status: {
    allocatable: { cpu: '1', memory: '4Gi', pods: '10', ...alloc },
    conditions: [
      { type: 'Ready', status: 'True' },
      { type: 'MemoryPressure', status: 'False' },
      { type: 'DiskPressure', status: 'False' },
      { type: 'PIDPressure', status: 'False' },
    ],
  },
  ...over,
});
const server = () => ({
  metadata: { name: 'obs-prometheus-6f7d8-x1y2z', namespace: NS },
  spec: { nodeName: 'n1', containers: [{ name: 'prometheus-server', resources: { requests: { cpu: '100m', memory: '256Mi' } } }] },
  status: { phase: 'Running' },
});
const pod = (name, cpu, memory, over = {}) => ({
  metadata: { name, namespace: 'x' },
  spec: { nodeName: 'n1', containers: [{ name: 'c', resources: { requests: { cpu, memory } } }], ...over.spec },
  status: { phase: 'Running', ...over.status },
  ...(over.metadata ? { metadata: { name, namespace: 'x', ...over.metadata } } : {}),
});
const evalIt = (nodes, pods, desired = desiredBundle()) =>
  evaluateCapacity({ desired, nodes, pods, namespace: NS });
const detailOf = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.detail;
  }
  return 'NO-REFUSAL';
};

test('derivation sums exactly 250m / 896Mi / 4 pods from the rendered E2 documents', () => {
  const sum = deriveIncomingReservation(desiredBundle());
  assert.equal(sum.cpuMilli, 250n);
  assert.equal(sum.memoryBytes, 896n * MIB);
  assert.equal(sum.pods, 4n);
  assert.equal(sum.rows.length, 4); // loki release is not part of the upgrade
});

test('a derivation that differs from the commissioned numbers refuses distinctly', () => {
  const d = desiredBundle();
  d.releases[1].documents[0].spec.template.spec.containers[0].resources.requests.cpu = '60m';
  assert.equal(detailOf(() => evalIt([node()], [server()], d)), 'reservation-mismatch');
});

test('quantity syntax variants and malformed input', () => {
  assert.equal(cpuMilli('250m'), 250n);
  assert.equal(cpuMilli('1'), 1000n);
  assert.equal(cpuMilli('0.5'), 500n);
  assert.equal(cpuMilli('1e3'), 1_000_000n);
  assert.equal(cpuMilli('1500u'), 2n); // rounds up
  assert.equal(memoryBytes('1k'), 1000n);
  assert.equal(memoryBytes('1Ki'), 1024n);
  assert.equal(memoryBytes('896Mi'), 896n * MIB);
  assert.equal(memoryBytes('1Gi'), 1024n * MIB);
  assert.equal(memoryBytes('1.5Gi'), 1536n * MIB);
  assert.equal(memoryBytes('2M'), 2_000_000n);
  assert.equal(memoryBytes('1G'), 1_000_000_000n);
  assert.equal(memoryBytes('1T'), 10n ** 12n);
  assert.equal(memoryBytes('1Ti'), 1024n ** 4n);
  assert.equal(memoryBytes('129e6'), 129_000_000n);
  assert.equal(memoryBytes('1E'), 10n ** 18n);
  assert.equal(memoryBytes('12E-1'), 2n);
  assert.equal(memoryBytes('.5Ki'), 512n);
  for (const bad of ['', 'abc', '-1', '1Mb', '1 Mi', '1mi', '1e', '5%', null, undefined, 12, '1..2', '1e999']) {
    assert.equal(detailOf(() => memoryBytes(bad)), 'quantity-malformed', String(bad));
  }
  const withBad = desiredBundle();
  withBad.releases[0].documents[0].spec.template.spec.containers[0].resources.requests.memory = 'lots';
  assert.equal(detailOf(() => evalIt([node()], [server()], withBad)), 'quantity-malformed');
});

test('exact fit and slack pass; one unit short of cpu, memory or pod slots refuses', () => {
  // server uses 100m/256Mi/1 pod. Needed free: 250m / 896Mi / 4.
  assert.equal(evalIt([node({ cpu: '350m', memory: '1152Mi', pods: '5' })], [server()]).ok, true);
  assert.equal(evalIt([node({ cpu: '8', memory: '64Gi', pods: '250' })], [server()]).ok, true);
});
test('one unit short refuses by resource', () => {
  assert.equal(detailOf(() => evalIt([node({ cpu: '349m', memory: '1152Mi', pods: '5' })], [server()])), 'insufficient-cpu');
  assert.equal(detailOf(() => evalIt([node({ cpu: '350m', memory: `${1152 * 1024 * 1024 - 1}`, pods: '5' })], [server()])), 'insufficient-memory');
  assert.equal(detailOf(() => evalIt([node({ cpu: '350m', memory: '1152Mi', pods: '4' })], [server()])), 'insufficient-pods');
});

test('terminating pods are counted; terminal and unscheduled Pending pods are not', () => {
  const alloc = { cpu: '350m', memory: '1152Mi', pods: '6' };
  const terminating = pod('t', '10m', '1Mi', { metadata: { deletionTimestamp: '2026-01-01T00:00:00Z' } });
  assert.equal(detailOf(() => evalIt([node(alloc)], [server(), terminating])), 'insufficient-cpu');
  const done = pod('d', '1', '1Gi', { status: { phase: 'Succeeded' } });
  const failed = pod('f', '1', '1Gi', { status: { phase: 'Failed' } });
  const pending = pod('p', '1', '1Gi', { status: { phase: 'Pending' }, spec: { nodeName: undefined } });
  assert.equal(evalIt([node(alloc)], [server(), done, failed, pending]).ok, true);
  // pod on another node does not count
  const other = pod('o', '1', '1Gi', { spec: { nodeName: 'n2' } });
  assert.equal(evalIt([node(alloc)], [server(), other]).ok, true);
  // scheduled-less Running pod is unknown accounting
  const odd = pod('q', '1m', '1Mi', { spec: { nodeName: undefined } });
  assert.equal(detailOf(() => evalIt([node(alloc)], [server(), odd])), 'pod-unreadable');
});

test('init container dominates, restartable init adds, overhead adds', () => {
  const spec = {
    containers: [{ name: 'a', resources: { requests: { cpu: '100m', memory: '100Mi' } } }],
    initContainers: [{ name: 'i', resources: { requests: { cpu: '300m', memory: '50Mi' } } }],
  };
  assert.deepEqual(effectivePodRequest(spec), { cpu: 300n, mem: 100n * MIB });
  spec.initContainers.push({ name: 's', restartPolicy: 'Always', resources: { requests: { cpu: '10m', memory: '1Mi' } } });
  assert.deepEqual(effectivePodRequest(spec), { cpu: 310n, mem: 101n * MIB });
  spec.overhead = { cpu: '5m', memory: '2Mi' };
  assert.deepEqual(effectivePodRequest(spec), { cpu: 315n, mem: 103n * MIB });
  // integrated: an init-heavy neighbour exhausts cpu
  const heavy = pod('h', '1m', '1Mi', { spec: { initContainers: [{ name: 'i', resources: { requests: { cpu: '200m' } } }] } });
  assert.equal(detailOf(() => evalIt([node({ cpu: '350m', memory: '4Gi', pods: '10' })], [server(), heavy])), 'insufficient-cpu');
  const ovh = pod('v', '1m', '1Mi', { spec: { overhead: { cpu: '200m' } } });
  assert.equal(detailOf(() => evalIt([node({ cpu: '350m', memory: '4Gi', pods: '10' })], [server(), ovh])), 'insufficient-cpu');
});

test('missing allocatable, missing node, ambiguous or absent Prometheus pod refuse', () => {
  const n = node();
  delete n.status.allocatable.pods;
  assert.equal(detailOf(() => evalIt([n], [server()])), 'allocatable-missing');
  assert.equal(detailOf(() => evalIt([], [server()])), 'node-missing');
  assert.equal(detailOf(() => evalIt([node()], [])), 'prometheus-pod-ambiguous');
  const second = { ...server(), metadata: { name: 'obs-prometheus-6f7d8-zzzzz', namespace: NS } };
  assert.equal(detailOf(() => evalIt([node()], [server(), second])), 'prometheus-pod-ambiguous');
  const unscheduled = { ...server(), spec: { ...server().spec, nodeName: undefined } };
  assert.equal(detailOf(() => evalIt([node()], [unscheduled])), 'prometheus-pod-unscheduled');
});

test('node NotReady, unschedulable, pressure, untolerated taint and selector mismatch refuse', () => {
  const notReady = node();
  notReady.status.conditions[0].status = 'Unknown';
  assert.equal(detailOf(() => evalIt([notReady], [server()])), 'node-unready');
  assert.equal(detailOf(() => evalIt([node({}, { spec: { unschedulable: true } })], [server()])), 'node-unschedulable');
  for (const i of [1, 2, 3]) {
    const p = node();
    p.status.conditions[i].status = 'True';
    assert.equal(detailOf(() => evalIt([p], [server()])), 'node-pressure');
  }
  const taint = { key: 'dedicated', value: 'db', effect: 'NoSchedule' };
  assert.equal(detailOf(() => evalIt([node({}, { spec: { taints: [taint] } })], [server()])), 'node-taint');
  // tolerated by every rendered template (Exists with key)
  const tol = { tolerations: [{ key: 'dedicated', operator: 'Exists' }] };
  const all = desiredBundle({ promSpec: tol });
  for (const r of all.releases) for (const d of r.documents) Object.assign(d.spec.template.spec, tol);
  assert.equal(evalIt([node({}, { spec: { taints: [taint] } })], [server()], all).ok, true);
  // Equal with the wrong value is not tolerated
  const wrong = desiredBundle();
  for (const r of wrong.releases) for (const d of r.documents) d.spec.template.spec.tolerations = [{ key: 'dedicated', value: 'web', effect: 'NoSchedule' }];
  assert.equal(detailOf(() => evalIt([node({}, { spec: { taints: [taint] } })], [server()], wrong)), 'node-taint');
  // nodeSelector
  const sel = desiredBundle();
  sel.releases[1].documents[0].spec.template.spec.nodeSelector = { zone: 'b' };
  assert.equal(detailOf(() => evalIt([node()], [server()], sel)), 'node-selector-mismatch');
  sel.releases[1].documents[0].spec.template.spec.nodeSelector = { zone: 'a' };
  assert.equal(evalIt([node()], [server()], sel).ok, true);
  // affinity forms are not evaluated
  const aff = desiredBundle();
  aff.releases[1].documents[0].spec.template.spec.affinity = { nodeAffinity: {} };
  assert.equal(detailOf(() => evalIt([node()], [server()], aff)), 'placement-unevaluable');
});

// ---- checkE2Capacity: identity, host memory and the bounded reads
const profileIdentity = { snapshotPath: '/tmp/snap', contextName: CTX, namespace: NS };
const meminfo = (mib) => ({ ok: true, stdout: `MemAvailable: ${mib * 1024} kB\n` });
const list = (items, metadata = {}) => ({ ok: true, stdout: JSON.stringify({ kind: 'List', items, metadata }), stderr: '', timedOut: false, missing: false });
function deps(over = {}) {
  const calls = [];
  return {
    calls,
    deps: {
      namespace: NS,
      expectedContextName: CTX,
      run: async () => meminfo(8192),
      observeRun: (cmd, args) => {
        calls.push([cmd, args]);
        return args.includes('nodes') ? list([node()]) : list([server()]);
      },
      ...over,
    },
  };
}

test('checkE2Capacity reads nodes and pods via the private snapshot and context', async () => {
  const { calls, deps: d } = deps();
  const r = await checkE2Capacity(profileIdentity, desiredBundle(), d);
  assert.equal(r.ok, true);
  assert.equal(calls.length, 2);
  for (const [cmd, args] of calls) {
    assert.equal(cmd, 'kubectl');
    assert.deepEqual(args.slice(0, 4), ['--kubeconfig', '/tmp/snap', '--context', CTX]);
    assert.equal(args[4], 'get');
  }
  assert.ok(calls[0][1].includes('nodes'));
  assert.ok(calls[1][1].includes('pods') && calls[1][1].includes('-A'));
});

test('host memory must be at least 4096 + 896 MiB', async () => {
  let h = deps({ run: async () => meminfo(4991) });
  assert.deepEqual(await checkE2Capacity(profileIdentity, desiredBundle(), h.deps), { ok: false, detail: 'insufficient-host-memory' });
  assert.equal(h.calls.length, 0);
  h = deps({ run: async () => meminfo(4992) });
  assert.equal((await checkE2Capacity(profileIdentity, desiredBundle(), h.deps)).ok, true);
  h = deps({ run: async () => ({ ok: false }) });
  assert.equal((await checkE2Capacity(profileIdentity, desiredBundle(), h.deps)).detail, 'host-memory-unreadable');
});

test('wrong identity or context, and a failing identity verifier, refuse before any read', async () => {
  let h = deps();
  assert.equal((await checkE2Capacity({ ...profileIdentity, contextName: 'kind-other' }, desiredBundle(), h.deps)).detail, 'identity-mismatch');
  assert.equal((await checkE2Capacity({ ...profileIdentity, namespace: 'other' }, desiredBundle(), h.deps)).detail, 'identity-mismatch');
  h = deps({ verifyIdentity: () => { throw new Error('uid'); } });
  assert.equal((await checkE2Capacity(profileIdentity, desiredBundle(), h.deps)).detail, 'identity-mismatch');
  assert.equal(h.calls.length, 0);
});

test('failed, forbidden, truncated, continued and empty reads refuse; nothing defaults to pass', async () => {
  const bads = [
    { ok: false, stdout: '', stderr: 'Forbidden', timedOut: false, missing: false },
    { ok: true, stdout: '{"kind":"List","items":[', stderr: '' },
    { ok: true, stdout: JSON.stringify({ kind: 'List', items: [], metadata: { continue: 'tok' } }) },
    { ok: true, stdout: JSON.stringify({ kind: 'List', items: [], metadata: { remainingItemCount: 3 } }) },
    { ok: true, stdout: JSON.stringify({ kind: 'Status', items: [] }) },
    { ok: true, stdout: '' },
    { ok: true, stdout: JSON.stringify({ kind: 'List', items: [] }), stderr: 'warning' },
    { ok: false, timedOut: true },
    { ok: false, missing: true },
    undefined,
    {},
  ];
  for (const bad of bads) {
    const r = await checkE2Capacity(profileIdentity, desiredBundle(), deps({ observeRun: () => bad }).deps);
    assert.equal(r.ok, false, JSON.stringify(bad));
  }
  const h = deps({ observeRun: (c, args) => (args.includes('nodes') ? list([node()]) : list([server()], { continue: 'x' })) });
  assert.equal((await checkE2Capacity(profileIdentity, desiredBundle(), h.deps)).detail, 'read-truncated');
});


test('Pod-level budgets and larger allocated requests are conservatively counted', () => {
  const spec = {
    containers: [{ name: 'c', resources: { requests: { cpu: '100m', memory: '64Mi' } } }],
    resources: { requests: { cpu: '200m', memory: '512Mi' } },
    overhead: { cpu: '5m', memory: '1Mi' },
  };
  assert.deepEqual(effectivePodRequest(spec), { cpu: 205n, mem: 513n * MIB });
  const status = { containerStatuses: [{ name: 'c', allocatedResources: { cpu: '300m', memory: '768Mi' } }] };
  assert.deepEqual(effectivePodRequest(spec, status), { cpu: 305n, mem: 769n * MIB });
  const neighbour = pod('budget', '1m', '1Mi', { spec: { resources: { requests: { cpu: '200m' } } } });
  assert.equal(detailOf(() => evalIt([node({ cpu: '350m' })], [server(), neighbour])), 'insufficient-cpu');
  assert.equal(detailOf(() => effectivePodRequest(spec, { conditions: [{ type: 'PodResizeInProgress', status: 'True' }] })), 'pod-resize-unevaluable');
  assert.equal(detailOf(() => effectivePodRequest({ containers: [] })), 'pod-spec-unreadable');
});
