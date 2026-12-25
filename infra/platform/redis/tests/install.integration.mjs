import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'vitest';

import {
  RELEASE_API_PORT,
  readKindProfile,
} from '../../../clusters/kind/manager/config.mjs';
import { RELEASE_BASELINE_NAMESPACE } from '../../common/commands.mjs';
import { readPlatformProfile } from '../../common/profile.mjs';
import { DEFAULT_WRITE_RESERVE_MS } from '../custody.mjs';
import { observeInventory, redisTargetFromProfile } from '../inventory.mjs';
import { ensureRedisInstall } from '../install.mjs';
import { FAULT_ONLY_REDIS_IMAGE } from '../config.mjs';

const releaseProfile = readPlatformProfile('release');
const releaseKind = readKindProfile('release');
const releaseTarget = redisTargetFromProfile('release');
const CONTEXT = releaseProfile.contextName;
const OWNER_KEY = releaseTarget.ownerKey;
const OWNER_VALUE = releaseTarget.ownerValue;
const NAMESPACE = releaseTarget.namespace;
const FIXED_PROOF_NONCE = '0123456789abcdef0123456789abcdef';
const PRODUCTION_REDIS_IMAGE =
  'docker.io/library/redis@sha256:987c376c727652f99625c7d205a1cba3cb2c53b92b0b62aade2bd48ee1593232';

/**
 * @param {boolean} fault
 */
function helmTemplateYaml(fault) {
  const image = fault ? FAULT_ONLY_REDIS_IMAGE : PRODUCTION_REDIS_IMAGE;
  return `---
apiVersion: v1
kind: ConfigMap
metadata:
  name: redis-config
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: redis
spec:
  template:
    spec:
      containers:
        - name: redis
          image: ${image}
---
apiVersion: v1
kind: Service
metadata:
  name: redis
`;
}

function ok(stdout = '', stderr = '') {
  return {
    ok: true,
    status: 0,
    stdout,
    stderr,
    timedOut: false,
    missing: false,
  };
}

function kubectlConfigJson(port) {
  const kubeconfigCluster = `kind-${releaseKind.clusterName}`;
  return JSON.stringify({
    clusters: [
      {
        name: kubeconfigCluster,
        cluster: { server: `https://127.0.0.1:${port}` },
      },
    ],
    contexts: [
      {
        name: releaseKind.contextName,
        context: { cluster: kubeconfigCluster, user: kubeconfigCluster },
      },
    ],
    users: [{ name: kubeconfigCluster, user: {} }],
  });
}

/**
 * @param {string} command
 * @param {string[]} args
 */
function platformTargetRead(command, args) {
  if (command === 'kind' && args[0] === 'get' && args[1] === 'clusters') {
    return ok(`${releaseKind.clusterName}\n`);
  }
  if (
    command === 'kubectl' &&
    args.includes('config') &&
    args.includes('view') &&
    args.includes('json')
  ) {
    return ok(kubectlConfigJson(RELEASE_API_PORT));
  }
  if (
    command === 'kubectl' &&
    args.includes('namespace') &&
    args.includes(RELEASE_BASELINE_NAMESPACE) &&
    args.includes('json')
  ) {
    return ok(
      JSON.stringify({
        apiVersion: 'v1',
        kind: 'Namespace',
        metadata: {
          name: RELEASE_BASELINE_NAMESPACE,
          uid: 'release-baseline-uid',
          labels: { 'offscreen.rpg/lab': 'disposable' },
        },
      }),
    );
  }
  return null;
}

function fail(status = 1, stderr = 'failed') {
  return {
    ok: false,
    status,
    stdout: '',
    stderr,
    timedOut: false,
    missing: false,
  };
}

/**
 * @param {Parameters<typeof observeInventory>[1]} scenario
 */
function createInventoryHarness(scenario = {}) {
  /** @type {Array<[string, string[]]>} */
  const commands = [];
  let namespaceChecks = 0;
  let namespaceLive = scenario.namespacePresent !== false;
  const activeNamespace = scenario.activeNamespace ?? NAMESPACE;

  const deploymentLabels = {
    [OWNER_KEY]: scenario.ownerOnLive === false ? 'wrong-owner' : OWNER_VALUE,
    'app.kubernetes.io/name': 'redis',
    'app.kubernetes.io/instance': 'redis',
  };

  const run = (command, args) => {
    const platform = platformTargetRead(command, args);
    if (platform) {
      commands.push([command, args]);
      return platform;
    }
    commands.push([command, args]);
    if (command === 'helm') {
      const verb = args[0];
      if (verb === 'version' && args[1] === '--short') {
        return ok('v3.22.1\n');
      }
      if (verb === 'lint' || verb === 'template') {
        if (scenario.helmTemplate != null) {
          return ok(scenario.helmTemplate);
        }
        const chartPath = args.find((entry) =>
          String(entry).includes('offscreen-redis'),
        );
        const fault = String(chartPath ?? '').includes(
          'offscreen-redis-fault-chart-',
        );
        return ok(helmTemplateYaml(fault));
      }
      if (verb === 'list') {
        return ok(JSON.stringify(scenario.helmList ?? []));
      }
      if (verb === 'get' && args[1] === 'manifest') {
        return ok(scenario.helmManifest ?? '');
      }
      if (verb === 'get' && args[1] === 'values') {
        return ok(JSON.stringify(scenario.helmValues ?? {}));
      }
      if (verb === 'history') {
        return ok(JSON.stringify(scenario.helmHistory ?? []));
      }
      return fail(1, 'unexpected helm');
    }

    if (command !== 'kubectl') {
      return fail(1, 'unexpected command');
    }

    const getIdx = args.indexOf('get');
    if (
      args.includes('namespace') &&
      getIdx >= 0 &&
      args[getIdx + 1] === 'namespace'
    ) {
      namespaceChecks += 1;
      if (scenario.namespaceRace && namespaceChecks === 1) {
        return fail(1, 'NotFound');
      }
      if (!namespaceLive) {
        if (args.includes('--ignore-not-found') && args.includes('json')) {
          return ok('');
        }
        return fail(1, 'NotFound');
      }
      if (args.includes('-o') && args[args.indexOf('-o') + 1] === 'json') {
        return ok(
          JSON.stringify({
            apiVersion: 'v1',
            kind: 'Namespace',
            metadata: {
              name: activeNamespace,
              uid: scenario.namespaceUid ?? 'created-ns-uid',
              resourceVersion: scenario.namespaceRv ?? '900',
              labels: {
                [OWNER_KEY]: OWNER_VALUE,
                ...(scenario.proofNonce
                  ? {
                      'offscreen.rpg/redis-proof': scenario.proofNonce,
                    }
                  : {}),
              },
            },
          }),
        );
      }
      return ok(`namespace/${activeNamespace}\n`);
    }

    if (command === 'kubectl' && args.includes('api-resources')) {
      return ok('pods\nservices\n');
    }

    if (
      args.includes('secret') &&
      args.includes('-o') &&
      args[args.indexOf('-o') + 1] === 'name'
    ) {
      if (scenario.listFail) {
        return fail(1, scenario.listStderr ?? 'Forbidden');
      }
      const labelIdx = args.indexOf('-l');
      const names =
        labelIdx >= 0
          ? (scenario.labelSecrets ?? [])
          : (scenario.secrets ?? []);
      return ok(
        names.map((n) => `secret/${n}`).join('\n') + (names.length ? '\n' : ''),
      );
    }

    if (
      args.includes('configmap') &&
      args.includes('-o') &&
      args[args.indexOf('-o') + 1] === 'name'
    ) {
      return ok('');
    }

    if (
      getIdx >= 0 &&
      args[getIdx + 1] === 'deployment' &&
      args.includes('-o') &&
      args[args.indexOf('-o') + 1] === 'json'
    ) {
      if (scenario.deployment !== true) {
        return ok('');
      }
      return ok(
        JSON.stringify({
          apiVersion: 'apps/v1',
          kind: 'Deployment',
          metadata: { name: 'redis', namespace: NAMESPACE },
        }),
      );
    }

    if (
      getIdx >= 0 &&
      args[getIdx + 1] === 'service' &&
      args.includes('-o') &&
      args[args.indexOf('-o') + 1] === 'json'
    ) {
      if (scenario.service !== true) {
        return ok('');
      }
      return ok(
        JSON.stringify({
          apiVersion: 'v1',
          kind: 'Service',
          metadata: { name: 'redis', namespace: NAMESPACE },
        }),
      );
    }

    if (
      getIdx >= 0 &&
      args[getIdx + 1] === 'configmap' &&
      args.includes('-o') &&
      args[args.indexOf('-o') + 1] === 'json'
    ) {
      if (scenario.configMap !== true) {
        return ok('');
      }
      return ok(
        JSON.stringify({
          apiVersion: 'v1',
          kind: 'ConfigMap',
          metadata: { name: 'redis', namespace: NAMESPACE },
        }),
      );
    }

    if (args.includes('jsonpath={.metadata.labels}')) {
      const name = args[getIdx + 2];
      if (args.includes('secret')) {
        return ok(
          JSON.stringify(
            scenario.secretLabels?.[name] ?? {
              owner: 'helm',
              name: 'redis',
              status: 'deployed',
            },
          ),
        );
      }
      return ok(JSON.stringify(deploymentLabels));
    }

    if (args.includes('jsonpath={.spec.selector.matchLabels}')) {
      return ok(
        JSON.stringify(
          scenario.deploymentSelectors ?? {
            'app.kubernetes.io/name': 'redis',
            'app.kubernetes.io/instance': 'redis',
          },
        ),
      );
    }

    if (args.includes('jsonpath={.spec.selector}')) {
      return ok(
        JSON.stringify(
          scenario.serviceSelectors ?? {
            'app.kubernetes.io/name': 'redis',
            'app.kubernetes.io/instance': 'redis',
          },
        ),
      );
    }

    if (args.includes('endpointslices.discovery.k8s.io')) {
      return ok(
        JSON.stringify({
          apiVersion: 'v1',
          kind: 'List',
          items: scenario.endpointsPresent
            ? [
                {
                  apiVersion: 'discovery.k8s.io/v1',
                  kind: 'EndpointSlice',
                  metadata: {
                    name: 'redis-fixture',
                    namespace: args[args.indexOf('-n') + 1],
                    labels: { 'kubernetes.io/service-name': 'redis' },
                  },
                  endpoints: [],
                },
              ]
            : [],
        }),
      );
    }

    const resource = args[getIdx + 1];
    const name = args[getIdx + 2];
    const present =
      (resource === 'deployment' && scenario.deployment === true) ||
      (resource === 'service' && scenario.service === true) ||
      (resource === 'configmap' && scenario.configMap === true);

    if (args[args.indexOf('-o') + 1] === 'name') {
      return present ? ok(`${resource}/${name}\n`) : ok('');
    }
    return fail(1, 'unexpected kubectl');
  };

  return {
    run,
    commands,
    markNamespaceLive: () => {
      namespaceLive = true;
    },
    markNamespaceAbsent: () => {
      namespaceLive = false;
    },
  };
}

/** @param {string} stateRoot */
function pendingPath(stateRoot) {
  return join(stateRoot, 'platform-locks', `${CONTEXT}-redis.pending`);
}

/** @param {string} stateRoot @param {Record<string, unknown>} scenario */
function buildMutationDeps(stateRoot, scenario) {
  const harness = {
    ...(scenario.harness ?? {}),
    ...(scenario.proofNamespace
      ? {
          activeNamespace: scenario.proofNamespace,
          proofNonce: scenario.proofNonce ?? FIXED_PROOF_NONCE,
        }
      : {}),
  };
  const { run, markNamespaceLive, markNamespaceAbsent } =
    createInventoryHarness(harness);
  /** @type {Array<[string, string[]]>} */
  const mutations = [];
  let inventoryReads = 0;

  const observeInventoryStub = (target, deps = {}) => {
    inventoryReads += 1;
    const phase = scenario.inventoryByPass?.[inventoryReads - 1];
    if (phase) {
      return phase;
    }
    return observeInventory(target, { run: deps.run ?? run });
  };

  const observeRedisReadyStub = () =>
    scenario.ready ?? { ok: false, state: 'unready', detail: 'unready' };

  const spawn = (command, args) => {
    mutations.push([command, args]);
    if (
      command === 'kubectl' &&
      args.includes('create') &&
      args.includes('-f')
    ) {
      const created =
        scenario.namespaceCreateResult ??
        ok(
          JSON.stringify({
            metadata: {
              name: scenario.proofNamespace ?? NAMESPACE,
              uid: 'created-ns-uid',
              resourceVersion: '900',
            },
          }),
        );
      if (created.ok) {
        markNamespaceLive();
      }
      return created;
    }
    if (command === 'kubectl' && args.includes('label')) {
      throw new Error('forbidden namespace label overwrite path');
    }
    if (command === 'helm' && args[0] === 'install') {
      scenario.helmInstallCalls = (scenario.helmInstallCalls ?? 0) + 1;
      return (
        scenario.helmInstallResult ?? {
          ok: true,
          status: 0,
          stdout: '',
          stderr: '',
        }
      );
    }
    if (command === 'helm' && (args[0] === 'lint' || args[0] === 'template')) {
      return ok('');
    }
    if (
      command === 'kubectl' &&
      args.includes('delete') &&
      args.includes('--raw')
    ) {
      markNamespaceAbsent();
      return scenario.namespaceDeleteResult ?? ok('');
    }
    if (
      command === 'kubectl' &&
      args.includes('create') &&
      args.includes('-f') &&
      !args.includes('namespace')
    ) {
      return scenario.fixtureCreateResult ?? ok('');
    }
    if (
      command === 'kubectl' &&
      args.includes('-o') &&
      args.includes('name') &&
      !args.includes('namespace')
    ) {
      return ok('configmap/kube-root-ca.crt\nserviceaccount/default\n');
    }
    return fail(1, `unexpected mutation ${command}`);
  };

  return {
    deps: {
      stateRoot,
      run,
      spawn,
      observeInventory: observeInventoryStub,
      observeRedisReady: observeRedisReadyStub,
      budgetMs: scenario.budgetMs ?? 600_000,
      writeReserveMs: scenario.writeReserveMs ?? DEFAULT_WRITE_RESERVE_MS,
      ...(scenario.randomBytes ? { randomBytes: scenario.randomBytes } : {}),
    },
    mutations,
    observeInventoryStub,
  };
}

test('ensure without OFFSCREEN_REDIS_ENSURE refuses and does not lock-write', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'redis-install-noauth-'));
  const { deps, mutations } = buildMutationDeps(stateRoot, {});
  const prior = process.env.OFFSCREEN_REDIS_ENSURE;
  delete process.env.OFFSCREEN_REDIS_ENSURE;
  try {
    const receipt = await ensureRedisInstall('release', CONTEXT, deps);
    assert.equal(receipt.ok, false);
    assert.equal(receipt.mutated, false);
    assert.equal(receipt.detail, 'ensure-not-authorized');
    assert.equal(mutations.length, 0);
    assert.equal(existsSync(pendingPath(stateRoot)), false);
  } finally {
    if (prior === undefined) {
      delete process.env.OFFSCREEN_REDIS_ENSURE;
    } else {
      process.env.OFFSCREEN_REDIS_ENSURE = prior;
    }
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

test('legacy inventory refuses with zero mutations', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'redis-install-legacy-'));
  const prior = process.env.OFFSCREEN_REDIS_ENSURE;
  process.env.OFFSCREEN_REDIS_ENSURE = 'authorized';
  const { deps, mutations } = buildMutationDeps(stateRoot, {
    harness: {
      namespacePresent: true,
      deployment: true,
      deploymentSelectors: { app: 'redis' },
      serviceSelectors: { app: 'redis' },
    },
  });
  try {
    const receipt = await ensureRedisInstall('release', CONTEXT, deps);
    assert.equal(receipt.ok, false);
    assert.equal(receipt.mutated, false);
    assert.equal(receipt.state, 'legacy');
    assert.equal(mutations.length, 0);
    assert.equal(existsSync(pendingPath(stateRoot)), false);
  } finally {
    if (prior === undefined) {
      delete process.env.OFFSCREEN_REDIS_ENSURE;
    } else {
      process.env.OFFSCREEN_REDIS_ENSURE = prior;
    }
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

test('wrong platform target refuses before mutations', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'redis-install-target-'));
  process.env.OFFSCREEN_REDIS_ENSURE = 'authorized';
  const run = (command, args) => {
    if (command === 'kind' && args[0] === 'get' && args[1] === 'clusters') {
      return ok('other-cluster\n');
    }
    return platformTargetRead(command, args) ?? fail(1, 'unexpected');
  };
  try {
    await assert.rejects(
      () => ensureRedisInstall('release', CONTEXT, { stateRoot, run }),
      /not found/,
    );
    assert.equal(existsSync(pendingPath(stateRoot)), false);
  } finally {
    delete process.env.OFFSCREEN_REDIS_ENSURE;
    rmSync(stateRoot, { recursive: true, force: true });
  }
});
