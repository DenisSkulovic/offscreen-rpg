import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  assertHelmAvailable,
  renderPlatformDocuments,
} from '../../common/render.mjs';

function findDoc(docs, kind, name) {
  return docs.find((doc) => doc.kind === kind && doc.metadata?.name === name);
}

function assertNoHelmHooksOrSecrets(docs) {
  for (const doc of docs) {
    assert.notEqual(doc.kind, 'Secret');
    const serialized = JSON.stringify(doc);
    assert.doesNotMatch(serialized, /"helm\.sh\/hook"/);
  }
}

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
