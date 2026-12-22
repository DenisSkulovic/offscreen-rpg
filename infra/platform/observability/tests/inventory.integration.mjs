import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readKindProfile } from '../../../clusters/kind/manager/config.mjs';
import {
  buildHelmHistoryArgv,
  buildHelmListArgv,
  buildHelmManifestArgv,
  collectInventory,
  defaultReadPending,
  EXPECTED_HELM_RELEASES,
  LEGACY_DIRECT_OBJECTS,
  assessClusterBindingOwnership,
  lookupLegacyNamespacedObject,
  scopedObjectKey,
} from '../inventory.mjs';
import {
  classifyInventory,
  observeOperationalObservability,
} from '../readiness.mjs';
import { loadArtifacts } from '../artifacts.mjs';

const releaseKind = readKindProfile('release');

function fakeIdentity() {
  return {
    profileId: 'release',
    profile: { id: 'release' },
    contextName: releaseKind.contextName,
    clusterName: releaseKind.clusterName,
    namespace: 'offscreen-observability',
    snapshotPath: '/tmp/fake-kubeconfig',
    tuple: { targetNamespaceUid: null },
    cleanup: () => ({ ok: true }),
  };
}

function okJson(body) {
  return {
    ok: true,
    status: 0,
    stdout: JSON.stringify(body),
    stderr: '',
    timedOut: false,
    missing: false,
  };
}

// A kubectl that hangs until signalled and records a SIGTERM. The bounded
// observability read runner stops it with SIGKILL, so a recorded SIGTERM means
// the production default is some other runner.
function withHungKubectl(body) {
  const binDir = mkdtempSync(join(tmpdir(), 'obs-hung-kubectl-'));
  const marker = join(binDir, 'sigterm-received');
  const kubectl = join(binDir, 'kubectl');
  writeFileSync(
    kubectl,
    `#!${process.execPath}\n` +
      `process.on('SIGTERM', () => {\n` +
      `  require('node:fs').writeFileSync(${JSON.stringify(marker)}, '');\n` +
      '  process.exit(0);\n' +
      '});\n' +
      'setInterval(() => { void 0; }, 1000);\n',
  );
  chmodSync(kubectl, 0o755);
  const savedPath = process.env.PATH;
  process.env.PATH = binDir;
  try {
    body();
  } finally {
    process.env.PATH = savedPath;
    const receivedSigterm = existsSync(marker);
    rmSync(binDir, { recursive: true, force: true });
    assert.equal(receivedSigterm, false, 'kubectl received SIGTERM');
  }
}

test('collectInventory defaults to the SIGKILL read runner', () => {
  withHungKubectl(() => {
    assert.throws(
      () =>
        collectInventory(
          fakeIdentity(),
          { releases: [] },
          {
            deadline: Date.now() + 300,
            readPending: () => ({ pending: false, valid: true }),
          },
        ),
      /unreadable: timeout/,
    );
  });
});

test('operational observation defaults to the SIGKILL read runner', () => {
  withHungKubectl(() => {
    const result = observeOperationalObservability('release', {
      identity: fakeIdentity(),
      artifactSet: { desired: { releases: [] } },
      deadline: Date.now() + 300,
      readPending: () => ({ pending: false, valid: true }),
    });
    assert.equal(result.state, 'unreadable');
    assert.equal(result.detail, 'timeout');
  });
});

test('collectInventory floors a fractional remaining budget to whole milliseconds', () => {
  const timeouts = [];
  assert.throws(
    () =>
      collectInventory(
        fakeIdentity(),
        { releases: [] },
        {
          run: (_command, _args, options) => {
            timeouts.push(options.timeoutMs);
            throw new Error('stop after first command');
          },
          now: () => 1000.25,
          deadline: 1500.9,
          readPending: () => ({ pending: false, valid: true }),
        },
      ),
    /stop after first command/,
  );
  assert.deepEqual(timeouts, [500]);
});

test('collectInventory refuses before a command when under 1 ms remains', () => {
  let calls = 0;
  assert.throws(
    () =>
      collectInventory(
        fakeIdentity(),
        { releases: [] },
        {
          run: () => {
            calls += 1;
            return okJson({});
          },
          now: () => 1000.5,
          deadline: 1001,
          readPending: () => ({ pending: false, valid: true }),
        },
      ),
    /unreadable: timeout/,
  );
  assert.equal(calls, 0);
});

test('defaultReadPending reports real absence when pending file missing', () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'obs-pending-read-'));
  try {
    const pending = defaultReadPending(releaseKind.contextName, { stateRoot });
    assert.equal(pending.pending, false);
    assert.equal(pending.valid, true);
  } finally {
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

test('collectInventory records explicit namespace absence', () => {
  const identity = fakeIdentity();
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  const { run } = {
    run(command, args) {
      const joined = args.join(' ');
      if (
        command === 'kubectl' &&
        joined.includes('get') &&
        joined.includes('ignore-not-found')
      ) {
        return {
          ok: true,
          status: 0,
          stdout: '\n',
          stderr: '',
          timedOut: false,
          missing: false,
        };
      }
      if (command === 'kubectl' && args.includes('pv')) {
        assert.deepEqual(args.slice(0, 4), [
          '--kubeconfig',
          identity.snapshotPath,
          '--context',
          identity.contextName,
        ]);
        return okJson({ items: [] });
      }
      return {
        ok: false,
        status: 1,
        stdout: '',
        stderr: 'unexpected',
        timedOut: false,
        missing: false,
      };
    },
  };
  const snapshot = collectInventory(identity, artifacts, {
    run,
    now: () => 0,
    deadline: 60_000,
    readPending: () => ({ pending: false, valid: true }),
  });
  assert.equal(snapshot.namespace.absent, true);
  const classified = classifyInventory(
    { ...snapshot, profileId: 'release', pending: false, pendingValid: true },
    artifacts,
  );
  assert.equal(classified.state, 'absent');
});

test('collectInventory throws unreadable on pagination overflow', () => {
  const identity = fakeIdentity();
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  const huge = Array.from({ length: 100 }, (_, index) => ({
    kind: 'ConfigMap',
    metadata: {
      name: `cm-${index}`,
      uid: `uid-${index}`,
      namespace: identity.namespace,
    },
  }));
  const { run } = {
    run(command, args) {
      const resource = args[args.indexOf('get') + 1];
      if (
        command === 'kubectl' &&
        resource === 'namespace' &&
        args.includes(identity.namespace)
      ) {
        return okJson({
          apiVersion: 'v1',
          kind: 'Namespace',
          metadata: { name: identity.namespace, uid: 'ns-uid' },
        });
      }
      if (command === 'kubectl' && args.includes('ignore-not-found')) {
        return {
          ok: true,
          status: 0,
          stdout: '\n',
          stderr: '',
          timedOut: false,
          missing: false,
        };
      }
      if (resource === '--raw') {
        assert.deepEqual(args.slice(0, 4), [
          '--kubeconfig',
          identity.snapshotPath,
          '--context',
          identity.contextName,
        ]);
      }
      if (
        command === 'kubectl' &&
        resource === '--raw' &&
        args.some((arg) => arg.includes('/configmaps?'))
      ) {
        return okJson({
          items: huge,
          metadata: { continue: 'next' },
        });
      }
      if (command === 'kubectl' && args.includes('pv')) {
        return okJson({ items: [] });
      }
      if (command === 'helm') {
        return okJson([]);
      }
      if (command === 'kubectl') {
        return okJson({ items: [] });
      }
      return {
        ok: false,
        status: 1,
        stdout: '',
        stderr: 'x',
        timedOut: false,
        missing: false,
      };
    },
  };
  assert.throws(
    () =>
      collectInventory(identity, artifacts, {
        run,
        now: () => 0,
        deadline: 60_000,
      }),
    /unreadable: (pagination-overflow|total-overflow|pagination-invalid)/,
  );
});

test('classifyInventory refuses lone legacy configmap', () => {
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  const legacy = LEGACY_DIRECT_OBJECTS[0];
  const classified = classifyInventory(
    {
      profileId: 'release',
      namespace: { absent: false, uid: 'ns' },
      legacy: [{ ...legacy, namespace: 'offscreen-observability' }],
      objects: {},
      helmReleases: [],
      pending: false,
    },
    artifacts,
  );
  assert.equal(classified.state, 'legacy');
});

test('collectInventory forbidden list read throws unreadable', () => {
  const identity = fakeIdentity();
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  assert.throws(
    () =>
      collectInventory(identity, artifacts, {
        run: () => ({
          ok: false,
          status: 1,
          stdout: '',
          stderr: 'Forbidden',
          timedOut: false,
          missing: false,
        }),
        now: () => 0,
        deadline: 60_000,
      }),
    /unreadable:/,
  );
});

test('collectInventory deadline after first read throws unreadable', () => {
  const identity = fakeIdentity();
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  let reads = 0;
  assert.throws(
    () =>
      collectInventory(identity, artifacts, {
        run(command, args) {
          reads += 1;
          const resource = args[args.indexOf('get') + 1];
          if (reads === 1 && resource === 'namespace') {
            return okJson({
              apiVersion: 'v1',
              kind: 'Namespace',
              metadata: { name: identity.namespace, uid: 'ns-uid' },
            });
          }
          return {
            ok: true,
            status: 0,
            stdout: '{"items":[]}',
            stderr: '',
            timedOut: false,
            missing: false,
          };
        },
        now: () => (reads <= 1 ? 0 : 60_001),
        deadline: 60_000,
      }),
    /unreadable: deadline/,
  );
});

test('pending blocks absence even when namespace is missing', () => {
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  const classified = classifyInventory(
    {
      profileId: 'release',
      namespace: { absent: true },
      legacy: [],
      objects: {},
      helmReleases: [],
      pending: true,
    },
    artifacts,
  );
  assert.equal(classified.reasonCode, 'pending');
  assert.notEqual(classified.state, 'absent');
});

test('failed namespace read with empty streams never proves absence', () => {
  assert.throws(
    () =>
      collectInventory(
        fakeIdentity(),
        loadArtifacts('release', { verifyArchive: false }),
        {
          run: () => ({
            ok: false,
            status: 1,
            stdout: '',
            stderr: '',
            timedOut: false,
            missing: false,
          }),
          now: () => 0,
          deadline: 60_000,
        },
      ),
    /unreadable: namespace/,
  );
});

test('collectInventory follows encoded continuation and retains both pages', () => {
  const identity = fakeIdentity();
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  const token = 'page+/= &';
  const calls = [];
  const snapshot = collectInventory(identity, artifacts, {
    now: () => 0,
    deadline: 60_000,
    readPending: () => ({ pending: false, valid: true }),
    run(command, args) {
      if (command === 'helm') return okJson([]);
      if (args.includes('namespace')) {
        return okJson({
          kind: 'Namespace',
          metadata: { name: identity.namespace, uid: 'ns' },
        });
      }
      if (args.includes('--raw')) {
        const url = new URL(args.at(-1), 'https://example.invalid');
        assert.equal(url.searchParams.get('limit'), '100');
        if (url.pathname.endsWith('/configmaps')) {
          calls.push(url.searchParams.get('continue'));
          const second = calls.length === 2;
          return okJson({
            items: [
              {
                metadata: {
                  name: second ? 'b' : 'a',
                  namespace: identity.namespace,
                },
              },
            ],
            metadata: { continue: second ? '' : token },
          });
        }
        if (url.pathname.endsWith('/secrets')) {
          return okJson({
            items: [
              {
                metadata: {
                  name: 'obs-grafana-admin',
                  namespace: identity.namespace,
                },
                type: 'Opaque',
                data: { 'admin-user': 'YQ==', 'admin-password': 'Yg==' },
              },
            ],
            metadata: {},
          });
        }
        return okJson({ items: [], metadata: {} });
      }
      if (args.includes('pv')) return okJson({ items: [] });
      if (args.includes('--ignore-not-found'))
        return { ...okJson(null), stdout: '' };
      throw new Error('unexpected command');
    },
  });
  assert.deepEqual(calls, [null, token]);
  assert.ok(snapshot.objects['ConfigMap/a']);
  assert.ok(snapshot.objects['ConfigMap/b']);
  assert.deepEqual(snapshot.objects['Secret/obs-grafana-admin'].dataKeys, [
    'admin-password',
    'admin-user',
  ]);
  assert.equal(snapshot.objects['Secret/obs-grafana-admin'].apiVersion, 'v1');
  assert.equal(snapshot.objects['Secret/obs-grafana-admin'].data, undefined);
});

test('helm argv builders use exact frozen tokens', () => {
  const identity = fakeIdentity();
  assert.deepEqual(buildHelmListArgv(identity), [
    '--kubeconfig',
    identity.snapshotPath,
    '--kube-context',
    identity.contextName,
    'list',
    '-n',
    identity.namespace,
    '--all',
    '--max',
    '6',
    '--output',
    'json',
  ]);
  assert.deepEqual(buildHelmHistoryArgv(identity, 'obs-collector'), [
    '--kubeconfig',
    identity.snapshotPath,
    '--kube-context',
    identity.contextName,
    'history',
    'obs-collector',
    '-n',
    identity.namespace,
    '--max',
    '6',
    '--output',
    'json',
  ]);
  assert.deepEqual(buildHelmManifestArgv(identity, 'obs-collector', 2), [
    '--kubeconfig',
    identity.snapshotPath,
    '--kube-context',
    identity.contextName,
    'get',
    'manifest',
    'obs-collector',
    '-n',
    identity.namespace,
    '--revision',
    '2',
  ]);
});

const MIN_MANIFEST = `apiVersion: v1
kind: ConfigMap
metadata:
  name: probe
`;

function helmRowsFromArtifacts(artifacts, identity, revision = '1') {
  return artifacts.releases.map((release) => ({
    name: release.name,
    namespace: identity.namespace,
    revision,
    status: 'deployed',
    chart: `${release.chartName}-${release.chartVersion}`,
    app_version: release.appVersion,
  }));
}

function helmHistoryRow(release, revision = 1) {
  return {
    revision,
    status: revision === 1 ? 'deployed' : 'superseded',
    chart: `${release.chartName}-${release.chartVersion}`,
    app_version: release.appVersion,
  };
}

function namespacePresentHarness(identity, artifacts, helmHandler) {
  return (command, args) => {
    const resource = args[args.indexOf('get') + 1];
    if (command === 'kubectl' && resource === 'namespace') {
      return okJson({
        apiVersion: 'v1',
        kind: 'Namespace',
        metadata: { name: identity.namespace, uid: 'ns-uid' },
      });
    }
    if (command === 'kubectl' && args.includes('--ignore-not-found')) {
      return {
        ok: true,
        status: 0,
        stdout: '\n',
        stderr: '',
        timedOut: false,
        missing: false,
      };
    }
    if (command === 'kubectl' && resource === '--raw') {
      return okJson({ items: [], metadata: {} });
    }
    if (command === 'helm') {
      return helmHandler(command, args);
    }
    if (command === 'kubectl') {
      return okJson({ items: [] });
    }
    return {
      ok: false,
      status: 1,
      stdout: '',
      stderr: 'x',
      timedOut: false,
      missing: false,
    };
  };
}

test('collectInventory traces list history and manifest argv for known releases', () => {
  const identity = fakeIdentity();
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  const helmCalls = [];
  const snapshot = collectInventory(identity, artifacts, {
    now: () => 0,
    deadline: 60_000,
    readPending: () => ({ pending: false, valid: true }),
    run: namespacePresentHarness(identity, artifacts, (_command, args) => {
      helmCalls.push([...args]);
      if (args.includes('list')) {
        return okJson(helmRowsFromArtifacts(artifacts, identity));
      }
      if (args.includes('history')) {
        const releaseName = args[args.indexOf('history') + 1];
        const release = artifacts.releases.find(
          (row) => row.name === releaseName,
        );
        return okJson(release ? [helmHistoryRow(release)] : []);
      }
      return {
        ok: true,
        status: 0,
        stdout: MIN_MANIFEST,
        stderr: '',
        timedOut: false,
        missing: false,
      };
    }),
  });
  assert.equal(helmCalls.filter((args) => args.includes('list')).length, 1);
  assert.equal(
    helmCalls.filter((args) => args.includes('history')).length,
    EXPECTED_HELM_RELEASES.length,
  );
  assert.equal(
    helmCalls.filter((args) => args.includes('manifest')).length,
    EXPECTED_HELM_RELEASES.length,
  );
  assert.deepEqual(helmCalls[0], buildHelmListArgv(identity));
  assert.ok(
    helmCalls.some((args) =>
      deepStrictEqual(
        args,
        buildHelmManifestArgv(identity, 'obs-collector', 1),
      ),
    ),
  );
  assert.equal(
    Object.keys(snapshot.helmHistory).length,
    EXPECTED_HELM_RELEASES.length,
  );
  assert.equal(snapshot.helmManifests['obs-collector'].revision, '1');
  assert.ok(Array.isArray(snapshot.helmManifests['obs-collector'].documents));
  assert.equal(snapshot.helmManifests['obs-collector'].manifest, undefined);
});

function deepStrictEqual(left, right) {
  try {
    assert.deepStrictEqual(left, right);
    return true;
  } catch {
    return false;
  }
}

test('collectInventory rejects duplicate helm list rows', () => {
  const identity = fakeIdentity();
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  const rows = helmRowsFromArtifacts(artifacts, identity).slice(0, 1);
  rows.push({ ...rows[0] });
  assert.throws(
    () =>
      collectInventory(identity, artifacts, {
        now: () => 0,
        deadline: 60_000,
        run: namespacePresentHarness(identity, artifacts, (_c, args) =>
          args.includes('list')
            ? okJson(rows)
            : okJson([helmHistoryRow(artifacts.releases[0])]),
        ),
      }),
    /unreadable: helm-list-duplicate/,
  );
});

test('collectInventory rejects helm list wrong namespace', () => {
  const identity = fakeIdentity();
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  const rows = helmRowsFromArtifacts(artifacts, identity);
  rows[0] = { ...rows[0], namespace: 'foreign-ns' };
  assert.throws(
    () =>
      collectInventory(identity, artifacts, {
        now: () => 0,
        deadline: 60_000,
        run: namespacePresentHarness(identity, artifacts, (_c, args) =>
          args.includes('list')
            ? okJson(rows)
            : okJson([helmHistoryRow(artifacts.releases[0])]),
        ),
      }),
    /unreadable: helm-list-namespace/,
  );
});

test('collectInventory rejects helm list overflow and malformed response', () => {
  const identity = fakeIdentity();
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  const rows = helmRowsFromArtifacts(artifacts, identity);
  rows.push({
    name: 'extra-release',
    namespace: identity.namespace,
    revision: '1',
    status: 'deployed',
    chart: 'x-0.0.0',
    app_version: '1.0.0',
  });
  assert.throws(
    () =>
      collectInventory(identity, artifacts, {
        now: () => 0,
        deadline: 60_000,
        run: namespacePresentHarness(identity, artifacts, (_c, args) =>
          args.includes('list')
            ? okJson(rows)
            : okJson([helmHistoryRow(artifacts.releases[0])]),
        ),
      }),
    /unreadable: helm-list-overflow/,
  );
  assert.throws(
    () =>
      collectInventory(identity, artifacts, {
        now: () => 0,
        deadline: 60_000,
        run: namespacePresentHarness(identity, artifacts, () => ({
          ok: true,
          status: 0,
          stdout: '{}',
          stderr: '',
          timedOut: false,
          missing: false,
        })),
      }),
    /unreadable: helm-list-not-array/,
  );
});

test('collectInventory rejects empty or overflowing helm history', () => {
  const identity = fakeIdentity();
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  const listRows = helmRowsFromArtifacts(artifacts, identity).slice(0, 1);
  assert.throws(
    () =>
      collectInventory(identity, artifacts, {
        now: () => 0,
        deadline: 60_000,
        run: namespacePresentHarness(identity, artifacts, (_c, args) => {
          if (args.includes('list')) return okJson(listRows);
          if (args.includes('history')) return okJson([]);
          return {
            ok: true,
            status: 0,
            stdout: MIN_MANIFEST,
            stderr: '',
            timedOut: false,
            missing: false,
          };
        }),
      }),
    /unreadable: helm-history-empty/,
  );
  const manyHistory = Array.from({ length: 6 }, (_, index) => ({
    revision: index + 1,
    status: 'deployed',
    chart: listRows[0].chart,
    app_version: listRows[0].app_version,
  }));
  assert.throws(
    () =>
      collectInventory(identity, artifacts, {
        now: () => 0,
        deadline: 60_000,
        run: namespacePresentHarness(identity, artifacts, (_c, args) => {
          if (args.includes('list')) return okJson(listRows);
          if (args.includes('history')) return okJson(manyHistory);
          return {
            ok: true,
            status: 0,
            stdout: MIN_MANIFEST,
            stderr: '',
            timedOut: false,
            missing: false,
          };
        }),
      }),
    /unreadable: helm-history-overflow/,
  );
});

test('collectInventory rejects late deadline after successful helm read', () => {
  const identity = fakeIdentity();
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  let helmReads = 0;
  assert.throws(
    () =>
      collectInventory(identity, artifacts, {
        run: namespacePresentHarness(identity, artifacts, () => {
          helmReads += 1;
          return okJson(helmRowsFromArtifacts(artifacts, identity));
        }),
        now: () => (helmReads > 0 ? 60_001 : 0),
        deadline: 60_000,
      }),
    /unreadable: deadline/,
  );
});
const BINDING_SA = {
  'obs-kube-state-metrics': 'obs-kube-state-metrics',
  'obs-prometheus-kubelet': 'obs-prometheus',
};

function rbacObject(kind, name, overrides = {}) {
  const base = {
    apiVersion: 'rbac.authorization.k8s.io/v1',
    kind,
    metadata: { name, uid: `uid-${kind}-${name}` },
  };
  if (kind === 'ClusterRole') {
    base.rules = [{ apiGroups: [''], resources: ['pods'], verbs: ['get'] }];
  } else {
    base.roleRef = {
      apiGroup: 'rbac.authorization.k8s.io',
      kind: 'ClusterRole',
      name,
    };
    base.subjects = [
      {
        kind: 'ServiceAccount',
        name: BINDING_SA[name],
        namespace: 'offscreen-observability',
      },
    ];
  }
  return { ...base, ...overrides };
}

const NOT_FOUND = {
  ok: true,
  status: 0,
  stdout: '\n',
  stderr: '',
  timedOut: false,
  missing: false,
};

/** Namespace-aware fake. */
function scopedHarness({ namespaceAbsent = true, helm, calls }) {
  const identity = fakeIdentity();
  return (command, args) => {
    calls?.push([command, ...args]);
    const resource = args[args.indexOf('get') + 1];
    if (command === 'kubectl' && resource === 'namespace') {
      return namespaceAbsent
        ? NOT_FOUND
        : okJson({
            apiVersion: 'v1',
            kind: 'Namespace',
            metadata: { name: identity.namespace, uid: 'ns-uid' },
          });
    }
    if (command === 'kubectl' && resource === '--raw') {
      return okJson({ items: [], metadata: {} });
    }
    if (command === 'kubectl' && args.includes('--ignore-not-found')) {
      return NOT_FOUND;
    }
    if (command === 'helm' && helm) return helm(command, args);
    return okJson({ items: [] });
  };
}

function collectScoped(run, identity = fakeIdentity()) {
  const artifacts = loadArtifacts('release', { verifyArchive: false });
  return collectInventory(identity, artifacts, {
    run,
    now: () => 0,
    deadline: 60_000,
    readPending: () => ({ pending: false, valid: true }),
  });
}

test('scopedObjectKey requires a namespace except for explicit cluster RBAC', () => {
  assert.equal(scopedObjectKey('ns', 'Deployment', 'a'), 'ns/Deployment/a');
  assert.equal(
    scopedObjectKey('', 'ClusterRole', 'obs-prometheus-kubelet'),
    '/ClusterRole/obs-prometheus-kubelet',
  );
  assert.throws(() => scopedObjectKey('', 'Deployment', 'a'), /unreadable/);
  assert.throws(() => scopedObjectKey('ns', 'ClusterRole', 'a'), /unreadable/);
  assert.throws(() => scopedObjectKey('ns', 'Deployment', ''), /unreadable/);
});

test('legacy namespaced lookup adapter is retained alongside scoped keys', () => {
  const snapshot = collectScoped(
    scopedHarness({ namespaceAbsent: false, helm: () => okJson([]) }),
  );
  assert.equal(
    lookupLegacyNamespacedObject(snapshot, 'ConfigMap', 'x'),
    undefined,
  );
  assert.deepEqual(Object.keys(snapshot.objects), []);
  const withObject = {
    objects: { 'ConfigMap/x': { kind: 'ConfigMap' } },
  };
  assert.deepEqual(lookupLegacyNamespacedObject(withObject, 'ConfigMap', 'x'), {
    kind: 'ConfigMap',
  });
});

test('binding ownership assessment accepts exact and refuses foreign roleRef, subject and terminating', () => {
  const ns = 'offscreen-observability';
  const name = 'obs-prometheus-kubelet';
  const wrap = (object) => ({ absent: false, object });
  assert.deepEqual(
    assessClusterBindingOwnership(
      wrap(rbacObject('ClusterRoleBinding', name)),
      name,
      ns,
    ),
    { ok: true },
  );
  const foreignRef = rbacObject('ClusterRoleBinding', name, {
    roleRef: {
      apiGroup: 'rbac.authorization.k8s.io',
      kind: 'ClusterRole',
      name: 'cluster-admin',
    },
  });
  assert.equal(
    assessClusterBindingOwnership(wrap(foreignRef), name, ns).reason,
    'rbac-foreign-roleref',
  );
  const foreignSubject = rbacObject('ClusterRoleBinding', name, {
    subjects: [
      ...rbacObject('ClusterRoleBinding', name).subjects,
      { kind: 'ServiceAccount', name: 'intruder', namespace: 'other' },
    ],
  });
  assert.equal(
    assessClusterBindingOwnership(wrap(foreignSubject), name, ns).reason,
    'rbac-foreign-subject',
  );
  const wrongNs = assessClusterBindingOwnership(
    wrap(rbacObject('ClusterRoleBinding', name)),
    name,
    'other-namespace',
  );
  assert.equal(wrongNs.reason, 'rbac-foreign-subject');
  const terminating = rbacObject('ClusterRoleBinding', name);
  terminating.metadata.deletionTimestamp = '2026-11-28T00:00:00Z';
  assert.equal(
    assessClusterBindingOwnership(wrap(terminating), name, ns).reason,
    'rbac-terminating',
  );
  const noUid = rbacObject('ClusterRoleBinding', name);
  delete noUid.metadata.uid;
  assert.equal(
    assessClusterBindingOwnership(wrap(noUid), name, ns).reason,
    'rbac-uid',
  );
  assert.equal(
    assessClusterBindingOwnership({ absent: true }, name, ns).reason,
    'rbac-absent',
  );
  assert.equal(
    assessClusterBindingOwnership(wrap(foreignRef), 'someone-else', ns).reason,
    'rbac-unknown-identity',
  );
});

test('wrong context refuses before any read', () => {
  const calls = [];
  const identity = { ...fakeIdentity(), contextName: 'kind-someone-else' };
  assert.throws(
    () => collectScoped(scopedHarness({ calls }), identity),
    /unreadable: context-mismatch/,
  );
  assert.equal(calls.length, 0);
});

test('duplicate scoped identity refuses', () => {
  const dup = {
    kind: 'ConfigMap',
    metadata: { name: 'same', uid: 'u', namespace: 'offscreen-observability' },
  };
  const identity = fakeIdentity();
  const base = scopedHarness({ namespaceAbsent: false });
  assert.throws(
    () =>
      collectScoped((command, args) => {
        if (command === 'kubectl' && args.join(' ').includes('/configmaps?')) {
          return okJson({
            items: [dup, { ...dup, metadata: { ...dup.metadata, uid: 'u2' } }],
            metadata: {},
          });
        }
        return base(command, args);
      }, identity),
    /unreadable: duplicate-object/,
  );
});
