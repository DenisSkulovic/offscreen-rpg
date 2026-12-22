// Specification tests of the object storage platform: platform/object-storage/REQUIREMENTS.md (OS).
import assert from 'node:assert/strict';
import test from 'node:test';

import { NOT_BUILT, ofRelease, render } from '../../../tests/render.mjs';

// Every environment renders the same charts (KUB-2); the Kind environment is the one always present.
const environment = 'kind';
const docs = (values) =>
  ofRelease(render(environment, values), 'object-storage');
const KEYS = [
  'accessKeyId',
  'bucket',
  'endpoint',
  'forcePathStyle',
  'region',
  'secretAccessKey',
];

test(
  'OS-1 one S3-compatible server with persistent storage',
  NOT_BUILT('OS-1'),
  () => {
    const d = docs();
    assert.ok(
      d.some(
        (x) =>
          x.kind === 'PersistentVolumeClaim' || x.spec?.volumeClaimTemplates,
      ),
    );
  },
);

test(
  'OS-2 apply creates each consumer bucket and never deletes one',
  NOT_BUILT('OS-2'),
  () => {
    const text = JSON.stringify(
      docs({ 'objectStorage.buckets[0]': 'spec-bucket' }),
    );
    assert.match(text, /spec-bucket/);
    assert.doesNotMatch(text, /delete-bucket|rb s3:|bucket\.delete/i);
  },
);

test(
  'OS-4 bindings have the same keys in the cluster and outside it',
  NOT_BUILT('OS-4'),
  () => {
    const keysOf = (all) =>
      all
        .filter(
          (d) =>
            d.kind === 'Deployment' &&
            ['api', 'worker'].includes(d.metadata.name),
        )
        .flatMap((d) => d.spec.template.spec.containers[0].env ?? [])
        .filter((e) =>
          e.valueFrom?.secretKeyRef?.name?.startsWith('object-storage'),
        )
        .map((e) => e.valueFrom.secretKeyRef.key);
    const inside = new Set(keysOf(render(environment)));
    const outside = new Set(
      keysOf(
        render(environment, { 'services.objectStorage.mode': 'external' }),
      ),
    );
    assert.deepEqual([...inside].sort(), KEYS);
    assert.deepEqual([...outside].sort(), KEYS);
  },
);

test('OS-5 the endpoint is cluster-internal', NOT_BUILT('OS-5'), () => {
  for (const s of docs().filter((d) => d.kind === 'Service')) {
    assert.equal(s.spec.type ?? 'ClusterIP', 'ClusterIP', s.metadata.name);
  }
});

test(
  'OS-6 the release test checks one consumer credential and its isolation',
  NOT_BUILT('OS-6'),
  () => {
    assert.ok(
      docs().some((d) => d.metadata?.annotations?.['helm.sh/hook'] === 'test'),
    );
  },
);

test(
  'OS-7 the store volume is kept when the release is removed',
  NOT_BUILT('OS-7'),
  () => {
    for (const c of docs().filter((d) => d.kind === 'PersistentVolumeClaim')) {
      assert.equal(c.metadata.annotations?.['helm.sh/resource-policy'], 'keep');
    }
  },
);

test(
  'OS-8 expiry rules for a prefix come from values',
  NOT_BUILT('OS-8'),
  () => {
    const text = JSON.stringify(
      docs({
        'objectStorage.expiry[0].prefix': 'temporal/',
        'objectStorage.expiry[0].days': 9,
      }),
    );
    assert.match(text, /temporal\//);
    assert.match(text, /"?[Dd]ays"?\W+9/);
  },
);

test(
  'OS-9 no expiry rule covers the illustrations prefix',
  NOT_BUILT('OS-9'),
  () => {
    const text = JSON.stringify(docs());
    assert.doesNotMatch(text, /illustrations\//);
  },
);
