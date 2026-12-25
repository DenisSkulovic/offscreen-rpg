import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readPlatformProfile } from '../../common/profile.mjs';
import { expectedClusterSpec } from '../bootstrap/compatibility.mjs';
import { assessBaselineObservation } from '../bootstrap/observation.mjs';

function specimen() {
  const profile = readPlatformProfile('release');
  const ns = profile.namespaces.postgres;
  const name = 'lab-pg';
  const spec = expectedClusterSpec('release');
  spec.instances = 2;
  return {
    profile,
    operator: { state: 'ready' },
    namespace: {
      state: 'present',
      object: {
        apiVersion: 'v1',
        kind: 'Namespace',
        metadata: {
          name: ns,
          uid: 'ns-1',
          labels: { [profile.ownerLabel + '/lab']: profile.ownerValue },
        },
        status: { phase: 'Active' },
      },
    },
    cluster: {
      state: 'present',
      object: {
        apiVersion: 'postgresql.cnpg.io/v1',
        kind: 'Cluster',
        metadata: { name, namespace: ns, uid: 'pg-1' },
        spec,
        status: {
          instances: 2,
          readyInstances: 2,
          phase: 'Cluster in healthy state',
          currentPrimary: name + '-2',
          conditions: [{ type: 'Ready', status: 'True' }],
        },
      },
    },
  };
}

test('compatible topology preserves observed count', () => {
  const result = assessBaselineObservation(specimen());
  assert.deepEqual(result.refusals, []);
  assert.equal(result.namespace, 'compatible');
  assert.equal(result.cluster, 'ready');
  assert.equal(result.observedInstances, 2);
});
test('extra HBA, superuser access and storage changes refuse', () => {
  for (const alter of [
    (spec) => {
      spec.postgresql.pg_hba = ['host all all all trust'];
    },
    (spec) => {
      spec.enableSuperuserAccess = true;
    },
    (spec) => {
      spec.storage.size = '999Gi';
    },
  ]) {
    const observation = specimen();
    alter(observation.cluster.object.spec);
    assert.equal(
      assessBaselineObservation(observation).cluster,
      'incompatible',
    );
  }
});
test('missing namespace, foreign ownership and partial operator refuse', () => {
  for (const alter of [
    (observation) => {
      observation.namespace = { state: 'absent' };
    },
    (observation) => {
      observation.namespace.object.metadata.labels = {};
    },
    (observation) => {
      observation.operator.state = 'partial';
    },
  ]) {
    const observation = specimen();
    alter(observation);
    assert.ok(assessBaselineObservation(observation).refusals.length);
  }
});
