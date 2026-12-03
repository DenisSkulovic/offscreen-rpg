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
} from '../src/application/dev-status.mjs';
import { desiredLeftoverRoles } from '../src/domain/dev-environment-session.mjs';
import { planOwnedDeploymentScale } from '../src/application/d08-zero-barrier.mjs';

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