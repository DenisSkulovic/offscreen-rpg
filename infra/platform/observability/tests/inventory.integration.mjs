import assert from 'node:assert/strict';
import { test } from 'vitest';
import { readKindProfile } from '../../../clusters/kind/manager/config.mjs';
import { collectInventory } from '../inventory.mjs';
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

test('wrong context refuses before any read', () => {
  const calls = [];
  const identity = { ...fakeIdentity(), contextName: 'kind-someone-else' };
  assert.throws(
    () => collectScoped(scopedHarness({ calls }), identity),
    /unreadable: context-mismatch/,
  );
  assert.equal(calls.length, 0);
});
