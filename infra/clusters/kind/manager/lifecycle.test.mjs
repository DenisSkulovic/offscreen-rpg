import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  readKindProfile,
  renderKindConfig,
  RELEASE_API_PORT,
} from './config.mjs';
import { createKindCluster } from './lifecycle.mjs';
import {
  assessReleaseCreateInventory,
  executeReleaseClusterCreate,
} from './cli.mjs';
import {
  CONTEXT_NAME,
  MIN_MEM_AVAILABLE_KIB,
  readInfraPinFiles,
} from '../../../../scripts/repo-tools/stack-preflight.mjs';

const releaseProfile = readKindProfile('release');

function healthyReleaseProbes(overrides = {}) {
  const pins = readInfraPinFiles();
  return {
    commandsPresent: { docker: true, kind: true, kubectl: true },
    dockerDaemonOk: true,
    currentContext: null,
    ownedClusterExists: false,
    kindInventoryOk: true,
    memAvailableKib: MIN_MEM_AVAILABLE_KIB,
    apiPort: { occupied: false, ownedByCluster: false },
    kindYamlText: pins.kindYamlText,
    libShText: pins.libShText,
    ...overrides,
  };
}

test('shared create uses the exact cluster name', () => {
  const calls = [];
  const release = createKindCluster(
    {
      profile: 'release',
      port: RELEASE_API_PORT,
      previousContext: null,
      config: renderKindConfig(releaseProfile, RELEASE_API_PORT),
    },
    {
      run(command, args) {
        calls.push({ command, args });
        return { ok: true };
      },
    },
  );
  assert.equal(release.ok, true);
  assert.deepEqual(calls[0].args, [
    'create',
    'cluster',
    '--name',
    releaseProfile.clusterName,
    '--config',
    '-',
  ]);
});

test('failed create restores the previous context', () => {
  const calls = [];
  const result = createKindCluster(
    {
      profile: 'release',
      port: RELEASE_API_PORT,
      previousContext: 'minikube',
      config: renderKindConfig(releaseProfile, RELEASE_API_PORT),
    },
    {
      run(command, args) {
        calls.push({ command, args });
        if (command === 'kind') return { ok: false, stderr: 'boom' };
        return { ok: true };
      },
    },
  );
  assert.equal(result.ok, false);
  assert.equal(result.refusals[0].id, 'cluster-create-failed');
  assert.deepEqual(calls.at(-1).args, ['config', 'use-context', 'minikube']);
});

test('failed restore is reported without masking a create failure', () => {
  const result = createKindCluster(
    {
      profile: 'release',
      port: RELEASE_API_PORT,
      previousContext: 'minikube',
      config: renderKindConfig(releaseProfile, RELEASE_API_PORT),
    },
    {
      run(command) {
        if (command === 'kind') return { ok: false, stderr: 'boom' };
        return { ok: false, stderr: 'restore broke' };
      },
    },
  );
  assert.equal(result.ok, false);
  assert.equal(result.refusals[0].id, 'cluster-create-failed');
  assert.equal(result.refusals[1].id, 'context-restore-failed');
});

test('creating an absent release beside a foreign current context keeps that context', async () => {
  const calls = [];
  const result = await executeReleaseClusterCreate({
    collectProbes: async () =>
      healthyReleaseProbes({ currentContext: 'minikube' }),
    run(command, args) {
      calls.push({ command, args });
      return { ok: true };
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.at(-1).args, ['config', 'use-context', 'minikube']);
});

test('foreign or stale release inventory refuses without kind mutations', async () => {
  const calls = [];
  const foreign = await executeReleaseClusterCreate({
    collectProbes: async () =>
      healthyReleaseProbes({
        ownedClusterExists: true,
        currentContext: 'minikube',
      }),
    run(command, args) {
      calls.push({ command, args });
      return { ok: true };
    },
  });
  assert.equal(foreign.ok, false);
  assert.equal(foreign.mutated, false);
  assert.ok(
    foreign.refusals.some((refusal) => refusal.id === 'foreign-context'),
  );
  assert.equal(calls.length, 0);

  const existing = await executeReleaseClusterCreate({
    collectProbes: async () =>
      healthyReleaseProbes({
        ownedClusterExists: true,
        currentContext: CONTEXT_NAME,
      }),
    run(command, args) {
      calls.push({ command, args });
      return { ok: true };
    },
  });
  assert.equal(existing.ok, false);
  assert.equal(existing.mutated, false);
  assert.ok(
    existing.refusals.some(
      (refusal) => refusal.id === 'release-cluster-exists',
    ),
  );

  const inventory = assessReleaseCreateInventory({
    kindInventoryOk: false,
    ownedClusterExists: false,
  });
  assert.ok(
    inventory.some((refusal) => refusal.id === 'kind-inventory-failed'),
  );
  assert.equal(calls.length, 0);
});
