import assert from 'node:assert/strict';
import { test } from 'vitest';
import { loadOperationalArtifactSet } from '../artifacts.mjs';
import { ARTIFACT_HISTORY_ROWS } from '../artifact-history.mjs';
import { classifyOperationalInventory } from '../readiness.mjs';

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

const cache = new Map();
function base(row) {
  if (!cache.has(row)) cache.set(row, buildSnapshot(row));
  return clone(cache.get(row));
}
const row = (id) => ARTIFACT_HISTORY_ROWS.find((r) => r.id === id);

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
