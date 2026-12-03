import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACTIVE_SLOT_WORKLOADS,
  HISTORICAL_RECOVERY_WORKLOADS,
  ORDINARY_DEPLOYMENT_IDENTITIES,
  PARKED_APPLICATION_ROLES,
} from '../src/domain/dev-slot-topology.mjs';
import {
  DEV_RUNTIME_FRESHNESS_ROLES,
  LAB_RESOURCES,
  collectSelectedSlotReadiness,
  printDevStatus,
} from '../src/application/dev-status.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { desiredLeftoverRoles } from '../src/domain/dev-environment-session.mjs';
import {
  classifyOrdinarySlotParkQuiescence,
  ensureOrdinarySlotParkQuiescence,
  planOwnedDeploymentScale,
} from '../src/application/d08-zero-barrier.mjs';
import {
  readDevSlotDesiredReplicas,
  writeDevSession,
} from '../src/application/dev-lifecycle.mjs';

test('topology separates active readiness from historical recovery', () => {
  assert.deepEqual(ACTIVE_SLOT_WORKLOADS, [
    'game-web',
    'game-api',
    'game-worker',
  ]);
  assert.deepEqual(HISTORICAL_RECOVERY_WORKLOADS, [
    'game-authority',
    'game-control',
    'game-executor',
    'game-relay',
  ]);
  assert.equal(ORDINARY_DEPLOYMENT_IDENTITIES.length, 7);
  assert.deepEqual(PARKED_APPLICATION_ROLES, ORDINARY_DEPLOYMENT_IDENTITIES);
  assert.deepEqual(LAB_RESOURCES, ACTIVE_SLOT_WORKLOADS);
});

test('freshness readiness requires api and worker compilation roles only', () => {
  assert.deepEqual(
    DEV_RUNTIME_FRESHNESS_ROLES.map((r) => r.role),
    ['api', 'worker'],
  );
});

test('historical deployments are not required for active runtimeReady', () => {
  const okGen = () => ({
    ready: true,
    reason: 'ok',
    currentGeneration: 'gen',
  });
  const snapshot = collectSelectedSlotReadiness({
    namespace: 'offscreen-dev-1',
    observeDeployments: false,
    deploymentReadiness: {
      'game-web': true,
      'game-api': true,
      'game-worker': true,
    },
    webReadiness: {
      namespace: 'offscreen-dev-1',
      expectedImage: 'img',
      pod: 'pod',
      httpStatus: 200,
      readyHttpStatus: 200,
    },
    evaluateDevLoadedRuntimeReadiness: okGen,
    assessWebDevServerReadiness: () => ({
      ready: true,
      reason: 'ok',
      currentGeneration: 'img',
    }),
  });
  assert.equal(snapshot.runtimeReady, true);
  assert.equal(snapshot.readiness['game-authority'], undefined);
});

test('missing worker deployment prevents overall runtimeReady', () => {
  const snapshot = collectSelectedSlotReadiness({
    namespace: 'offscreen-dev-1',
    observeDeployments: false,
    deploymentReadiness: {
      'game-web': true,
      'game-api': true,
      'game-worker': false,
    },
    webReadiness: {
      namespace: 'offscreen-dev-1',
      expectedImage: 'img',
      pod: 'pod',
      httpStatus: 200,
      readyHttpStatus: 200,
    },
    readinessFromRemoteObservation: () => ({ ready: true, reason: 'ok' }),
    evaluateDevLoadedRuntimeReadiness: () => ({
      ready: true,
      reason: 'ok',
      currentGeneration: 'gen',
    }),
  });
  assert.equal(snapshot.runtimeReady, false);
});

test('stale worker compilation prevents overall runtimeReady', () => {
  const snapshot = collectSelectedSlotReadiness({
    namespace: 'offscreen-dev-1',
    observeDeployments: false,
    deploymentReadiness: {
      'game-web': true,
      'game-api': true,
      'game-worker': true,
    },
    webReadiness: {
      namespace: 'offscreen-dev-1',
      expectedImage: 'img',
      pod: 'pod',
      httpStatus: 200,
      readyHttpStatus: 200,
    },
    evaluateDevLoadedRuntimeReadiness: (input) =>
      input.role === 'worker'
        ? { ready: false, reason: 'stale', currentGeneration: null }
        : { ready: true, reason: 'ok', currentGeneration: 'gen' },
  });
  assert.equal(snapshot.readiness['game-worker'], false);
  assert.equal(snapshot.runtimeReady, false);
});

test('desiredLeftoverRoles ignores absent ordinary deployments', () => {
  assert.deepEqual(
    desiredLeftoverRoles({
      'game-web': 0,
      'game-api': 0,
      'game-worker': 0,
    }),
    [],
  );
  assert.deepEqual(
    desiredLeftoverRoles({
      'game-web': 0,
      'game-api': 0,
    }),
    [],
  );
});

test('unknown inventory replicas cannot count as zero leftover', () => {
  assert.deepEqual(
    desiredLeftoverRoles({ 'game-web': Number.NaN }),
    ['game-web'],
  );
  assert.deepEqual(desiredLeftoverRoles({ 'game-web': null }), ['game-web']);
  assert.deepEqual(
    desiredLeftoverRoles({ 'game-web': undefined, 'game-api': 0 }),
    ['game-web'],
  );
});

test('readDevSlotDesiredReplicas rejects malformed replica text', () => {
  assert.throws(
    () =>
      readDevSlotDesiredReplicas('offscreen-dev-1', () => ({
        status: 0,
        stdout: 'not-a-number',
      })),
    /ambiguous/,
  );
});

test('printDevStatus rejects ready compilation when worker deployment is unready', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'dev04-status-'));
  try {
    writeDevSession(worktree, {
      slotId: 'dev-1',
      namespace: 'offscreen-dev-1',
      gamePort: 13001,
      tiltPort: 13002,
      pid: 1,
      startedAt: '2026-12-03T00:00:00.000Z',
    });
    const code = printDevStatus(worktree, {
      pullSlotReceipts: true,
      selectedSlotReadiness: collectSelectedSlotReadiness({
        namespace: 'offscreen-dev-1',
        observeDeployments: false,
        deploymentReadiness: {
          'game-web': true,
          'game-api': true,
          'game-worker': false,
        },
        webReadiness: {
          namespace: 'offscreen-dev-1',
          expectedImage: 'img',
          pod: 'pod',
          httpStatus: 200,
          readyHttpStatus: 200,
        },
        evaluateDevLoadedRuntimeReadiness: () => ({
          ready: true,
          reason: 'ok',
          currentGeneration: 'gen-ok',
        }),
      }),
    });
    assert.equal(code, 2);
  } finally {
    rmSync(worktree, { recursive: true, force: true });
  }
});

const NS_UID = '11111111-1111-4111-8111-111111111111';
const owner = { slotId: 'dev-1', namespace: 'offscreen-dev-1' };

function zeroDeploy(name) {
  return {
    kind: 'Deployment',
    metadata: {
      name,
      namespace: 'offscreen-dev-1',
      uid: '22222222-2222-4222-8222-222222222222',
      labels: {
        app: name,
        'offscreen.dev/slot': 'dev-1',
        'offscreen.dev/owner': 'offscreen-dev',
        'offscreen.rpg/profile': 'dev-slot',
      },
    },
    spec: { replicas: 0 },
    status: {
      replicas: 0,
      observedGeneration: 1,
      generation: 1,
    },
  };
}

function presentInventory(extraItems = []) {
  return {
    kind: 'present',
    namespace: {
      metadata: {
        name: 'offscreen-dev-1',
        uid: NS_UID,
        labels: { 'offscreen.dev/slot': 'dev-1' },
      },
    },
    items: [
      zeroDeploy('game-web'),
      zeroDeploy('game-api'),
      zeroDeploy('game-worker'),
      ...extraItems,
    ],
  };
}

test('terminating worker Pod prevents ordinary park quiescence', () => {
  const inv = presentInventory([
    {
      kind: 'Pod',
      metadata: {
        name: 'game-worker-old',
        namespace: 'offscreen-dev-1',
        labels: { app: 'game-worker', 'offscreen.dev/slot': 'dev-1' },
        deletionTimestamp: '2020-01-01T00:00:00Z',
      },
    },
  ]);
  const c = classifyOrdinarySlotParkQuiescence(owner, inv, NS_UID);
  assert.equal(c.ok, false);
  assert.equal(c.reason, 'pod-residual');
});

test('empty Pod inventory permits ordinary park quiescence', () => {
  const c = classifyOrdinarySlotParkQuiescence(owner, presentInventory(), NS_UID);
  assert.equal(c.ok, true);
  assert.equal(c.state, 'disabled');
});

test('namespace UID drift refuses ordinary park quiescence', () => {
  const c = classifyOrdinarySlotParkQuiescence(
    owner,
    presentInventory(),
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  );
  assert.equal(c.ok, false);
  assert.equal(c.reason, 'namespace-uid-drift');
});

test('ordinary park barrier timeout retains incomplete custody', () => {
  let reads = 0;
  const result = ensureOrdinarySlotParkQuiescence({
    owner,
    expectedNamespaceUid: NS_UID,
    clock: (() => {
      let t = 0;
      return () => {
        t += 100;
        return t;
      };
    })(),
    deadlineMs: 5000,
    observeWriterStopped: () => true,
    observeOwner: () => true,
    read: () => {
      reads += 1;
      return presentInventory([
        {
          kind: 'Pod',
          metadata: {
            name: 'stuck',
            namespace: 'offscreen-dev-1',
            labels: { 'offscreen.dev/slot': 'dev-1' },
          },
        },
      ]);
    },
    wait: () => {},
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'barrier-deadline');
  assert.ok(reads > 1);
});

test('complete inventory absence is a scale noop, not a refusal', () => {
  const owner = { slotId: 'dev-1', namespace: 'offscreen-dev-1' };
  const inventory = {
    kind: 'present',
    namespace: {
      metadata: {
        name: 'offscreen-dev-1',
        namespace: 'offscreen-dev-1',
        uid: '11111111-1111-4111-8111-111111111111',
        labels: { 'offscreen.dev/slot': 'dev-1' },
      },
    },
    items: [
      {
        kind: 'Deployment',
        metadata: {
          name: 'game-web',
          namespace: 'offscreen-dev-1',
          uid: '22222222-2222-4222-8222-222222222222',
          resourceVersion: '1',
          labels: { 'offscreen.dev/slot': 'dev-1', app: 'game-web' },
        },
        spec: { replicas: 1 },
      },
    ],
  };
  const plan = planOwnedDeploymentScale(
    owner,
    inventory,
    'game-worker',
    '11111111-1111-4111-8111-111111111111',
  );
  assert.equal(plan.ok, true);
  assert.equal(plan.absent, true);
  assert.equal(plan.noop, true);
});