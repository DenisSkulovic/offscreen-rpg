import assert from 'node:assert/strict';
import { test } from 'vitest';
import { documentIdentity, parsePlatformDocuments } from '../render.mjs';

test('parsePlatformDocuments rejects malformed, duplicate, Secret, foreign namespace, and cluster metadata', () => {
  const okLine = JSON.stringify({
    apiVersion: 'v1',
    kind: 'Namespace',
    metadata: { name: 'lab-postgres' },
  });
  const docs = parsePlatformDocuments(`${okLine}\n`, {
    service: 'postgres',
    profile: 'release',
  });
  assert.equal(docs.length, 1);
  assert.throws(
    () =>
      parsePlatformDocuments('{not-json', {
        service: 'postgres',
        profile: 'release',
      }),
    /malformed platform document/,
  );
  assert.throws(
    () =>
      parsePlatformDocuments(`${okLine}\n${okLine}`, {
        service: 'postgres',
        profile: 'release',
      }),
    /duplicate platform identity/,
  );
  const secret = JSON.stringify({
    apiVersion: 'v1',
    kind: 'Secret',
    metadata: { name: 's', namespace: 'lab-postgres' },
  });
  assert.throws(
    () =>
      parsePlatformDocuments(`${secret}\n`, {
        service: 'postgres',
        profile: 'release',
      }),
    /secret documents are not allowed/,
  );
  const foreign = JSON.stringify({
    apiVersion: 'v1',
    kind: 'Deployment',
    metadata: { name: 'd', namespace: 'lab-edge' },
  });
  assert.throws(
    () =>
      parsePlatformDocuments(`${foreign}\n`, {
        service: 'postgres',
        profile: 'release',
      }),
    /not allowed/,
  );
  const clusterMeta = JSON.stringify({
    apiVersion: 'v1',
    kind: 'ConfigMap',
    metadata: {
      name: 'c',
      namespace: 'lab-postgres',
      clusterName: 'x',
    },
  });
  assert.throws(
    () =>
      parsePlatformDocuments(`${clusterMeta}\n`, {
        service: 'postgres',
        profile: 'release',
      }),
    /cluster metadata is not allowed/,
  );
  assert.equal(
    documentIdentity({
      kind: 'Deployment',
      metadata: { namespace: 'lab-postgres', name: 'x' },
    }),
    'Deployment/lab-postgres/x',
  );
});
