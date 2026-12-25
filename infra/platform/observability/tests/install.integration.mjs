import assert from 'node:assert/strict';
import process from 'node:process';
import { test } from 'vitest';

import { readKindProfile } from '../../../clusters/kind/manager/config.mjs';
import { readPlatformProfile } from '../../common/profile.mjs';
import { loadOperationalArtifactSet } from '../artifacts.mjs';
import { ARTIFACT_HISTORY_ROWS } from '../artifact-history.mjs';
import { GRAFANA_ADMIN_SECRET } from '../inventory.mjs';
import { runObservability, runObservabilityEnsure } from '../install.mjs';
const releaseKind = readKindProfile('release');
const releaseProfile = readPlatformProfile('release');
// -------------------------------------------------------------- fixtures
const ROLE_ORDER = ['collector', 'prometheus', 'grafana', 'loki', 'tempo'];
const clone = (v) => structuredClone(v);

function helmMeta(release, ns) {
  return {
    labels: { 'app.kubernetes.io/managed-by': 'Helm' },
    annotations: {
      'meta.helm.sh/release-name': release,
      'meta.helm.sh/release-namespace': ns,
    },
  };
}

function liveFromDoc(doc, release, ns, uid) {
  const meta = helmMeta(release, ns);
  const live = {
    apiVersion: doc.apiVersion,
    kind: doc.kind,
    metadata: {
      ...clone(doc.metadata),
      namespace: ns,
      uid,
      generation: 1,
      labels: { ...(doc.metadata?.labels ?? {}), ...meta.labels },
      annotations: {
        ...(doc.metadata?.annotations ?? {}),
        ...meta.annotations,
      },
    },
  };
  for (const key of [
    'spec',
    'data',
    'binaryData',
    'rules',
    'roleRef',
    'subjects',
  ]) {
    if (doc[key] !== undefined) live[key] = clone(doc[key]);
  }
  if (live.kind === 'Deployment' || live.kind === 'StatefulSet') {
    live.spec.replicas = live.spec.replicas ?? 1;
    const n = live.spec.replicas;
    live.status = {
      observedGeneration: 1,
      replicas: n,
      readyReplicas: n,
      availableReplicas: n,
      updatedReplicas: n,
      currentReplicas: n,
    };
  }
  if (live.kind === 'PersistentVolumeClaim') {
    live.status = { phase: 'Bound' };
  }
  return live;
}

const chartRef = (r) => `${r.chartName}-${r.chartVersion}`;

/** Build the exact snapshot a row describes, from its own descriptors. */
function buildSnapshot(row) {
  const set = RELEASE_SET;
  const bundles = new Map(
    [...set.admissible, set.desired]
      .filter(Boolean)
      .map((b) => [b.artifactId, b]),
  );
  const roles = Object.fromEntries(
    ROLE_ORDER.map((role) => [
      role,
      row.releases[role].map((id) => ({
        id,
        bundle: bundles.get(id),
        release: bundles.get(id).releases.find((r) => r.role === role),
      })),
    ]),
  );
  const profile = roles.collector[0].bundle.profile;
  const ns = profile.namespaces.observability;
  const scoped = {};
  const add = (namespace, object) => {
    scoped[`${namespace}/${object.kind}/${object.metadata.name}`] = object;
  };
  const helmReleases = [];
  const helmHistory = {};
  const helmManifests = {};
  for (const role of ROLE_ORDER) {
    const revs = roles[role];
    const last = revs[revs.length - 1].release;
    const n = revs.length;
    helmReleases.push({
      name: last.name,
      namespace: ns,
      revision: String(n),
      status: 'deployed',
      chart: chartRef(last),
      appVersion: last.appVersion,
    });
    helmHistory[last.name] = revs.map((entry, i) => ({
      revision: String(i + 1),
      status: i === n - 1 ? 'deployed' : 'superseded',
      chart: chartRef(entry.release),
      appVersion: entry.release.appVersion,
    }));
    helmManifests[last.name] = {
      revision: String(n),
      documents: clone(last.documents),
      ...(n === 2
        ? { previousDocuments: clone(revs[0].release.documents) }
        : {}),
    };
    revs.forEach((_entry, i) => {
      const name = `sh.helm.release.v1.${last.name}.v${i + 1}`;
      add(ns, {
        apiVersion: 'v1',
        kind: 'Secret',
        metadata: {
          name,
          namespace: ns,
          uid: `uid-${name}`,
          labels: {
            owner: 'helm',
            name: last.name,
            version: String(i + 1),
            status: i === n - 1 ? 'deployed' : 'superseded',
          },
        },
        type: 'helm.sh/release.v1',
        dataKeys: ['release'],
      });
    });
  }
  add(ns, {
    apiVersion: 'v1',
    kind: 'Secret',
    metadata: { name: 'obs-grafana-admin', namespace: ns, uid: 'uid-admin' },
    type: 'Opaque',
    dataKeys: ['admin-password', 'admin-user'],
  });

  const uids = {};
  for (const role of ROLE_ORDER) {
    const { bundle, release } = roles[role][roles[role].length - 1];
    for (const entry of bundle.expectedInventory.direct) {
      if (entry[4] !== release.name) continue;
      const doc = release.documents.find(
        (d) => d.kind === entry[1] && d.metadata.name === entry[3],
      );
      assert.ok(doc, `fixture doc ${entry[1]}/${entry[3]}`);
      const live = liveFromDoc(
        doc,
        release.name,
        ns,
        `uid-${entry[1]}-${entry[3]}`,
      );
      uids[`${entry[1]}/${entry[3]}`] = live.metadata.uid;
      add(ns, live);
    }
    for (const entry of bundle.expectedInventory.generatedClaims) {
      if (entry[4] !== release.name) continue;
      const uid = `uid-pvc-${entry[3]}`;
      uids[`PersistentVolumeClaim/${entry[3]}`] = uid;
      add(ns, {
        apiVersion: 'v1',
        kind: 'PersistentVolumeClaim',
        metadata: { name: entry[3], namespace: ns, uid },
        spec: { volumeName: `pv-${entry[3]}` },
        status: { phase: 'Bound' },
      });
    }
  }
  for (const role of ROLE_ORDER) {
    const { release } = roles[role][roles[role].length - 1];
    for (const [key, containers] of Object.entries(release.expectedWorkloads)) {
      const [, , kind, name] = key.split('/');
      const workload = scoped[`${ns}/${kind}/${name}`];
      let owner = workload;
      let podName = `${name}-0`;
      if (kind === 'Deployment') {
        const rsName = `${name}-6d4f8c9b7`;
        owner = {
          apiVersion: 'apps/v1',
          kind: 'ReplicaSet',
          metadata: {
            name: rsName,
            namespace: ns,
            uid: `uid-${rsName}`,
            ownerReferences: [
              {
                apiVersion: 'apps/v1',
                kind: 'Deployment',
                name,
                uid: workload.metadata.uid,
                controller: true,
              },
            ],
          },
        };
        add(ns, owner);
        podName = `${rsName}-k9x2p`;
      }
      add(ns, {
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: {
          name: podName,
          namespace: ns,
          uid: `uid-pod-${name}`,
          ownerReferences: [
            {
              apiVersion: 'apps/v1',
              kind: owner.kind,
              name: owner.metadata.name,
              uid: owner.metadata.uid,
              controller: true,
            },
          ],
        },
        spec: clone(workload.spec.template.spec),
        status: {
          phase: 'Running',
          containerStatuses: containers.map((c) => ({
            name: c.name,
            ready: true,
            state: { running: { startedAt: '2026-01-01T00:00:00Z' } },
            imageID: c.canonicalReference,
          })),
        },
      });
    }
  }
  const persistentVolumes = Object.entries(uids)
    .filter(([key]) => key.startsWith('PersistentVolumeClaim/'))
    .map(([key, uid]) => ({
      metadata: { name: `pv-${key.split('/')[1]}` },
      spec: { claimRef: { name: key.split('/')[1], namespace: ns, uid } },
    }));
  return {
    profileId: profile.id,
    namespace: {
      absent: false,
      object: {
        metadata: {
          name: ns,
          labels: { [profile.ownerLabel]: profile.ownerValue },
        },
      },
    },
    scopedObjects: scoped,
    clusterRbac: {},
    helmReleases,
    helmHistory,
    helmManifests,
    persistentVolumes,
  };
}

const RELEASE_SET = loadOperationalArtifactSet('release', {
  verifyArchive: false,
});
const artifacts = RELEASE_SET.desired;
const rowOf = (id) => ARTIFACT_HISTORY_ROWS.find((r) => r.id === id);

/** Exact snapshot for a history row, with the legacy keyed object map. */
function buildRowSnapshot(id) {
  const snap = buildSnapshot(rowOf(id));
  const ns = snap.namespace.object.metadata.name;
  const objects = {};
  for (const [key, object] of Object.entries(snap.scopedObjects)) {
    if (key.startsWith(`${ns}/`)) {
      objects[key.slice(ns.length + 1)] = object;
    }
  }
  return {
    ...snap,
    namespace: { ...snap.namespace, uid: 'uid-target-namespace' },
    objects,
    legacy: [],
    pending: false,
    pendingValid: true,
  };
}
const buildComplete = () => buildRowSnapshot('release-e1');

/**
 * @param {object} base
 */
function absentSnapshot(base = {}) {
  return {
    profileId: 'release',
    namespace: { absent: true },
    objects: {},
    helmReleases: [],
    helmManifests: {},
    scopedObjects: {},
    clusterRbac: {},
    persistentVolumes: [],
    legacy: [],
    pending: false,
    pendingValid: true,
    ...base,
  };
}

/**
 * @param {string[]} phases
 */
function snapshotForPhases(phases) {
  if (!phases.includes('namespace')) {
    return absentSnapshot();
  }
  const complete = buildComplete();
  /** @type {Record<string, object>} */
  const objects = {};
  const releaseNames = new Set(
    phases.filter((phase) => phase.startsWith('obs-')),
  );
  if (
    phases.includes('secret') &&
    complete.objects[`Secret/${GRAFANA_ADMIN_SECRET}`]
  ) {
    objects[`Secret/${GRAFANA_ADMIN_SECRET}`] =
      complete.objects[`Secret/${GRAFANA_ADMIN_SECRET}`];
  }
  for (const row of artifacts.expectedInventory.direct) {
    if (!releaseNames.has(row[4])) {
      continue;
    }
    const key = `${row[1]}/${row[3]}`;
    if (complete.objects[key]) {
      objects[key] = complete.objects[key];
    }
  }
  for (const row of artifacts.expectedInventory.generatedClaims) {
    if (!releaseNames.has(row[4])) {
      continue;
    }
    const key = `${row[1]}/${row[3]}`;
    if (complete.objects[key]) {
      objects[key] = complete.objects[key];
    }
  }
  if (releaseNames.size > 0) {
    for (const release of releaseNames) {
      const secretName = `sh.helm.release.v1.${release}.v1`;
      if (complete.objects[`Secret/${secretName}`]) {
        objects[`Secret/${secretName}`] =
          complete.objects[`Secret/${secretName}`];
      }
    }
  }
  return {
    ...complete,
    namespace: {
      absent: false,
      uid: complete.namespace.uid,
      object: {
        metadata: {
          name: releaseProfile.namespaces.observability,
          labels: {
            [releaseProfile.ownerLabel]: releaseProfile.ownerValue,
          },
        },
      },
    },
    objects,
    helmReleases: complete.helmReleases.filter((row) =>
      releaseNames.has(row.name),
    ),
    pending: false,
    pendingValid: true,
  };
}

const STAGED_NAMESPACE_UID = 'uid-target-namespace';

function namespaceCreateStdout(uid = STAGED_NAMESPACE_UID) {
  return JSON.stringify({
    kind: 'Namespace',
    metadata: {
      name: releaseProfile.namespaces.observability,
      uid,
      labels: { [releaseProfile.ownerLabel]: releaseProfile.ownerValue },
    },
    status: { phase: 'Active' },
  });
}

/**
 * @param {{
 *   failAt?: string,
 *   failHelmAt?: number,
 *   badNamespaceCreateStdout?: boolean,
 *   emptyNamespaceCreateStdout?: boolean,
 *   wrongNamespaceCreateUid?: string,
 *   failCustodyAdvanceAt?: string,
 *   timeoutAt?: string,
 *   closeUnconfirmed?: boolean,
 *   unknownAttempt?: boolean,
 *   cancelAfterFirst?: boolean,
 *   replacedBeforeClear?: boolean,
 *   calls?: { command: string, args: string[] }[],
 *   outputs?: string[],
 *   helmDurationMs?: number,
 * }} [options]
 */
function makeEnsureDeps(options = {}) {
  let phase = 0;
  /** @type {{ command: string, args: string[] }[]} */
  const calls = options.calls ?? [];
  const outputs = options.outputs ?? [];
  const pendingWrites = [];
  let clock = 0;
  // Real collection under the own custody reports the pending flags.
  const complete = {
    ...buildComplete(),
    pending: true,
    pendingValid: true,
  };
  const stages = [
    absentSnapshot(),
    snapshotForPhases(['namespace']),
    snapshotForPhases(['namespace', 'secret']),
    snapshotForPhases(['namespace', 'secret', 'obs-prometheus']),
    snapshotForPhases(['namespace', 'secret', 'obs-prometheus', 'obs-loki']),
    snapshotForPhases([
      'namespace',
      'secret',
      'obs-prometheus',
      'obs-loki',
      'obs-tempo',
    ]),
    snapshotForPhases([
      'namespace',
      'secret',
      'obs-prometheus',
      'obs-loki',
      'obs-tempo',
      'obs-collector',
    ]),
    complete,
  ];

  const identity = {
    profile: releaseProfile,
    profileId: 'release',
    contextName: releaseKind.contextName,
    clusterName: releaseProfile.clusterName,
    namespace: releaseProfile.namespaces.observability,
    snapshotPath: '/tmp/observability-fake-kubeconfig',
    tuple: {
      profileId: 'release',
      contextName: releaseKind.contextName,
      clusterName: releaseProfile.clusterName,
      port: 6443,
      dockerContext: 'ensure-fixture-ctx',
      dockerControlPlaneId: 'cp',
      dockerEndpointHost: 'unix:///var/run/docker.sock',
      caSha256:
        'a3b5c7d9e1f2031425364758697a8b9cadbecfd0e1f2a3b4c5d6e7f8091a2b3c',
      kubeSystemUid: 'kube-system',
      baselineUid: 'baseline',
      targetNamespaceUid: null,
    },
    cleanup: () => ({ ok: true }),
  };

  /** @type {Record<string, unknown> | null} */
  let stored = null;
  const custody = {
    fd: 9,
    mode: 'exclusive',
    pendingPath: '/tmp/observability-ensure-pending',
    lockDirectory: '/tmp',
    cancelled: false,
    cancel() {
      this.cancelled = true;
    },
    begin(record) {
      if (this.cancelled || stored) {
        throw new Error('begin refused');
      }
      stored = {
        schema: 2,
        operationId: '00000000-0000-4000-8000-000000000010',
        service: 'observability',
        context: releaseKind.contextName,
        start: '2026-11-27T00:00:00.000Z',
        operation: record.operation ?? 'ensure',
        phase: record.phase,
        tuple: globalThis.structuredClone(record.tuple),
        details: globalThis.structuredClone(record.details ?? {}),
      };
      pendingWrites.push(globalThis.structuredClone(stored));
    },
    advance(record) {
      if (this.cancelled || !stored) {
        throw new Error('advance refused');
      }
      if (options.failCustodyAdvanceAt === record.phase) {
        throw new Error('advance refused');
      }
      stored = {
        ...stored,
        phase: record.phase,
        tuple: globalThis.structuredClone(record.tuple),
        details: globalThis.structuredClone(record.details ?? {}),
      };
      pendingWrites.push(globalThis.structuredClone(stored));
    },
    assertOwnPending() {
      if (this.cancelled || !stored) {
        throw new Error('pending record is not owned');
      }
      return globalThis.structuredClone(stored);
    },
    clear() {
      if (this.cancelled || !stored || options.replacedBeforeClear) {
        throw new Error('clear refused');
      }
      stored = null;
    },
    close() {
      void 0;
    },
  };

  return {
    pendingWrites,
    custody,
    artifactSet: RELEASE_SET,
    finalObservation: () => ({ snapshot: complete }),
    verifyArchive: false,
    now: () => clock,
    captureIdentity: async () => identity,
    acquireCustody: async () => custody,
    readPending: () =>
      stored ? { pending: true, valid: true } : { pending: false, valid: true },
    collectInventorySnapshot: () => stages[Math.min(phase, stages.length - 1)],
    recheckIdentity: (bound, { expectedNamespaceUid }) => {
      const observed = stages[Math.min(phase, stages.length - 1)].namespace;
      const uid = observed.absent ? null : observed.uid;
      return {
        ok:
          expectedNamespaceUid === uid &&
          bound.tuple.targetNamespaceUid === uid,
        reason: 'namespace-uid-changed',
      };
    },
    runMutation: async (command, args) => {
      calls.push({ command, args: args.slice() });
      if (options.cancelAfterFirst && calls.length === 1) {
        custody.cancel();
        return {
          ok: false,
          stdout: '',
          exitCode: null,
          signal: null,
          timedOut: false,
          cancelled: true,
          attempted: true,
          closeUnconfirmed: false,
        };
      }
      if (options.closeUnconfirmed && calls.length === 1) {
        return {
          ok: false,
          stdout: '',
          exitCode: null,
          signal: null,
          timedOut: false,
          cancelled: false,
          attempted: true,
          closeUnconfirmed: true,
        };
      }
      if (options.unknownAttempt && calls.length === 1) {
        return {
          ok: false,
          stdout: '',
          exitCode: null,
          signal: null,
          timedOut: false,
          cancelled: false,
          attempted: true,
          closeUnconfirmed: false,
        };
      }
      if (options.timeoutAt === 'namespace' && calls.length === 1) {
        return {
          ok: false,
          stdout: '',
          exitCode: null,
          signal: 'SIGKILL',
          timedOut: true,
          cancelled: false,
          attempted: true,
          closeUnconfirmed: false,
        };
      }
      if (
        options.failAt &&
        calls.length === 1 &&
        options.failAt === 'namespace'
      ) {
        return {
          ok: false,
          stdout: '',
          exitCode: 1,
          signal: null,
          timedOut: false,
        };
      }
      if (command === 'helm' && options.failHelmAt != null) {
        const helmCalls = calls.filter(
          (call) => call.command === 'helm',
        ).length;
        if (helmCalls === options.failHelmAt) {
          return {
            ok: false,
            stdout: '',
            exitCode: 1,
            signal: null,
            timedOut: false,
          };
        }
      }
      if (command === 'helm') {
        const slowMs = options.helmDurationMs ?? 1;
        clock += slowMs;
      } else {
        clock += 1;
      }
      phase += 1;
      outputs.push(`${command} ${args.join(' ')}`);
      const kubectlCreates = calls.filter(
        (call) => call.command === 'kubectl' && call.args.includes('create'),
      ).length;
      const isNamespaceCreate =
        command === 'kubectl' &&
        args.includes('create') &&
        kubectlCreates === 1;
      let stdout = '';
      if (isNamespaceCreate) {
        if (options.badNamespaceCreateStdout) {
          stdout = 'not-json';
        } else if (options.emptyNamespaceCreateStdout) {
          stdout = '';
        } else {
          const uid = options.wrongNamespaceCreateUid ?? STAGED_NAMESPACE_UID;
          stdout = namespaceCreateStdout(uid);
        }
      }
      return {
        ok: true,
        stdout,
        exitCode: 0,
        signal: null,
        timedOut: false,
      };
    },
    get calls() {
      return calls;
    },
    advanceClock(ms) {
      clock += ms;
    },
    get clock() {
      return clock;
    },
  };
}

test('ensure refuses missing authorization before lock', async () => {
  const prior = process.env.OFFSCREEN_OBSERVABILITY_ENSURE;
  delete process.env.OFFSCREEN_OBSERVABILITY_ENSURE;
  try {
    const receipt = await runObservabilityEnsure(
      'release',
      releaseKind.contextName,
      {
        verifyArchive: false,
        captureIdentity: async () => {
          throw new Error('should not capture');
        },
      },
    );
    assert.equal(receipt.reasonCode, 'ensure-not-authorized');
    assert.equal(receipt.mutation, 'none');
  } finally {
    if (prior === undefined) {
      delete process.env.OFFSCREEN_OBSERVABILITY_ENSURE;
    } else {
      process.env.OFFSCREEN_OBSERVABILITY_ENSURE = prior;
    }
  }
});

test('ensure output never contains generated admin secret material', async () => {
  const prior = process.env.OFFSCREEN_OBSERVABILITY_ENSURE;
  process.env.OFFSCREEN_OBSERVABILITY_ENSURE = 'authorized';
  try {
    const deps = makeEnsureDeps();
    const receipt = await runObservabilityEnsure(
      'release',
      releaseKind.contextName,
      deps,
    );
    const joined = JSON.stringify(receipt);
    for (const call of deps.calls) {
      assert.ok(!call.args.some((arg) => arg.includes('admin-password=')));
    }
    assert.ok(!joined.includes('admin-password'));
    if (receipt.ok) {
      assert.equal(receipt.mutation, 'confirmed');
    }
  } finally {
    if (prior === undefined) {
      delete process.env.OFFSCREEN_OBSERVABILITY_ENSURE;
    } else {
      process.env.OFFSCREEN_OBSERVABILITY_ENSURE = prior;
    }
  }
});

test('stale identity is refused before writes proceed', async () => {
  const prior = process.env.OFFSCREEN_OBSERVABILITY_ENSURE;
  process.env.OFFSCREEN_OBSERVABILITY_ENSURE = 'authorized';
  try {
    const deps = makeEnsureDeps();
    let recheckCount = 0;
    deps.recheckIdentity = () => {
      recheckCount += 1;
      if (recheckCount === 1) {
        return { ok: true };
      }
      return { ok: false, reason: 'identity-changed' };
    };
    const receipt = await runObservabilityEnsure(
      'release',
      releaseKind.contextName,
      deps,
    );
    assert.equal(receipt.reasonCode, 'identity-changed');
    assert.equal(deps.calls.length, 1);
  } finally {
    if (prior === undefined) {
      delete process.env.OFFSCREEN_OBSERVABILITY_ENSURE;
    } else {
      process.env.OFFSCREEN_OBSERVABILITY_ENSURE = prior;
    }
  }
});

test('plan and status stay read-only', async () => {
  const receipt = await runObservability('plan', 'release', 'kind-other', {
    verifyArchive: false,
    run: () => {
      throw new Error('plan must not invoke cluster IO');
    },
  });
  assert.equal(receipt.reasonCode, 'context-mismatch');
  assert.equal(receipt.mutation, 'none');
});

// ---------------------------------------------------------------- OBS-E2-10 T01
async function ensure(
  options = {},
  tweak = () => {
    void 0;
  },
) {
  const prior = process.env.OFFSCREEN_OBSERVABILITY_ENSURE;
  process.env.OFFSCREEN_OBSERVABILITY_ENSURE = 'authorized';
  try {
    const deps = makeEnsureDeps(options);
    tweak(deps);
    const receipt = await runObservabilityEnsure(
      'release',
      releaseKind.contextName,
      deps,
    );
    return { deps, receipt };
  } finally {
    if (prior === undefined) delete process.env.OFFSCREEN_OBSERVABILITY_ENSURE;
    else process.env.OFFSCREEN_OBSERVABILITY_ENSURE = prior;
  }
}

const GROUP_KEYS = [
  'artifactId',
  'historyId',
  'structuralReady',
  'desiredConverged',
];
const groupOf = (receipt) =>
  Object.fromEntries(GROUP_KEYS.map((k) => [k, receipt[k]]));

test('exact release shape is a no-op with converged group; no writes', async () => {
  const { deps, receipt } = await ensure({}, (d) => {
    d.collectInventorySnapshot = () => buildComplete();
  });
  assert.equal(receipt.ok, true);
  assert.equal(receipt.mutation, 'none');
  assert.deepEqual(groupOf(receipt), {
    artifactId: 'release-e1',
    historyId: 'release-e1',
    structuralReady: true,
    desiredConverged: true,
  });
  assert.equal(deps.calls.length, 0);
  assert.equal(deps.pendingWrites.length, 0);
});

test('pending and unmatched inventories refuse without writes', async () => {
  for (const snapshot of [
    { ...buildComplete(), pending: true, pendingValid: true },
    { ...buildComplete(), pending: true, pendingValid: false },
    { ...buildComplete(), legacy: [{ name: 'obs-old' }] },
  ]) {
    const { deps, receipt } = await ensure({}, (d) => {
      d.collectInventorySnapshot = () => snapshot;
    });
    assert.equal(receipt.ok, false);
    assert.equal(receipt.mutation, 'none');
    assert.equal(deps.calls.length, 0);
    assert.equal(deps.pendingWrites.length, 0);
    assert.equal(receipt.desiredConverged, false);
  }
});

test('named cluster RBAC collision refuses before namespace creation', async () => {
  const collide = (snapshot) => ({
    ...snapshot,
    clusterRbac: {
      '/ClusterRole/obs-kube-state-metrics': { absent: false, object: {} },
    },
  });
  const atAdmission = await ensure({}, (d) => {
    d.collectInventorySnapshot = () => collide(absentSnapshot());
  });
  assert.equal(atAdmission.receipt.ok, false);
  assert.equal(atAdmission.receipt.mutation, 'none');
  assert.equal(atAdmission.deps.calls.length, 0);
  assert.equal(atAdmission.deps.pendingWrites.length, 0);

  // Appears between admission and the namespace write: no begin, no create.
  let reads = 0;
  const late = await ensure({}, (d) => {
    d.collectInventorySnapshot = () => {
      reads += 1;
      return reads === 1 ? absentSnapshot() : collide(absentSnapshot());
    };
  });
  assert.equal(late.receipt.ok, false);
  assert.equal(late.receipt.mutation, 'none');
  assert.equal(late.receipt.pending, false);
  assert.equal(late.deps.calls.length, 0);
  assert.equal(late.deps.pendingWrites.length, 0);
});

// ---------------------------------------------------------------- OBS-E2-10 T02
