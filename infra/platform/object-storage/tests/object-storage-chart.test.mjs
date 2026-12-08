import assert from 'node:assert/strict';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runPlatformCommand } from '../../common/commands.mjs';
import {
  assertHelmAvailable,
  assertPlatformRenderRequest,
  lintPlatformChart,
  parseObjectStorageHelmDocuments,
  renderPlatformDocuments,
  resolvePlatformChartPath,
  resolvePlatformProfilePath,
} from '../../common/render.mjs';
import { readPlatformProfile } from '../../common/profile.mjs';

const commonRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../common',
);
const cliPath = join(commonRoot, 'cli.mjs');
const repoRoot = join(commonRoot, '../../..');

function findDoc(docs, kind, name) {
  return docs.find((doc) => doc.kind === kind && doc.metadata?.name === name);
}

function assertSyntheticNamespace(doc, profileId) {
  const profile = readPlatformProfile(profileId);
  assert.equal(doc.kind, 'Namespace');
  assert.equal(doc.metadata.name, profile.namespaces.objectStorage);
  assert.equal(doc.metadata.namespace, undefined);
  assert.deepEqual(doc.metadata.labels, {
    'offscreen.rpg/lab': 'disposable',
  });
}

function assertNoHelmHooksOrSecrets(docs) {
  for (const doc of docs) {
    assert.notEqual(doc.kind, 'Secret');
    const serialized = JSON.stringify(doc);
    assert.doesNotMatch(serialized, /"helm\.sh\/hook"/);
  }
}

test('helm is required for object-storage chart tests', () => {
  assertHelmAvailable();
});

const profileId = 'release';

test(`native object-storage public render sections for release`, () => {
  assertHelmAvailable();
  lintPlatformChart({ service: 'object-storage', profile: profileId });
  const all = renderPlatformDocuments({
    service: 'object-storage',
    profile: profileId,
    section: 'all',
  });
  assert.equal(all.length, 4);
  assertSyntheticNamespace(all[0], profileId);
  assertNoHelmHooksOrSecrets(all);

  const namespaceOnly = renderPlatformDocuments({
    service: 'object-storage',
    profile: profileId,
    section: 'namespace',
  });
  assert.equal(namespaceOnly.length, 1);
  assertSyntheticNamespace(namespaceOnly[0], profileId);

  const workloads = renderPlatformDocuments({
    service: 'object-storage',
    profile: profileId,
    section: 'workloads',
  });
  assert.equal(workloads.length, 3);
  const profile = readPlatformProfile(profileId);
  const expectedNs = profile.namespaces.objectStorage;
  for (const doc of workloads) {
    assert.equal(doc.metadata.namespace, expectedNs);
  }
  assert.ok(findDoc(workloads, 'Deployment', 'object-store'));
  assert.ok(findDoc(workloads, 'Service', 'object-store'));
  assert.ok(findDoc(workloads, 'PersistentVolumeClaim', 'object-store-data'));
  const pvc = findDoc(workloads, 'PersistentVolumeClaim', 'object-store-data');
  assert.equal(pvc.metadata.annotations['helm.sh/resource-policy'], 'keep');
});

test('native release deployment keeps probes and rejects S3_BUCKET bootstrap', () => {
  assertHelmAvailable();
  const docs = renderPlatformDocuments({
    service: 'object-storage',
    profile: 'release',
    section: 'workloads',
  });
  assertNoHelmHooksOrSecrets(docs);
  const deploy = findDoc(docs, 'Deployment', 'object-store');
  const container = deploy.spec.template.spec.containers[0];
  assert.ok(container.readinessProbe?.exec);
  assert.ok(container.livenessProbe?.exec);
  assert.equal(
    container.env.some((item) => item.name === 'S3_BUCKET'),
    false,
  );
  const pvc = findDoc(docs, 'PersistentVolumeClaim', 'object-store-data');
  assert.equal(pvc.spec.storageClassName, 'local-path');
  assert.equal(pvc.metadata.annotations['helm.sh/resource-policy'], 'keep');
  assert.deepEqual(pvc.metadata.labels, {
    app: 'object-store',
    'offscreen.rpg/lab': 'disposable',
  });
});

test('render path rejects unknown section and unsupported profile via cli', () => {
  assert.throws(
    () => assertPlatformRenderRequest('object-storage', 'release', 'cluster'),
    /unsupported section/,
  );
  const badSection = spawnSync(
    process.execPath,
    [cliPath, 'render', 'object-storage', 'release', 'broker'],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.notEqual(badSection.status, 0);
  assert.match(badSection.stderr, /unsupported section/);
  const badProfile = spawnSync(
    process.execPath,
    [cliPath, 'render', 'object-storage', 'staging', 'all'],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.notEqual(badProfile.status, 0);
  assert.match(badProfile.stderr, /unsupported profile/);
});

test('native chart rejects schema violations through public render', () => {
  assertHelmAvailable();
  assert.throws(
    () =>
      renderPlatformDocuments(
        { service: 'object-storage', profile: 'release', section: 'all' },
        { stdinOverlay: { unexpectedField: true } },
      ),
    /helm template failed/,
  );
  assert.throws(
    () =>
      renderPlatformDocuments(
        { service: 'object-storage', profile: 'release', section: 'all' },
        { stdinOverlay: { section: 'workloads' } },
      ),
    /helm template failed/,
  );
});

function rawNativeHelmStdout(profileId) {
  const chartPath = resolvePlatformChartPath('object-storage');
  const profilePath = resolvePlatformProfilePath('object-storage', profileId);
  const profile = readPlatformProfile(profileId);
  const result = runPlatformCommand(
    'helm',
    [
      'template',
      'platform-object-storage',
      chartPath,
      '-f',
      profilePath,
      '--namespace',
      profile.namespaces.objectStorage,
    ],
    { timeoutMs: 30_000 },
  );
  assert.equal(result.ok, true, result.stderr);
  return result.stdout ?? '';
}

test('parseObjectStorageHelmDocuments rejects malformed yaml and unexpected objects', () => {
  assertHelmAvailable();
  const profile = readPlatformProfile('release');
  const ns = profile.namespaces.objectStorage;
  assert.throws(
    () => parseObjectStorageHelmDocuments(':\ninvalid', 'release'),
    /malformed platform document/,
  );
  const extraConfig = `${rawNativeHelmStdout('release')}---
apiVersion: v1
kind: ConfigMap
metadata:
  name: unexpected
  namespace: ${ns}
`;
  assert.throws(
    () => parseObjectStorageHelmDocuments(extraConfig, 'release'),
    /unexpected platform resource identity/,
  );
});
