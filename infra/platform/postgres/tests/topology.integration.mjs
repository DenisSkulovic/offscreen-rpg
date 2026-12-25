import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';
import { runPlatformCommand } from '../../common/commands.mjs';
import { readPlatformProfile } from '../../common/profile.mjs';
import { renderPlatformDocuments } from '../../common/render.mjs';
import {
  CNPG_HEALTHY_PHASE,
  buildInstancesCasPatch,
  ensureCnpgTopology,
  ensureOwnedCnpgTopology,
  planCnpgTopology,
  planOwnedCnpgTopology,
} from '../topology.mjs';
import { RELEASE_CNPG_CLUSTER, parseCnpgPin } from '../config.mjs';
import { RELEASE_CNPG_CONTEXT } from '../release-install.mjs';

const postgresRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const pin = parseCnpgPin(
  readFileSync(join(postgresRoot, 'operator.pin'), 'utf8'),
);

function helmRun(command, args, options) {
  if (command !== 'helm') {
    return {
      ok: false,
      status: 1,
      stdout: '',
      stderr: 'unexpected command',
      timedOut: false,
      missing: false,
    };
  }
  return runPlatformCommand(command, args, options);
}

function renderedCluster(profile) {
  return renderPlatformDocuments(
    { service: 'postgres', profile, section: 'cluster' },
    { run: helmRun },
  )[0];
}

function healthyClusterStatus(instances) {
  return {
    instances,
    readyInstances: instances,
    phase: CNPG_HEALTHY_PHASE,
    conditions: [{ type: 'Ready', status: 'True' }],
    currentPrimary: `pg-${instances}-primary`,
  };
}

function operatorObject() {
  return {
    spec: {
      template: { spec: { containers: [{ image: pin.operatorImage }] } },
    },
    status: { conditions: [{ type: 'Available', status: 'True' }] },
  };
}

function buildObservation(profile, instances, overrides = {}) {
  const expected = renderedCluster(profile);
  const cluster = {
    ...expected,
    metadata: {
      ...expected.metadata,
      uid: 'cluster-uid-1',
      resourceVersion: 'rv-10',
    },
    spec: { ...expected.spec, instances },
    status: healthyClusterStatus(instances),
  };
  return {
    env: profile,
    kindClusterName: 'offscreen-release',
    target: {
      ok: true,
      profileId: profile,
      clusterName: 'offscreen-release',
      contextName: RELEASE_CNPG_CONTEXT,
    },
    targetError: null,
    postgresNamespace: {
      metadata: {
        uid: 'postgres-ns-1',
        labels: { 'offscreen.rpg/lab': 'disposable' },
      },
    },
    crdPresent: true,
    operator: operatorObject(),
    operatorAvailable: true,
    pin,
    expectedCluster: expected,
    cluster,
    clusterIdentity: 'compatible',
    memoryMiB: 16384,
    unreadable: [],
    ...overrides,
  };
}

test('buildInstancesCasPatch includes uid, resourceVersion, and current count', () => {
  const patch = buildInstancesCasPatch('uid-1', 'rv-9', 2, 3);
  assert.equal(patch.length, 4);
  assert.deepEqual(patch[0], {
    op: 'test',
    path: '/metadata/uid',
    value: 'uid-1',
  });
  assert.deepEqual(patch[2], {
    op: 'test',
    path: '/spec/instances',
    value: 2,
  });
  assert.deepEqual(patch[3], {
    op: 'replace',
    path: '/spec/instances',
    value: 3,
  });
});

test('planCnpgTopology refuses postgres namespace owner mismatch', () => {
  const request = {
    command: 'plan',
    env: 'release',
    clusterName: RELEASE_CNPG_CLUSTER,
    instances: 2,
    allowScaleDown: false,
  };
  const plan = planCnpgTopology(
    request,
    buildObservation('release', 1, {
      postgresNamespace: {
        metadata: {
          uid: 'postgres-ns-1',
          labels: { 'offscreen.rpg/lab': 'foreign' },
        },
      },
    }),
  );
  assert.equal(plan.ok, false);
  assert.ok(
    plan.refusals.some(
      (item) => item.id === 'postgres-namespace-owner-mismatch',
    ),
    'owner mismatch',
  );
});

function buildOwnedObservation(
  profile,
  ownerId,
  clusterName,
  instances,
  overrides = {},
) {
  const expected = renderedCluster(profile);
  const platform = readPlatformProfile(profile);
  const namespaceName = `offscreen-pg-${ownerId}`;
  const ownerLabelKey = `${platform.ownerLabel}/owner`;
  const labels = {
    [ownerLabelKey]: platform.ownerValue,
    'offscreen.rpg/pg-experiment': ownerId,
  };
  const cluster = {
    ...expected,
    metadata: {
      ...expected.metadata,
      name: clusterName,
      namespace: namespaceName,
      uid: 'owned-cluster-uid',
      resourceVersion: 'owned-rv-1',
      labels,
    },
    spec: { ...expected.spec, instances },
    status: healthyClusterStatus(instances),
  };
  const expectedCluster = structuredClone(cluster);
  delete expectedCluster.status;
  return {
    env: profile,
    ownerId,
    clusterName,
    namespaceName,
    kindClusterName: 'offscreen-release',
    target: {
      ok: true,
      profileId: profile,
      clusterName: 'offscreen-release',
      contextName: RELEASE_CNPG_CONTEXT,
    },
    targetError: null,
    ownedNamespace: {
      metadata: { uid: 'owned-ns-uid', labels, name: namespaceName },
    },
    namespaceOwnership: 'owned',
    crdPresent: true,
    operator: operatorObject(),
    operatorAvailable: true,
    pin,
    expectedCluster,
    cluster,
    clusterIdentity: 'compatible',
    memoryMiB: 16384,
    unreadable: [],
    ...overrides,
  };
}

test('ensureCnpgTopology refuses scale-down without flag and wrong confirm context', () => {
  const request = {
    command: 'ensure',
    env: 'release',
    clusterName: RELEASE_CNPG_CLUSTER,
    instances: 1,
    confirmContext: 'wrong-context',
    allowScaleDown: false,
  };
  const refused = ensureCnpgTopology(
    request,
    buildObservation('release', 2),
    {},
  );
  assert.equal(refused.ok, false);
  assert.equal(refused.refusals[0].id, 'confirm-context-mismatch');

  const downscale = ensureCnpgTopology(
    {
      ...request,
      confirmContext: RELEASE_CNPG_CONTEXT,
      instances: 1,
    },
    buildObservation('release', 2),
    {},
  );
  assert.equal(downscale.ok, false);
  assert.equal(downscale.refusals[0].id, 'scale-down-not-allowed');
});

test('owned ensure refuses wrong context operator conflict and partial create', () => {
  const ownerId = 'run02';
  const clusterName = 'pg-run02';
  const request = {
    command: 'ensure',
    env: 'release',
    ownerId,
    clusterName,
    instances: 2,
    confirmContext: 'kind-wrong',
    allowScaleDown: false,
  };
  const obs = buildOwnedObservation('release', ownerId, clusterName, 1, {
    namespaceOwnership: 'absent',
    ownedNamespace: null,
    cluster: null,
    clusterIdentity: 'absent',
  });
  const wrongContext = ensureOwnedCnpgTopology(request, obs, {});
  assert.equal(wrongContext.refusals[0].id, 'confirm-context-mismatch');

  const noOperator = planOwnedCnpgTopology(
    {
      command: 'plan',
      env: 'release',
      ownerId,
      clusterName,
      instances: 2,
      allowScaleDown: false,
    },
    buildOwnedObservation('release', ownerId, clusterName, 1, {
      operator: null,
    }),
  );
  assert.equal(noOperator.ok, false);
  assert.ok(noOperator.refusals.some((item) => item.id === 'operator-absent'));

  const foreignNs = planOwnedCnpgTopology(
    {
      command: 'plan',
      env: 'release',
      ownerId,
      clusterName,
      instances: 2,
      allowScaleDown: false,
    },
    buildOwnedObservation('release', ownerId, clusterName, 1, {
      namespaceOwnership: 'foreign',
      ownedNamespace: {
        metadata: {
          uid: 'foreign-uid',
          labels: { 'offscreen.rpg/lab': 'foreign' },
        },
      },
    }),
  );
  assert.ok(
    foreignNs.refusals.some((item) => item.id === 'owned-namespace-foreign'),
  );

  let patchCalls = 0;
  const reuse = buildOwnedObservation('release', ownerId, clusterName, 1);
  const scaleRequest = {
    ...request,
    env: 'release',
    confirmContext: RELEASE_CNPG_CONTEXT,
    instances: 2,
  };
  const scaleRun = (command, args) => {
    if (command === 'kubectl' && args.includes('patch')) {
      patchCalls += 1;
      return {
        ok: false,
        status: 1,
        stdout: '',
        stderr: 'AlreadyExists',
        timedOut: false,
        missing: false,
      };
    }
    if (command === 'kubectl' && args.includes('get')) {
      return {
        ok: true,
        status: 0,
        stdout: JSON.stringify(reuse.cluster),
        stderr: '',
        timedOut: false,
        missing: false,
      };
    }
    return {
      ok: false,
      status: 1,
      stdout: '',
      stderr: 'unexpected',
      timedOut: false,
      missing: false,
    };
  };
  const conflict = ensureOwnedCnpgTopology(scaleRequest, reuse, {
    run: scaleRun,
    collect: () => reuse,
    renderOwned: () => ({
      namespace: reuse.ownedNamespace,
      cluster: reuse.expectedCluster,
    }),
  });
  assert.equal(conflict.ok, false);
  assert.equal(patchCalls, 1);

  let namespaceCreated = false;
  let clusterCreateAttempts = 0;
  const partial = ensureOwnedCnpgTopology(
    {
      command: 'ensure',
      env: 'release',
      ownerId,
      clusterName,
      instances: 2,
      confirmContext: RELEASE_CNPG_CONTEXT,
      allowScaleDown: false,
    },
    absentObservationForPartial(ownerId, clusterName),
    {
      run: (command, args) => {
        if (command === 'kubectl' && args.includes('create')) {
          clusterCreateAttempts += 1;
          if (clusterCreateAttempts === 1) {
            namespaceCreated = true;
            return {
              ok: true,
              status: 0,
              stdout: JSON.stringify({ metadata: { uid: 'partial-ns' } }),
              stderr: '',
              timedOut: false,
              missing: false,
            };
          }
          return {
            ok: false,
            status: 1,
            stdout: '',
            stderr: 'AlreadyExists',
            timedOut: false,
            missing: false,
          };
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
      collect: () =>
        namespaceCreated
          ? buildOwnedObservation('release', ownerId, clusterName, 1, {
              namespaceOwnership: 'owned',
              ownedNamespace: {
                metadata: {
                  uid: 'partial-ns',
                  name: `offscreen-pg-${ownerId}`,
                  labels: {
                    'offscreen.rpg/lab': 'disposable',
                    'offscreen.rpg/pg-experiment': ownerId,
                  },
                },
              },
              cluster: null,
              clusterIdentity: 'absent',
            })
          : absentObservationForPartial(ownerId, clusterName),
      renderOwned: () => {
        const rendered = buildOwnedObservation(
          'release',
          ownerId,
          clusterName,
          2,
        );
        return {
          namespace: { metadata: { name: `offscreen-pg-${ownerId}` } },
          cluster: rendered.expectedCluster,
        };
      },
    },
  );
  assert.equal(partial.ok, false);
  assert.equal(partial.refusals[0].id, 'create-conflict');
  assert.equal(partial.recoveryIdentity.namespaceUid, 'partial-ns');
});

function absentObservationForPartial(ownerId, clusterName) {
  return buildOwnedObservation('release', ownerId, clusterName, 1, {
    namespaceOwnership: 'absent',
    ownedNamespace: null,
    cluster: null,
    clusterIdentity: 'absent',
  });
}
