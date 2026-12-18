import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import process from 'node:process';
import { join } from 'node:path';
import test from 'node:test';
import { loadOperationalArtifactSet } from '../artifacts.mjs';
import { ARTIFACT_HISTORY_ROWS } from '../artifact-history.mjs';
import {
  assessHistoryShape,
  classifyOperationalInventory,
  observeOperationalObservability,
  verifyHistoryHelmRevisions,
  verifyHistoryHelmStorage,
  verifyHistoryRbac,
  verifyHistoryWorkloads,
} from '../readiness.mjs';

// Rendering tests elsewhere tamper with checked-in values files; serialize
// with the same process-lifetime lock the artifact tests use.
function acquireSourceTreeLock() {
  const dir = join(tmpdir(), 'offscreen-obs-artifact-tests.lock');
  const pidFile = join(dir, 'pid');
  for (;;) {
    try {
      mkdirSync(dir);
      writeFileSync(pidFile, String(process.pid));
      break;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      try {
        process.kill(Number(readFileSync(pidFile, 'utf8')), 0);
      } catch (probe) {
        if (probe?.code === 'ESRCH')
          rmSync(dir, { recursive: true, force: true });
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
}
acquireSourceTreeLock();

const RELEASE_SET = loadOperationalArtifactSet('release', {
  verifyArchive: false,
});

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
  const clusterScoped = doc.kind.startsWith('Cluster');
  const live = {
    apiVersion: doc.apiVersion,
    kind: doc.kind,
    metadata: {
      ...clone(doc.metadata),
      namespace: clusterScoped ? '' : ns,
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
    revs.forEach((entry, i) => {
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

  const clusterRbac = {};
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
      if (entry[1].startsWith('Cluster')) {
        add('', live);
        clusterRbac[`/${entry[1]}/${entry[3]}`] = {
          absent: false,
          object: live,
        };
      } else {
        add(ns, live);
      }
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
    clusterRbac,
    helmReleases,
    helmHistory,
    helmManifests,
    persistentVolumes,
  };
}

const ALL = (snapshot, row) => {
  const set = RELEASE_SET;
  return {
    revisions: verifyHistoryHelmRevisions(snapshot, set, row),
    storage: verifyHistoryHelmStorage(snapshot, set, row),
    rbac: verifyHistoryRbac(snapshot, set, row),
    workloads: verifyHistoryWorkloads(snapshot, set, row),
    shape: assessHistoryShape(snapshot, set, row),
  };
};

const cache = new Map();
function base(row) {
  if (!cache.has(row)) cache.set(row, buildSnapshot(row));
  return clone(cache.get(row));
}
const row = (id) => ARTIFACT_HISTORY_ROWS.find((r) => r.id === id);
const nsOf = (snapshot) => snapshot.helmReleases[0].namespace;
const key = (snapshot, kind, name) => `${nsOf(snapshot)}/${kind}/${name}`;

function dropScoped(snapshot, objectKey) {
  snapshot.scopedObjects = Object.fromEntries(
    Object.entries(snapshot.scopedObjects).filter(([k]) => k !== objectKey),
  );
}

function refuses(id, mutate, detail, which = 'shape') {
  const r = row(id);
  const snapshot = base(r);
  mutate(snapshot);
  const result = ALL(snapshot, r)[which];
  assert.equal(result.ok, false, `${id}: expected refusal ${detail}`);
  assert.match(String(result.detail), detail);
  if (which !== 'shape') {
    const shape = ALL(snapshot, r).shape;
    assert.equal(shape.ok, false, `${id}: shape must also refuse`);
  }
}

// -------------------------------------------------------------- positives
for (const r of ARTIFACT_HISTORY_ROWS) {
  test(`final row ${r.id} verifies exactly`, () => {
    const results = ALL(buildSnapshot(r), r);
    for (const [name, result] of Object.entries(results)) {
      assert.equal(result.ok, true, `${name}: ${result.detail}`);
    }
    assert.equal(results.shape.state, 'ready');
  });
}

test('only the exact frozen rows and known descriptors are accepted', () => {
  const r = row('release-e1');
  const snapshot = base(r);
  assert.match(
    verifyHistoryHelmRevisions(snapshot, RELEASE_SET, clone(r)).detail,
    /history-row-unknown/,
  );
  assert.match(
    verifyHistoryHelmRevisions(snapshot, { desired: null, admissible: [] }, r)
      .detail,
    /artifact-missing-release-e1/,
  );
  assert.match(
    verifyHistoryHelmRevisions(
      snapshot,
      { admissible: [RELEASE_SET.desired, { ...RELEASE_SET.desired }] },
      r,
    ).detail,
    /artifact-ambiguous/,
  );
  const unscoped = base(r);
  delete unscoped.scopedObjects;
  assert.match(
    verifyHistoryHelmStorage(unscoped, RELEASE_SET, r).detail,
    /scoped-objects-missing/,
  );
});

// ------------------------------------------- manifests: right numbers, wrong content
test('correct revision numbers with wrong current manifest refuse', () => {
  refuses(
    'release-e1',
    (s) => {
      s.helmManifests['obs-loki'].documents[0].metadata.name += 'x';
    },
    /manifest-content-obs-loki/,
    'revisions',
  );
  refuses(
    'release-e1',
    (s) => {
      s.helmManifests['obs-prometheus'].previousDocuments = [];
    },
    /manifest-previous-unexpected/,
    'revisions',
  );
});

test('history shape: contiguity, single deployed, pins', () => {
  const id = 'release-e1';
  refuses(
    id,
    (s) => {
      s.helmHistory['obs-prometheus'][0].revision = '3';
    },
    /helm-history-contiguous-obs-prometheus/,
    'revisions',
  );
  refuses(
    id,
    (s) => {
      s.helmHistory['obs-grafana'].pop();
    },
    /helm-history-length-obs-grafana/,
    'revisions',
  );
  refuses(
    id,
    (s) => {
      s.helmHistory['obs-grafana'][0].status = 'failed';
    },
    /helm-history-status-obs-grafana/,
    'revisions',
  );
  refuses(
    id,
    (s) => {
      s.helmHistory['obs-grafana'][0].chart = 'grafana-0.0.0';
    },
    /helm-history-pin-obs-grafana/,
    'revisions',
  );
  refuses(
    id,
    (s) => {
      s.helmReleases[1].revision = '3';
    },
    /helm-status-obs-prometheus/,
    'revisions',
  );
  refuses(
    id,
    (s) => {
      s.helmReleases[3].appVersion = '0.0.0';
    },
    /helm-pin-obs-loki/,
    'revisions',
  );
  refuses(
    id,
    (s) => {
      s.helmReleases.push({ ...s.helmReleases[0] });
    },
    /extra-helm-revision/,
    'revisions',
  );
  refuses(
    id,
    (s) => {
      s.helmReleases.pop();
    },
    /helm-release-count/,
    'revisions',
  );
});

// ------------------------------------------------------------ storage
test('storage bijection refuses wrong metadata, extra and missing Secrets', () => {
  const id = 'release-e1';
  const sec = (s, name) =>
    s.scopedObjects[key(s, 'Secret', `sh.helm.release.v1.${name}`)];
  refuses(
    id,
    (s) => {
      sec(s, 'obs-prometheus.v1').metadata.labels.status = 'superseded';
    },
    /helm-storage-metadata/,
    'storage',
  );
  refuses(
    id,
    (s) => {
      sec(s, 'obs-prometheus.v1').metadata.labels.version = '2';
    },
    /helm-storage-metadata/,
    'storage',
  );
  refuses(
    id,
    (s) => {
      sec(s, 'obs-collector.v1').type = 'Opaque';
    },
    /helm-storage-metadata/,
    'storage',
  );
  refuses(
    id,
    (s) => {
      sec(s, 'obs-collector.v1').dataKeys = ['release', 'x'];
    },
    /helm-storage-metadata/,
    'storage',
  );
  refuses(
    id,
    (s) => {
      sec(s, 'obs-loki.v1').metadata.labels.name = 'obs-tempo';
    },
    /helm-storage-metadata/,
    'storage',
  );
  refuses(
    id,
    (s) => {
      sec(s, 'obs-loki.v1').metadata.labels.extra = 'x';
    },
    /helm-storage-metadata/,
    'storage',
  );
  refuses(
    id,
    (s) => {
      sec(s, 'obs-loki.v1').metadata.deletionTimestamp = '2026-01-01T00:00:00Z';
    },
    /helm-storage-terminating/,
    'storage',
  );
  refuses(
    id,
    (s) => {
      delete sec(s, 'obs-tempo.v1').metadata.uid;
    },
    /helm-storage-metadata/,
    'storage',
  );
  refuses(
    id,
    (s) => {
      const secret = sec(s, 'obs-grafana.v1');
      secret.metadata.namespace = 'elsewhere';
      s.scopedObjects['elsewhere/Secret/sh.helm.release.v1.obs-grafana.v1'] =
        secret;
      dropScoped(s, key(s, 'Secret', 'sh.helm.release.v1.obs-grafana.v1'));
    },
    /scoped-identity-mismatch|helm-storage-namespace/,
    'storage',
  );
  refuses(
    id,
    (s) => {
      const extra = clone(sec(s, 'obs-tempo.v1'));
      extra.metadata.name = 'sh.helm.release.v1.obs-tempo.v2';
      s.scopedObjects[key(s, 'Secret', extra.metadata.name)] = extra;
    },
    /helm-storage-extra/,
    'storage',
  );
  refuses(
    id,
    (s) => {
      dropScoped(s, key(s, 'Secret', 'sh.helm.release.v1.obs-prometheus.v1'));
    },
    /helm-storage-missing-obs-prometheus-v1/,
    'storage',
  );
});

// ----------------------------------------------------------- workloads
test('runtime images, containers and descendants are exact', () => {
  const id = 'release-e1';
  const pod = (s, name) =>
    Object.values(s.scopedObjects).find(
      (o) => o.kind === 'Pod' && o.metadata.name.startsWith(name),
    );
  const wl = (s, kind, name) => s.scopedObjects[key(s, kind, name)];
  refuses(
    id,
    (s) => {
      pod(s, 'obs-collector').status.containerStatuses[0].imageID =
        'registry.example/unknown@sha256:' + 'a'.repeat(64);
    },
    /obs-collector-runtime-wrong-repository/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      const st = pod(s, 'obs-prometheus').status.containerStatuses[0];
      st.imageID = st.imageID.replace(
        /@sha256:.*/,
        '@sha256:' + 'b'.repeat(64),
      );
    },
    /obs-prometheus-runtime-child-or-wrong-digest/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      pod(s, 'obs-prometheus').spec.containers[0].image =
        'registry.example/unknown:1';
    },
    /obs-prometheus-pod-containers/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      wl(s, 'Deployment', 'obs-grafana').spec.template.spec.containers[0].name =
        'other';
    },
    /obs-grafana-containers/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      pod(s, 'obs-grafana').spec.containers.push({
        name: 'sidecar',
        image: 'x',
      });
    },
    /obs-grafana-pod-containers/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      pod(s, 'obs-collector').status.containerStatuses[0].ready = false;
    },
    /obs-collector-runtime-not-running-ready/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      pod(s, 'obs-collector').status.containerStatuses.push({
        name: 'x',
        ready: true,
      });
    },
    /obs-collector-runtime-status-count/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      dropScoped(
        s,
        Object.keys(s.scopedObjects).find((k) => k.includes('/Pod/obs-loki')),
      );
    },
    /obs-loki-missing-pod/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      dropScoped(s, key(s, 'Deployment', 'obs-grafana'));
    },
    /missing-workload-obs-grafana/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      wl(s, 'Deployment', 'obs-grafana').status.readyReplicas = 0;
    },
    /obs-grafana-stale-generation/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      const owner = pod(s, 'obs-tempo').metadata.ownerReferences[0];
      owner.uid = 'forged';
    },
    /obs-tempo-missing-pod/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      const stray = clone(pod(s, 'obs-grafana'));
      stray.metadata.name = 'stray';
      stray.metadata.ownerReferences = [];
      s.scopedObjects[key(s, 'Pod', 'stray')] = stray;
    },
    /unexpected-pod-stray/,
    'workloads',
  );
  refuses(
    id,
    (s) => {
      const extra = clone(wl(s, 'Deployment', 'obs-grafana'));
      extra.metadata.name = 'rogue';
      s.scopedObjects[key(s, 'Deployment', 'rogue')] = extra;
    },
    /unexpected-workload-rogue/,
    'workloads',
  );
});

// ---------------------------------------------------------------- RBAC
test('unexpected cluster RBAC refuses', () => {
  // Release owns no cluster RBAC.
  refuses(
    'release-e1',
    (s) => {
      s.scopedObjects['/ClusterRole/foreign-admin'] = {
        kind: 'ClusterRole',
        metadata: { name: 'foreign-admin' },
      };
    },
    /unexpected-rbac-foreign-admin/,
    'rbac',
  );
  refuses(
    'release-e1',
    (s) => {
      s.clusterRbac['/ClusterRole/foreign-admin'] = {
        absent: false,
        object: {},
      };
    },
    /unexpected-rbac/,
    'rbac',
  );
});

// -------------------------------------------------------- whole-row shape
test('whole-row shape refuses scope, inventory and ownership drift', () => {
  const id = 'release-e1';
  refuses(
    id,
    (s) => {
      s.namespace.absent = true;
    },
    /empty-namespace-present/,
  );
  refuses(
    id,
    (s) => {
      s.namespace.object.metadata.labels = {};
    },
    /namespace-owner-label/,
  );
  refuses(
    id,
    (s) => {
      dropScoped(s, key(s, 'Service', 'obs-grafana'));
    },
    /missing-obs-grafana/,
  );
  refuses(
    id,
    (s) => {
      s.scopedObjects[
        key(s, 'ConfigMap', 'obs-grafana')
      ].metadata.deletionTimestamp = 'now';
    },
    /terminating-resource/,
  );
  refuses(
    id,
    (s) => {
      delete s.scopedObjects[key(s, 'ConfigMap', 'obs-grafana')].metadata
        .annotations['meta.helm.sh/release-name'];
    },
    /helm-ownership-obs-grafana/,
  );
  refuses(
    id,
    (s) => {
      const c = clone(s.scopedObjects[key(s, 'ConfigMap', 'obs-grafana')]);
      c.metadata.name = 'foreign';
      s.scopedObjects[key(s, 'ConfigMap', 'foreign')] = c;
    },
    /ConfigMap\/foreign/,
  );
  refuses(
    id,
    (s) => {
      s.persistentVolumes[0].spec.claimRef.uid = 'other';
    },
    /pv-claimref/,
  );
  refuses(
    id,
    (s) => {
      s.scopedObjects[key(s, 'Secret', 'obs-grafana-admin')].dataKeys = [
        'admin-user',
      ];
    },
    /grafana-secret-key/,
  );
  refuses(
    id,
    (s) => {
      s.scopedObjects[key(s, 'Service', 'obs-loki-headless')].spec.clusterIP =
        '10.0.0.1';
    },
    /headless-obs-loki-headless/,
  );
});

// ------------------------------------------------ T03: operational
function operational(
  id,
  mutate = () => {
    void 0;
  },
) {
  const snapshot = base(row(id));
  snapshot.namespace.uid = 'ns-uid-1';
  snapshot.pending = false;
  snapshot.pendingValid = true;
  snapshot.legacy = [];
  mutate(snapshot);
  return snapshot;
}
const classify = (id, mutate) =>
  classifyOperationalInventory(operational(id, mutate), RELEASE_SET);

test('operational classification release-e1', () => {
  const result = classify('release-e1');
  assert.equal(result.state, 'ready');
  assert.equal(result.reasonCode, 'ready');
  assert.equal(result.historyId, 'release-e1');
  assert.equal(result.artifactId, 'release-e1');
  assert.equal(result.structuralReady, true);
  assert.equal(result.desiredConverged, true);
  assert.equal(result.artifacts.artifactId, 'release-e1');
});

test('operational classification refuses pending, unhealthy, foreign and ambiguous states', () => {
  const pending = classify('release-e1', (s) => {
    s.pending = true;
  });
  assert.equal(pending.reasonCode, 'pending');
  assert.equal(pending.pending, true);
  assert.equal(pending.structuralReady, false);
  assert.equal(pending.desiredConverged, false);
  assert.equal(pending.artifactId, null);
  assert.equal(
    classify('release-e1', (s) => {
      s.pendingValid = false;
    }).reasonCode,
    'pending',
  );
  const failed = classify('release-e1', (s) => {
    const k = Object.keys(s.scopedObjects).find((x) =>
      x.includes('/Deployment/obs-grafana'),
    );
    s.scopedObjects[k].status.availableReplicas = 0;
    s.scopedObjects[k].status.readyReplicas = 0;
  });
  assert.notEqual(failed.state, 'ready');
  assert.equal(failed.desiredConverged, false);
  const foreign = classify('release-e1', (s) => {
    s.namespace.object.metadata.labels = {};
  });
  assert.equal(foreign.state, 'foreign');
  assert.equal(foreign.desiredConverged, false);
  assert.equal(
    classifyOperationalInventory(null, RELEASE_SET).state,
    'unreadable',
  );
  // ambiguity: duplicate descriptor identity is refused, never matched
  const ambiguous = classifyOperationalInventory(operational('release-e1'), {
    ...RELEASE_SET,
    admissible: [...RELEASE_SET.admissible, { ...RELEASE_SET.desired }],
  });
  assert.notEqual(ambiguous.state, 'ready');
  assert.equal(ambiguous.artifactId, null);
});

test('absent namespace with an RBAC collision or clean state', () => {
  const absent = {
    profileId: 'release',
    namespace: { absent: true },
    scopedObjects: {},
    clusterRbac: {},
    helmReleases: [],
    persistentVolumes: [],
    pending: false,
    pendingValid: true,
  };
  assert.equal(
    classifyOperationalInventory(absent, RELEASE_SET).state,
    'absent',
  );
  const collide = {
    ...absent,
    clusterRbac: { '/ClusterRole/obs-kube-state-metrics': { absent: false } },
  };
  const result = classifyOperationalInventory(collide, RELEASE_SET);
  assert.equal(result.state, 'not-ready');
  assert.equal(result.detail, 'absent-rbac-collision');
});

test('operational facade carries artifact and history ids and refuses on recheck failure', () => {
  const result = observeOperationalObservability('release', {
    identity: {
      cleanup() {
        return { ok: true };
      },
      tuple: {},
    },
    artifactSet: RELEASE_SET,
    run: () => ({ ok: false, status: 1, stdout: '', stderr: '' }),
    now: () => 1000,
    deadline: 1000 + 5000,
  });
  assert.equal(result.state, 'unreadable');
  assert.equal(result.structuralReady, false);
  assert.equal(result.desiredConverged, false);
  assert.equal(result.artifactId, null);
});
