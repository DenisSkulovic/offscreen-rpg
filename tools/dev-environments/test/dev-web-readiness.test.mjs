import { test } from 'node:test';
import assert from 'node:assert/strict';
import { superviseOwnedWebPortForward } from '../src/application/dev-lifecycle.mjs';
import {
  acceptedCriImageIds,
  assessWebDevServerReadiness,
  collectWebDevServerReadiness,
  canonicalDockerImageReference,
  DEV_RUNTIME_FRESHNESS_ROLES,
  KIND_DEV_IMAGE_NODES,
  resolveDevImageConfigIds,
} from '../src/application/dev-status.mjs';

const healthy = {
  namespace: 'dev-5',
  expectedImage: 'offscreen-dev:gen',
  pod: { ready: true, namespace: 'dev-5', image: 'offscreen-dev:gen' },
  httpStatus: 200,
  readyHttpStatus: 200,
};

test('a running pod manifest digest counts only when it is on the current CRI image', () => {
  const current =
    'sha256:3288985929cc8d5ca522f8aeaa20d3f086f11013fb8536a0c63598e52c7fc361';
  const config =
    'sha256:c2a66f034e4780a00179ed92d8c9ab99488f65c3fe08b9f4455683bfd25a9fc7';
  const stale =
    'sha256:052ab7ff652ad53089566a4444fb61c08e2c2e60dabab6c300aa3f7707599dba';
  const inspect = JSON.stringify({
    status: {
      id: config,
      repoDigests: [`docker.io/library/import-2026-11-23@${current}`],
    },
  });
  const accepted = acceptedCriImageIds(inspect);
  assert.deepEqual(accepted, [config, current]);
  const ready = assessWebDevServerReadiness({
    ...healthy,
    expectedConfigIds: accepted,
    pod: {
      ...healthy.pod,
      imageId: `docker.io/library/import-2026-11-23@${current}`,
    },
  });
  const old = assessWebDevServerReadiness({
    ...healthy,
    expectedConfigIds: accepted,
    pod: {
      ...healthy.pod,
      imageId: `docker.io/library/import-2026-11-23@${stale}`,
    },
  });
  assert.equal(ready.ready, true);
  const retagged = assessWebDevServerReadiness({
    ...healthy,
    expectedImage: 'offscreen-dev-workspace:union-aaaaaaaaaaaaaaaa',
    expectedConfigIds: accepted,
    pod: {
      ...healthy.pod,
      image: 'offscreen-dev-workspace:dev-8-api',
      imageId: `docker.io/library/import-2026-11-23@${current}`,
    },
  });
  assert.equal(retagged.ready, true);
  assert.equal(retagged.reason, 'dev_server_serving');
  const unverifiedAlias = assessWebDevServerReadiness({
    ...healthy,
    expectedImage: 'offscreen-dev-workspace:union-aaaaaaaaaaaaaaaa',
    pod: {
      ...healthy.pod,
      image: 'offscreen-dev-workspace:dev-8-api',
      imageId: `docker.io/library/import-2026-11-23@${current}`,
    },
  });
  assert.equal(unverifiedAlias.ready, false);
  assert.equal(unverifiedAlias.reason, 'image_mismatch');
  const otherSlot = assessWebDevServerReadiness({
    ...healthy,
    namespace: 'offscreen-dev-8',
    expectedImage: 'offscreen-dev-workspace:union-aaaaaaaaaaaaaaaa',
    expectedConfigIds: accepted,
    pod: {
      ready: true,
      namespace: 'offscreen-dev-1',
      image: 'offscreen-dev-workspace:dev-8-api',
      imageId: `docker.io/library/import-2026-11-23@${current}`,
    },
  });
  assert.equal(otherSlot.ready, false);
  assert.equal(otherSlot.reason, 'namespace_mismatch');
  assert.equal(old.ready, false);
  assert.equal(old.reason, 'image_mismatch');
});

test('web is ready only for the selected healthy pod, image and HTTP response', () => {
  const status = assessWebDevServerReadiness(healthy);
  assert.equal(status.ready, true);
  assert.equal(status.reason, 'dev_server_serving');
  assert.equal(
    DEV_RUNTIME_FRESHNESS_ROLES.some((role) =>
      role.compiledEntryPath?.includes('.next'),
    ),
    false,
  );
});

test('docker hub library prefix is the same image; repo tag and digest stay distinct', () => {
  const bare = 'offscreen-dev-workspace:tilt-build-1795443662';
  const prefixed = `docker.io/library/${bare}`;
  assert.equal(
    canonicalDockerImageReference(bare),
    canonicalDockerImageReference(prefixed),
  );
  const status = assessWebDevServerReadiness({
    ...healthy,
    expectedImage: bare,
    pod: { ...healthy.pod, image: prefixed },
  });
  assert.equal(status.ready, true);
  assert.equal(status.reason, 'dev_server_serving');
  assert.notEqual(
    canonicalDockerImageReference(bare),
    canonicalDockerImageReference('other-workspace:tilt-build-1795443662'),
  );
  assert.notEqual(
    canonicalDockerImageReference(bare),
    canonicalDockerImageReference('offscreen-dev-workspace:other-tag'),
  );
  assert.notEqual(
    canonicalDockerImageReference(`${bare}@sha256:aaa`),
    canonicalDockerImageReference(`${bare}@sha256:bbb`),
  );
  assert.equal(
    assessWebDevServerReadiness({
      ...healthy,
      expectedImage: bare,
      pod: {
        ...healthy.pod,
        image: 'ghcr.io/offscreen-dev-workspace:tilt-build-1795443662',
      },
    }).reason,
    'image_mismatch',
  );
});

test('web stays not ready when HTTP, pod or image checks fail', () => {
  assert.equal(
    assessWebDevServerReadiness({ ...healthy, httpStatus: 500 }).reason,
    'http_unsuccessful',
  );
  assert.equal(
    assessWebDevServerReadiness({ ...healthy, pod: null }).reason,
    'web_pod_not_ready',
  );
  assert.equal(
    assessWebDevServerReadiness({
      ...healthy,
      pod: { ...healthy.pod, image: 'other' },
    }).reason,
    'image_mismatch',
  );
  assert.equal(
    assessWebDevServerReadiness({
      ...healthy,
      pod: { ...healthy.pod, namespace: 'dev-4' },
    }).reason,
    'namespace_mismatch',
  );
  const expectedConfigId =
    'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  assert.equal(
    assessWebDevServerReadiness({
      ...healthy,
      expectedConfigId,
      pod: {
        ...healthy.pod,
        imageId:
          'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      },
    }).reason,
    'image_mismatch',
  );
  assert.equal(
    assessWebDevServerReadiness({
      ...healthy,
      expectedConfigId,
      pod: { ...healthy.pod, imageId: expectedConfigId },
    }).ready,
    true,
  );
});

test('forwarder waits for the backend, records a replacement, and refuses a foreign port', async () => {
  let backend = false;
  let occupied = false;
  /** @type {{ pid: number, processStartTicks: string | null }[]} */
  const recorded = [];
  let spawned = 0;
  const first = await superviseOwnedWebPortForward({
    sessionActive: () => true,
    backendReady: () => backend,
    portOccupied: () => occupied,
    spawnForward: () => {
      spawned += 1;
      return { pid: 40 + spawned, onExit: (cb) => cb(spawned === 1 ? 1 : 0) };
    },
    readStartTicks: (pid) => `tick-${pid}`,
    recordForward: (record) => recorded.push(record),
    sleep: async () => {},
    maxAttempts: 4,
  });
  assert.equal(spawned, 0);
  assert.equal(first.reason, 'retries_exhausted');

  backend = true;
  occupied = true;
  const foreign = await superviseOwnedWebPortForward({
    sessionActive: () => true,
    backendReady: () => true,
    portOccupied: () => true,
    spawnForward: () => {
      throw new Error('must not spawn');
    },
    readStartTicks: () => '1',
    recordForward: () => {},
    sleep: async () => {},
  });
  assert.equal(foreign.reason, 'foreign_port');

  occupied = false;
  let exits = 0;
  const recovered = await superviseOwnedWebPortForward({
    sessionActive: () => exits < 2,
    backendReady: () => true,
    portOccupied: () => false,
    spawnForward: () => {
      const pid = 70 + exits;
      return {
        pid,
        onExit: (cb) => {
          exits += 1;
          cb(1);
        },
      };
    },
    readStartTicks: (pid) => (pid === 71 ? null : `tick-${pid}`),
    recordForward: (record) => recorded.push(record),
    sleep: async () => {},
  });
  assert.equal(recorded.at(-1)?.pid, 70);
  assert.equal(recorded.at(-1)?.processStartTicks, 'tick-70');
  assert.equal(recovered.reason, 'start_time_mismatch');
});

test('resolveDevImageConfigIds maps both dev Kind nodes', () => {
  const config =
    'sha256:c2a66f034e4780a00179ed92d8c9ab99488f65c3fe08b9f4455683bfd25a9fc7';
  const inspect = JSON.stringify({ status: { id: config, repoDigests: [] } });
  const accepted = resolveDevImageConfigIds('offscreen-dev:gen', () => ({
    status: 0,
    stdout: inspect,
  }));
  assert.deepEqual(accepted, [config]);
  assert.deepEqual(KIND_DEV_IMAGE_NODES, [
    'offscreen-dev-worker',
    'offscreen-dev-control-plane',
  ]);
});

test('stopping during startup cancels retries without spawning a forwarder', async () => {
  let spawned = 0;
  const result = await superviseOwnedWebPortForward({
    sessionActive: () => false,
    backendReady: async () => true,
    portOccupied: async () => false,
    spawnForward: () => {
      spawned += 1;
      return { pid: 9, onExit: () => {} };
    },
    readStartTicks: () => '1',
    recordForward: () => {},
    sleep: async () => {},
  });
  assert.equal(result.reason, 'cancelled');
  assert.equal(spawned, 0);
});

import { collectSelectedSlotReadiness, LAB_RESOURCES } from '../src/application/dev-status.mjs';

test('optional agent-worker status: absent input leaves snapshot keys; parked zero never gates readiness', () => {
  const base = {
    namespace: 'offscreen-dev-1', deploymentReadiness: Object.fromEntries(LAB_RESOURCES.map((n) => [n, true])),
    useRemoteObservations: false, observeDeployments: false,
    evaluateDevLoadedRuntimeReadiness: () => ({ ready: true, reason: 'ok', currentGeneration: 'g' }),
    assessWebDevServerReadiness: () => ({ ready: true, reason: 'ok', currentGeneration: 'g' }),
  };
  const plain = collectSelectedSlotReadiness(base);
  assert.equal('agentWorker' in plain, false);
  assert.equal(plain.runtimeReady, true);
  const uid = '33333333-3333-4333-8333-333333333333';
  const b = { ref: `offscreen-dev-workspace:agent-${'a'.repeat(64)}`, fingerprint: 'a'.repeat(64), digest: `sha256:${'b'.repeat(64)}`, bundleSha256: 'e'.repeat(64), nodes: { n1: { configId: `sha256:${'c'.repeat(64)}`, manifestDigest: `sha256:${'d'.repeat(64)}`, targetDigest: `sha256:${'b'.repeat(64)}` } } };
  const record = { version: 1, namespaceUid: '11111111-1111-4111-8111-111111111111', temporalNamespaceId: '22222222-2222-4222-8222-222222222222', deploymentUid: uid, createAttemptId: '44444444-4444-4444-8444-444444444444', phase: 'parked', binding: b, desiredReplicas: 0, memoryProfile: 'lean', manifestSha256: 'f'.repeat(64) };
  const zero = { ok: true, deployment: { metadata: { uid }, spec: { replicas: 0 }, status: {} }, replicaSets: [], pods: [] };
  const parked = collectSelectedSlotReadiness({ ...base, agentWorker: { record, observation: zero } });
  assert.equal(parked.agentWorker.state, 'parked');
  assert.equal(parked.runtimeReady, true);
  const drift = collectSelectedSlotReadiness({ ...base, agentWorker: { record, observation: { ...zero, pods: [{}] } } });
  assert.equal(drift.agentWorker.state, 'parked-violation');
  assert.equal(drift.runtimeReady, false);
});

test('web readiness requires /healthz/ready 200 in addition to public sign-in', () => {
  const assess = (patch) => assessWebDevServerReadiness({ ...healthy, ...patch });
  assert.equal(assess({}).ready, true);
  for (const readyHttpStatus of [null, 503, 500, 404, 204, 0, undefined]) {
    const refused = assess({ readyHttpStatus });
    assert.equal(refused.ready, false, String(readyHttpStatus));
    assert.equal(refused.reason, 'web_ready_unavailable');
  }
  const missing = { ...healthy };
  delete missing.readyHttpStatus;
  const absent = assessWebDevServerReadiness(missing);
  assert.equal(absent.ready, false);
  assert.equal(absent.reason, 'web_ready_unavailable');
  // sign-in alone is not ready; a failed sign-in keeps its own reason.
  assert.equal(assess({ httpStatus: 200, readyHttpStatus: null }).ready, false);
  assert.equal(assess({ httpStatus: 500, readyHttpStatus: 200 }).reason, 'http_unsuccessful');
});

test('identity refusals stay ahead of the ready probe', () => {
  const wrongImage = assessWebDevServerReadiness({
    ...healthy,
    readyHttpStatus: 200,
    pod: { ...healthy.pod, image: 'other' },
  });
  assert.equal(wrongImage.reason, 'image_mismatch');
  const wrongImageNoReady = assessWebDevServerReadiness({
    ...healthy,
    readyHttpStatus: null,
    pod: { ...healthy.pod, image: 'other' },
  });
  assert.equal(wrongImageNoReady.reason, 'image_mismatch');
  const noPod = assessWebDevServerReadiness({ ...healthy, readyHttpStatus: 200, pod: null });
  assert.equal(noPod.reason, 'web_pod_not_ready');
  const foreign = assessWebDevServerReadiness({
    ...healthy,
    readyHttpStatus: 200,
    pod: { ...healthy.pod, namespace: 'offscreen-dev-9' },
  });
  assert.equal(foreign.reason, 'namespace_mismatch');
});

function mockedKubectl({ readyStdout = '200', readyStatus = 0, podReady = 'true' } = {}) {
  const calls = [];
  const run = (args) => {
    calls.push(args);
    const joined = args.join(' ');
    if (joined.includes('get pod')) {
      return { status: 0, stdout: `dev-5 ${podReady} offscreen-dev:gen sha256:abc` };
    }
    if (joined.includes('/healthz/ready')) return { status: readyStatus, stdout: readyStdout };
    if (joined.includes('/sign-in')) return { status: 0, stdout: '200' };
    if (joined.includes('get deploy')) return { status: 0, stdout: 'offscreen-dev:gen' };
    return { status: 1, stdout: '' };
  };
  return { run, calls };
}

test('collector adds exactly one in-pod /healthz/ready exec and reports readyHttpStatus', () => {
  const { run, calls } = mockedKubectl();
  const web = collectWebDevServerReadiness({ namespace: 'dev-5', run });
  assert.equal(web.readyHttpStatus, 200);
  assert.equal(web.httpStatus, 200);
  assert.equal(calls.length, 4);
  const execs = calls.filter((args) => args.includes('exec'));
  assert.equal(execs.length, 2);
  assert.equal(execs.filter((args) => args.join(' ').includes('127.0.0.1:3000/healthz/ready')).length, 1);
  assert.equal(execs.filter((args) => args.join(' ').includes('127.0.0.1:3000/sign-in')).length, 1);
  for (const args of execs) assert.deepEqual(args.slice(0, 4), ['--context', 'kind-offscreen-dev', '-n', 'dev-5']);
  assert.equal(assessWebDevServerReadiness(web).ready, true);
});

test('collector maps a failed or 503 ready probe to a refusal and skips it for a not-ready pod', () => {
  const failed = collectWebDevServerReadiness({ namespace: 'dev-5', ...mockedKubectl({ readyStatus: 1, readyStdout: '' }) });
  assert.equal(failed.readyHttpStatus, null);
  assert.equal(assessWebDevServerReadiness(failed).reason, 'web_ready_unavailable');
  const unavailable = collectWebDevServerReadiness({ namespace: 'dev-5', ...mockedKubectl({ readyStdout: '503' }) });
  assert.equal(unavailable.readyHttpStatus, 503);
  assert.equal(assessWebDevServerReadiness(unavailable).ready, false);
  const idle = mockedKubectl({ podReady: 'false' });
  const notReady = collectWebDevServerReadiness({ namespace: 'dev-5', run: idle.run });
  assert.equal(notReady.readyHttpStatus, null);
  assert.equal(idle.calls.filter((args) => args.includes('exec')).length, 0);
});
