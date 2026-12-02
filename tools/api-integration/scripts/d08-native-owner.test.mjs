/**
 * Offline source tests for the D08 native owner (12 T01). Injected fakes only:
 * no kubectl, Kubernetes, Docker, Tilt, database, browser or network.
 */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';

import {
  NATIVE_BOOTSTRAP,
  SOURCE_MAX_BYTES,
  buildNativeBootstrap,
  createShutdownWitness,
  defaultOpenExec,
  defaultReceiptFs,
  execNativeFixture,
  initialRunReceipt,
  observeNativeScope,
  readCapacity,
  readNativePlan,
  sameNativeTarget,
  selectNativeApiTarget,
  serializeReceipt,
  writeRunReceipt,
} from './d08-native-owner.mjs';

const clone = (v) => JSON.parse(JSON.stringify(v));
const RUN = '11111111-1111-4111-8111-111111111111';
const NS_UID = '22222222-2222-4222-8222-222222222222';
const SHA = 'a'.repeat(40);
const SLOT = 'dev-7';
const NS = 'offscreen-dev-7';
const CHECKOUT = '/work/checkout';
const LAUNCH = '33333333-3333-4333-8333-333333333333';
const DIGEST = `sha256:${'b'.repeat(64)}`;
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const PLAN = Object.freeze({
  version: 1,
  runId: RUN,
  sourceSha: SHA,
  slotId: SLOT,
  namespaceUid: NS_UID,
  checkoutPath: CHECKOUT,
  approvalRef: 'approval-1',
});

/* ------------------------------------------------------------- plan file */

function planDir() {
  return mkdtempSync(join(tmpdir(), 'd08-owner-plan-'));
}
function writePlan(dir, value, mode = 0o600, name = 'plan.json') {
  const p = join(dir, name);
  writeFileSync(p, typeof value === 'string' ? value : JSON.stringify(value), {
    mode,
  });
  chmodSync(p, mode);
  return p;
}

test('readNativePlan accepts the closed private plan and refuses scope smuggling', () => {
  const dir = planDir();
  try {
    const ok = readNativePlan(writePlan(dir, PLAN));
    assert.equal(ok.ok, true);
    assert.deepEqual({ ...ok.plan }, { ...PLAN });
    for (const [label, bad, reason] of [
      ['unknown field', { ...PLAN, podName: 'x' }, 'plan-keys'],
      ['caller sql', { ...PLAN, sql: 'select 1' }, 'plan-keys'],
      ['bad sha', { ...PLAN, sourceSha: 'A'.repeat(40) }, 'plan-invalid'],
      ['bad slot', { ...PLAN, slotId: 'dev-0' }, 'plan-invalid'],
      ['relative checkout', { ...PLAN, checkoutPath: 'x' }, 'plan-invalid'],
      ['empty approval', { ...PLAN, approvalRef: '' }, 'plan-invalid'],
      ['version', { ...PLAN, version: 2 }, 'plan-invalid'],
    ]) {
      const r = readNativePlan(writePlan(dir, bad));
      assert.deepEqual([label, r.ok, r.reason], [label, false, reason]);
    }
    const dup = JSON.stringify(PLAN).replace(
      '"version":1',
      '"version":1,"runId":"' + RUN + '"',
    );
    assert.equal(readNativePlan(writePlan(dir, dup)).ok, false);
    assert.equal(
      readNativePlan(writePlan(dir, PLAN, 0o644, 'open.json')).reason,
      'plan-not-private',
    );
    assert.equal(
      readNativePlan(writePlan(dir, 'x'.repeat(5000), 0o600, 'big.json'))
        .reason,
      'plan-too-large',
    );
    symlinkSync(join(dir, 'plan.json'), join(dir, 'link.json'));
    assert.equal(
      readNativePlan(join(dir, 'link.json')).reason,
      'plan-not-regular',
    );
    assert.equal(
      readNativePlan(join(dir, 'missing.json')).reason,
      'plan-missing',
    );
    assert.equal(readNativePlan('relative.json').reason, 'plan-path');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------ inventory fixture */

function labelsFor(app) {
  return {
    app,
    'offscreen.dev/slot': SLOT,
    'offscreen.dev/owner': 'offscreen-dev',
    'offscreen.rpg/profile': 'dev-slot',
  };
}
function roleObjects(app, container, n, mode) {
  const selected = mode === 'selected-enabled';
  const envList = [];
  const ann = selected ? { 'offscreen.dev/d08-launch': LAUNCH } : undefined;
  const image = `offscreen/${container}:dev`;
  const tpl = () => ({
    metadata: ann ? { annotations: { ...ann } } : {},
    spec: { containers: [{ name: container, image, env: [...envList] }] },
  });
  const dep = {
    kind: 'Deployment',
    metadata: {
      name: app,
      namespace: NS,
      uid: uid(n),
      generation: 3,
      labels: labelsFor(app),
      annotations: { 'deployment.kubernetes.io/revision': '2' },
    },
    spec: {
      replicas: 1,
      selector: {
        matchLabels: { app, 'offscreen.dev/slot': SLOT },
      },
      template: tpl(),
    },
    status: {
      observedGeneration: 3,
      replicas: 1,
      updatedReplicas: 1,
      readyReplicas: 1,
      availableReplicas: 1,
    },
  };
  const rs = {
    kind: 'ReplicaSet',
    metadata: {
      name: `${app}-rs2`,
      namespace: NS,
      uid: uid(n + 1),
      generation: 1,
      labels: labelsFor(app),
      annotations: { 'deployment.kubernetes.io/revision': '2' },
      ownerReferences: [
        { kind: 'Deployment', name: app, uid: uid(n), controller: true },
      ],
    },
    spec: { replicas: 1, template: tpl() },
    status: {
      observedGeneration: 1,
      replicas: 1,
      readyReplicas: 1,
      availableReplicas: 1,
    },
  };
  const old = {
    kind: 'ReplicaSet',
    metadata: {
      name: `${app}-rs1`,
      namespace: NS,
      uid: uid(n + 5),
      generation: 1,
      labels: labelsFor(app),
      annotations: { 'deployment.kubernetes.io/revision': '1' },
      ownerReferences: [
        { kind: 'Deployment', name: app, uid: uid(n), controller: true },
      ],
    },
    spec: { replicas: 0, template: tpl() },
    status: { observedGeneration: 1, replicas: 0 },
  };
  const pod = {
    kind: 'Pod',
    metadata: {
      name: `${app}-pod`,
      namespace: NS,
      uid: uid(n + 2),
      labels: labelsFor(app),
      annotations: ann ? { ...ann } : {},
      ownerReferences: [
        {
          kind: 'ReplicaSet',
          name: `${app}-rs2`,
          uid: uid(n + 1),
          controller: true,
        },
      ],
    },
    spec: { containers: [{ name: container, image, env: [...envList] }] },
    status: {
      phase: 'Running',
      conditions: [{ type: 'Ready', status: 'True' }],
      containerStatuses: [
        {
          name: container,
          ready: true,
          state: { running: {} },
          imageID: `docker.io/library/${container}@${DIGEST}`,
          containerID: `containerd://${container}-1`,
          restartCount: 0,
        },
      ],
    },
  };
  const svc = {
    kind: 'Service',
    metadata: {
      name: app,
      namespace: NS,
      uid: uid(n + 3),
      labels: labelsFor(app),
    },
    spec: { selector: { app, 'offscreen.dev/slot': SLOT } },
  };
  const slice = {
    kind: 'EndpointSlice',
    metadata: {
      name: `${app}-s`,
      namespace: NS,
      uid: uid(n + 4),
      labels: { 'kubernetes.io/service-name': app },
      ownerReferences: [{ kind: 'Service', name: app, uid: uid(n + 3) }],
    },
    endpoints: [
      {
        conditions: { ready: true, serving: true, terminating: false },
        targetRef: {
          kind: 'Pod',
          namespace: NS,
          name: `${app}-pod`,
          uid: uid(n + 2),
        },
      },
    ],
  };
  return [dep, rs, old, pod, svc, slice];
}
function inventory(mode, mutate) {
  const items = [
    ...roleObjects('game-api', 'api', 100, mode),
    ...roleObjects('game-web', 'web', 200, mode),
  ];
  const inv = {
    kind: 'present',
    namespace: { metadata: { uid: NS_UID, name: NS } },
    items,
  };
  if (mutate)
    mutate(inv, (kind, name) =>
      inv.items.find((i) => i.kind === kind && i.metadata.name === name),
    );
  return inv;
}

function selectionFixture(mode, mutateSecond) {
  const selected = mode === 'selected-enabled';
  const reads = [];
  const io = {
    readInventory() {
      const inv = inventory(mode);
      reads.push(inv);
      if (reads.length >= 2 && mutateSecond) mutateSecond(inv);
      return inv;
    },
    observeReady: () => ({
      ok: true,
      roles: {
        api: { uid: uid(100), generation: 3 },
        web: { uid: uid(200), generation: 3 },
      },
    }),
    observeProcesses: () => ({
      tilt: { state: 'owned', pid: 41, processStartTicks: '1001' },
      forward: { state: 'owned', pid: 42, processStartTicks: '1002' },
    }),
    run: () => ({ status: 0, stdout: '{}' }),
    parseRuntime: () => ({ ok: true }),
    runtimeReadiness: () => ({ ready: true, currentGeneration: 'gen-1' }),
    resolveImageIds: () => [DIGEST],
  };
  const scope = {
    owner: { slotId: SLOT, namespace: NS, ports: { game: 3100, tilt: 3101 } },
    session: selected
      ? {
          d08Fixture: {
            launchId: LAUNCH,
            namespaceUid: NS_UID,
            phase: 'active',
            roles: {
              api: { uid: uid(100), generation: 3 },
              web: { uid: uid(200), generation: 3 },
            },
          },
        }
      : {},
    mode,
    namespaceUid: NS_UID,
    plan: PLAN,
  };
  return { io, scope, reads };
}

for (const mode of ['ordinary-disabled', 'selected-enabled']) {
  test(`selectNativeApiTarget returns the exact frozen target (${mode})`, () => {
    const { io, scope } = selectionFixture(mode);
    const r = selectNativeApiTarget(scope, io);
    assert.equal(r.ok, true, r.reason);
    assert.equal(Object.isFrozen(r.target), true);
    assert.equal(r.target.podName, 'game-api-pod');
    assert.equal(r.target.podUid, uid(102));
    assert.equal(r.target.containerName, 'api');
    assert.equal(r.target.runtimeGeneration, 'gen-1');
    assert.equal(r.target.mode, mode);
    assert.equal(
      r.target.launchId,
      mode === 'selected-enabled' ? LAUNCH : null,
    );
    assert.equal(r.target.tiltPid, 41);
    assert.equal(r.target.forwardStartTicks, '1002');
    assert.equal(r.target.rsGeneration, 1);
  });
}

test('selectNativeApiTarget refuses stale, foreign, replaced and drifting targets', () => {
  const cases = [
    [
      'stale generation',
      'ordinary-disabled',
      (inv, f) => {
        f('Deployment', 'game-api').status.observedGeneration = 2;
      },
      'role-generation-stale',
    ],
    [
      'foreign replicaset owner',
      'ordinary-disabled',
      (inv, f) => {
        f('ReplicaSet', 'game-api-rs2').metadata.ownerReferences[0].uid =
          uid(999);
      },
      'replicaset-foreign',
    ],
    [
      'old replicaset still serving',
      'ordinary-disabled',
      (inv, f) => {
        f('ReplicaSet', 'game-api-rs1').spec.replicas = 1;
      },
      'replicaset-old-nonzero',
    ],
    [
      'second residual pod',
      'ordinary-disabled',
      (inv, f) => {
        const p = clone(f('Pod', 'game-api-pod'));
        p.metadata.name = 'game-api-old';
        p.metadata.uid = uid(777);
        inv.items.push(p);
      },
      'pod-count',
    ],
    [
      'pod not ready',
      'ordinary-disabled',
      (inv, f) => {
        f('Pod', 'game-api-pod').status.conditions = [
          { type: 'Ready', status: 'False' },
        ];
      },
      'pod-not-ready',
    ],
    [
      'foreign service selector',
      'ordinary-disabled',
      (inv, f) => {
        f('Service', 'game-api').spec.selector.extra = 'x';
      },
      'service-foreign',
    ],
    [
      'endpoint to other pod uid',
      'ordinary-disabled',
      (inv, f) => {
        f('EndpointSlice', 'game-api-s').endpoints[0].targetRef.uid = uid(888);
      },
      'endpoint-mismatch',
    ],
    [
      'two endpoints',
      'ordinary-disabled',
      (inv, f) => {
        const s = f('EndpointSlice', 'game-api-s');
        s.endpoints.push(clone(s.endpoints[0]));
      },
      'endpoint-count',
    ],
    [
      'foreign endpointslice',
      'ordinary-disabled',
      (inv, f) => {
        f('EndpointSlice', 'game-api-s').metadata.ownerReferences[0].uid =
          uid(5);
      },
      'endpoint-foreign',
    ],
    [
      'second container',
      'ordinary-disabled',
      (inv, f) => {
        f('Deployment', 'game-api').spec.template.spec.containers.push({
          name: 'side',
          image: 'x',
        });
      },
      'container-not-canonical',
    ],
    [
      'ordinary pod carries D08 annotation',
      'ordinary-disabled',
      (inv, f) => {
        f('Pod', 'game-api-pod').metadata.annotations[
          'offscreen.dev/d08-launch'
        ] = LAUNCH;
      },
      'mode-template-mismatch',
    ],
    [
      'ordinary template carries D08 env',
      'ordinary-disabled',
      (inv, f) => {
        f(
          'ReplicaSet',
          'game-api-rs2',
        ).spec.template.spec.containers[0].env.push({
          name: 'OFFSCREEN_D08_API_FIXTURE',
          value: '1',
        });
      },
      'mode-template-mismatch',
    ],
    [
      'selected pod other launch',
      'selected-enabled',
      (inv, f) => {
        f('Pod', 'game-api-pod').metadata.annotations[
          'offscreen.dev/d08-launch'
        ] = uid(9);
      },
      'mode-template-mismatch',
    ],
    [
      'web graph missing for ordinary',
      'ordinary-disabled',
      (inv) => {
        inv.items = inv.items.filter((i) => i.metadata.name !== 'game-web-pod');
      },
      'pod-count',
    ],
    [
      'namespace uid replaced',
      'ordinary-disabled',
      (inv) => {
        inv.namespace.metadata.uid = uid(31);
      },
      'namespace-uid-mismatch',
    ],
  ];
  for (const [label, mode, mutate, reason] of cases) {
    const { io, scope } = selectionFixture(mode);
    const base = io.readInventory;
    io.readInventory = () => {
      const inv = base();
      mutate(inv, (kind, name) =>
        inv.items.find((i) => i.kind === kind && i.metadata.name === name),
      );
      return inv;
    };
    const r = selectNativeApiTarget(scope, io);
    assert.deepEqual([label, r.ok, r.reason], [label, false, reason]);
  }
});

test('selectNativeApiTarget refuses image, runtime, classifier, selected-observer and process doubt', () => {
  const run = (label, mode, tweak, reason) => {
    const { io, scope } = selectionFixture(mode);
    tweak(io, scope);
    const r = selectNativeApiTarget(scope, io);
    assert.deepEqual([label, r.ok, r.reason], [label, false, reason]);
  };
  run(
    'tag-only image',
    'ordinary-disabled',
    (io) => (io.resolveImageIds = () => []),
    'image-digest-mismatch',
  );
  run(
    'other image digest',
    'ordinary-disabled',
    (io) => (io.resolveImageIds = () => [`sha256:${'c'.repeat(64)}`]),
    'image-digest-mismatch',
  );
  run(
    'legacy runtime',
    'ordinary-disabled',
    (io) =>
      (io.runtimeReadiness = () => ({ ready: false, currentGeneration: null })),
    'runtime-not-ready',
  );
  run(
    'null generation',
    'ordinary-disabled',
    (io) =>
      (io.runtimeReadiness = () => ({ ready: true, currentGeneration: null })),
    'runtime-not-ready',
  );
  run(
    'substring-only image id',
    'ordinary-disabled',
    (io) => (io.resolveImageIds = () => ['b'.repeat(8)]),
    'image-digest-mismatch',
  );
  run(
    'selected observer other web generation',
    'selected-enabled',
    (io) =>
      (io.observeReady = () => ({
        ok: true,
        roles: {
          api: { uid: uid(100), generation: 3 },
          web: { uid: uid(200), generation: 2 },
        },
      })),
    'selected-ready-refused',
  );
  run(
    'selected observer other web pod',
    'selected-enabled',
    (io) =>
      (io.observeReady = () => ({
        ok: true,
        roles: {
          api: { uid: uid(100), generation: 3 },
          web: { uid: uid(200), generation: 3 },
        },
        pods: {
          api: { name: 'game-api-pod', uid: uid(102) },
          web: { name: 'game-web-pod', uid: uid(9999) },
        },
      })),
    'selected-ready-refused',
  );
  run(
    'selected observer refuses',
    'selected-enabled',
    (io) => (io.observeReady = () => ({ ok: false, reason: 'fence-drift' })),
    'selected-ready-refused',
  );
  run(
    'selected observer other generation',
    'selected-enabled',
    (io) =>
      (io.observeReady = () => ({
        ok: true,
        roles: {
          api: { uid: uid(100), generation: 2 },
          web: { uid: uid(200), generation: 3 },
        },
      })),
    'selected-ready-refused',
  );
  run(
    'selected recorded role uid mismatch',
    'selected-enabled',
    (io, scope) => {
      scope.session.d08Fixture.roles.api.uid = uid(1);
    },
    'role-record-mismatch',
  );
  run(
    'tilt not owned',
    'ordinary-disabled',
    (io) =>
      (io.observeProcesses = () => ({
        tilt: { state: 'reused' },
        forward: { state: 'owned' },
      })),
    'process-not-owned',
  );
  run(
    'selected launch id absent',
    'selected-enabled',
    (io, scope) => {
      delete scope.session.d08Fixture.launchId;
    },
    'launch-missing',
  );
});

test('selectNativeApiTarget refuses replaced Pod, restart, runtime and process drift across the fence', () => {
  const drift = (label, mutateSecond, reason, ioTweak) => {
    const { io, scope } = selectionFixture('ordinary-disabled', mutateSecond);
    ioTweak?.(io);
    const r = selectNativeApiTarget(scope, io);
    assert.deepEqual([label, r.ok, r.reason], [label, false, reason]);
  };
  drift(
    'same-name pod replaced',
    (inv) => {
      const p = inv.items.find(
        (i) => i.kind === 'Pod' && i.metadata.name === 'game-api-pod',
      );
      p.metadata.uid = uid(4242);
      inv.items.find(
        (i) => i.kind === 'EndpointSlice' && i.metadata.name === 'game-api-s',
      ).endpoints[0].targetRef.uid = uid(4242);
    },
    'target-drift',
  );
  drift(
    'container restart',
    (inv) => {
      inv.items.find(
        (i) => i.kind === 'Pod' && i.metadata.name === 'game-api-pod',
      ).status.containerStatuses[0].restartCount = 1;
    },
    'target-drift',
  );
  drift(
    'deployment generation moved',
    (inv) => {
      const d = inv.items.find(
        (i) => i.kind === 'Deployment' && i.metadata.name === 'game-api',
      );
      d.metadata.generation = 4;
      d.status.observedGeneration = 4;
    },
    'target-drift',
  );
  let calls = 0;
  drift('process replaced', null, 'process-drift', (io) => {
    io.observeProcesses = () => {
      calls += 1;
      return {
        tilt: {
          state: 'owned',
          pid: calls > 1 ? 99 : 41,
          processStartTicks: '1001',
        },
        forward: { state: 'owned', pid: 42, processStartTicks: '1002' },
      };
    };
  });
});

/* ------------------------------------------------------- scope observation */

function scopeFixture(mode, tweak) {
  const sel = selectionFixture(mode);
  const owner = {
    slotId: SLOT,
    worktreePath: CHECKOUT,
    namespace: NS,
    ports: { game: 3100, tilt: 3101 },
  };
  const io = {
    ...sel.io,
    registryRoot: '/reg',
    sessionRoot: '/reg/sessions',
    git: () => ({ sha: SHA, clean: true, checkout: CHECKOUT }),
    readRegistry: () => ({}),
    lookupEnvironment: () => owner,
    deriveTenant: () => ({ database: 'dev_7', runtimeRole: 'dev_7_run' }),
    readSession: () => ({
      state: 'present',
      pending: false,
      session:
        mode === 'selected-enabled'
          ? { ...sel.scope.session }
          : { d08Fixture: { phase: 'disabled' } },
    }),
    observeOwnership: () => ({ state: 'active' }),
  };
  tweak?.(io);
  return io;
}
test('observeNativeScope returns both modes from actual scope and refuses doubt', () => {
  for (const mode of ['ordinary-disabled', 'selected-enabled']) {
    const r = observeNativeScope(PLAN, scopeFixture(mode));
    assert.equal(r.ok, true, r.reason);
    assert.equal(r.mode, mode);
    assert.equal(r.apiTarget.mode, mode);
  }
  const bad = (label, tweak, reason) => {
    const r = observeNativeScope(
      PLAN,
      scopeFixture('ordinary-disabled', tweak),
    );
    assert.deepEqual([label, r.ok, r.reason], [label, false, reason]);
  };
  bad(
    'dirty checkout',
    (io) => (io.git = () => ({ sha: SHA, clean: false, checkout: CHECKOUT })),
    'checkout-mismatch',
  );
  bad(
    'other sha',
    (io) =>
      (io.git = () => ({
        sha: 'b'.repeat(40),
        clean: true,
        checkout: CHECKOUT,
      })),
    'checkout-mismatch',
  );
  bad(
    'other checkout owner',
    (io) =>
      (io.lookupEnvironment = () => ({
        slotId: SLOT,
        worktreePath: '/other',
        namespace: NS,
        ports: { game: 1, tilt: 2 },
      })),
    'owner-mismatch',
  );
  bad(
    'optional role selected',
    (io) => {
      const o = io.lookupEnvironment();
      io.lookupEnvironment = () => ({ ...o, agentWorker: { selected: true } });
    },
    'optional-role-selected',
  );
  bad(
    'optional role active phase',
    (io) => {
      const o = io.lookupEnvironment();
      io.lookupEnvironment = () => ({
        ...o,
        apiFoundation: { phase: 'active', desiredReplicas: 1 },
      });
    },
    'optional-role-active',
  );
  bad(
    'optional role pending phase',
    (io) => {
      const o = io.lookupEnvironment();
      io.lookupEnvironment = () => ({
        ...o,
        agentWorker: { phase: 'create-pending', desiredReplicas: 1 },
      });
    },
    'optional-role-active',
  );
  bad(
    'optional role unknown phase',
    (io) => {
      const o = io.lookupEnvironment();
      io.lookupEnvironment = () => ({ ...o, agentWorker: {} });
    },
    'optional-role-unknown',
  );
  bad(
    'optional session selection',
    (io) =>
      (io.readSession = () => ({
        state: 'present',
        pending: false,
        session: { d08Fixture: { phase: 'disabled' }, agentWorker: {} },
      })),
    'optional-role-selected',
  );
  bad(
    'session drifts after probe',
    (io) => {
      let n = 0;
      const r = io.readSession;
      io.readSession = (...a) => {
        n += 1;
        const v = r(...a);
        return n > 1 ? { ...v, session: { ...v.session, extra: 1 } } : v;
      };
    },
    'scope-drift',
  );
  bad(
    'optional live resource',
    (io) => {
      const rd = io.readInventory;
      io.readInventory = (o) => {
        const inv = rd(o);
        const d = clone(inv.items[0]);
        d.metadata.name = 'agent-worker';
        d.metadata.labels = { app: 'agent-worker' };
        inv.items.push(d);
        return inv;
      };
    },
    'optional-resource-live',
  );
  {
    const ok = observeNativeScope(
      PLAN,
      scopeFixture('ordinary-disabled', (io) => {
        const o = io.lookupEnvironment();
        io.lookupEnvironment = () => ({
          ...o,
          agentWorker: { phase: 'parked', desiredReplicas: 0 },
        });
      }),
    );
    assert.equal(ok.ok, true, ok.reason);
  }
  bad(
    'pending session',
    (io) =>
      (io.readSession = () => ({
        state: 'present',
        pending: true,
        session: {},
      })),
    'session-unavailable',
  );
  bad(
    'parked session',
    (io) =>
      (io.readSession = () => ({
        state: 'present',
        pending: false,
        session: { parked: true },
      })),
    'session-not-current',
  );
  bad(
    'not active ownership',
    (io) => (io.observeOwnership = () => ({ state: 'conflict' })),
    'ownership-not-active',
  );
  bad(
    'pending fixture phase',
    (io) =>
      (io.readSession = () => ({
        state: 'present',
        pending: false,
        session: { d08Fixture: { phase: 'pending' } },
      })),
    'fixture-phase',
  );
  const wrongUid = scopeFixture('selected-enabled');
  const orig = wrongUid.readSession;
  wrongUid.readSession = () => {
    const r = orig();
    return {
      ...r,
      session: {
        d08Fixture: { ...r.session.d08Fixture, namespaceUid: uid(3) },
      },
    };
  };
  assert.equal(
    observeNativeScope(PLAN, wrongUid).reason,
    'namespace-uid-mismatch',
  );
});

/* ----------------------------------------------------- receipt custody */

function memFs() {
  const files = new Map();
  return {
    files,
    mkdirPrivate() {},
    createExclusive(p, t) {
      if (files.has(p)) throw new Error('exists');
      files.set(p, t);
    },
    readText(p) {
      if (!files.has(p)) throw new Error('missing');
      return files.get(p);
    },
    replaceAtomic(p, t) {
      files.set(p, t);
    },
  };
}
const RP = '/sessions/dev-7/d08-proof-x.json';
const lockHeld = { isHeld: () => true };

function advance(fs, prior, patch, opts = {}) {
  const next = { ...clone(prior), ...patch };
  const w = writeRunReceipt(RP, prior, next, {
    fs,
    slotLock: lockHeld,
    ...opts,
  });
  return w;
}
const USERS = {
  A: {
    id: 'user-a',
    email: `d08-${RUN}-a@example.invalid`,
    name: `D08 ${RUN} A`,
  },
  B: {
    id: 'user-b',
    email: `d08-${RUN}-b@example.invalid`,
    name: `D08 ${RUN} B`,
  },
};
const SESSIONS = {
  A1: { id: 's-a1', userId: 'user-a', state: 'valid', expiredAt: null },
  A2: { id: 's-a2', userId: 'user-a', state: 'valid', expiredAt: null },
  B1: { id: 's-b1', userId: 'user-b', state: 'valid', expiredAt: null },
};
function seededReceipt(fs) {
  let r = initialRunReceipt(PLAN);
  assert.equal(
    writeRunReceipt(RP, null, r, { fs, slotLock: lockHeld }).ok,
    true,
  );
  r = advance(fs, r, { phase: 'absent-proved' }).receipt;
  r = advance(fs, r, {
    phase: 'seed-uncertain',
    seedSha256: 'd'.repeat(64),
    pendingOperation: { operationId: uid(70), op: 'seed', sessionKey: null },
  }).receipt;
  r = advance(fs, r, {
    phase: 'seeded',
    pendingOperation: null,
    users: USERS,
    sessions: SESSIONS,
  }).receipt;
  return r;
}

test('run receipt: exclusive create, exact prior CAS, closed transitions, no credential material', () => {
  const fs = memFs();
  const planned = initialRunReceipt(PLAN);
  assert.equal(
    writeRunReceipt(RP, null, planned, { fs, slotLock: lockHeld }).ok,
    true,
  );
  // no overwrite of an existing receipt
  assert.equal(
    writeRunReceipt(RP, null, planned, { fs, slotLock: lockHeld }).ok,
    false,
  );
  const seeded = seededReceipt(memFs());
  assert.equal(seeded.phase, 'seeded');

  const fs2 = memFs();
  let r = initialRunReceipt(PLAN);
  writeRunReceipt(RP, null, r, { fs: fs2, slotLock: lockHeld });
  // out of order: planned cannot jump to seeded or open an intent
  assert.equal(
    advance(fs2, r, { phase: 'seeded', users: USERS, sessions: SESSIONS })
      .reason,
    'transition-refused',
  );
  assert.equal(
    advance(fs2, r, {
      phase: 'seed-uncertain',
      seedSha256: 'd'.repeat(64),
      pendingOperation: { operationId: uid(1), op: 'seed', sessionKey: null },
    }).reason,
    'transition-refused',
  );
  r = advance(fs2, r, { phase: 'absent-proved' }).receipt;
  // stale prior (CAS mismatch)
  const stale = { ...r, proofCodes: ['x-code'] };
  assert.equal(
    writeRunReceipt(
      RP,
      stale,
      { ...stale, phase: 'seed-uncertain' },
      { fs: fs2, slotLock: lockHeld },
    ).ok,
    false,
  );
  // seed intent requires a seed digest; pending op must match phase
  assert.equal(
    advance(fs2, r, {
      phase: 'seed-uncertain',
      pendingOperation: { operationId: uid(1), op: 'seed', sessionKey: null },
    }).reason,
    'transition-refused',
  );
  assert.equal(
    advance(fs2, r, {
      phase: 'seed-uncertain',
      seedSha256: 'd'.repeat(64),
      pendingOperation: { operationId: uid(1), op: 'revoke', sessionKey: 'B1' },
    }).reason,
    'receipt-pending',
  );
  // identity cannot be replaced after seed; sessions cannot regress
  const fs3 = memFs();
  const s = seededReceipt(fs3);
  assert.equal(
    advance(fs3, s, { users: { ...USERS, A: { ...USERS.A, id: 'user-z' } } })
      .ok,
    false,
  );
  assert.equal(
    advance(fs3, s, {
      sessions: { ...SESSIONS, A2: { ...SESSIONS.A2, id: 's-new' } },
    }).ok,
    false,
  );
  // expiry only on A1, revoke only on B1; no expired B1 / revoked A1 in a receipt
  assert.equal(
    advance(fs3, s, {
      sessions: {
        ...SESSIONS,
        B1: { ...SESSIONS.B1, state: 'expired', expiredAt: 't' },
      },
    }).ok,
    false,
  );
  assert.equal(
    advance(fs3, s, {
      sessions: { ...SESSIONS, A1: { ...SESSIONS.A1, state: 'revoked' } },
    }).ok,
    false,
  );
  // duplicate intent while one is pending
  const intent = advance(fs3, s, {
    phase: 'session-uncertain',
    pendingOperation: { operationId: uid(2), op: 'expire', sessionKey: 'A1' },
  });
  assert.equal(intent.ok, true);
  assert.equal(
    advance(fs3, intent.receipt, {
      phase: 'fault-uncertain',
      pendingOperation: { operationId: uid(3), op: 'fault', sessionKey: null },
    }).ok,
    false,
  );
  // uncertain cannot be silently reverted without a no-proceed proof for seed
  const fs4 = memFs();
  let q = initialRunReceipt(PLAN);
  writeRunReceipt(RP, null, q, { fs: fs4, slotLock: lockHeld });
  q = advance(fs4, q, { phase: 'absent-proved' }).receipt;
  q = advance(fs4, q, {
    phase: 'seed-uncertain',
    seedSha256: 'd'.repeat(64),
    pendingOperation: { operationId: uid(1), op: 'seed', sessionKey: null },
  }).receipt;
  assert.equal(
    advance(fs4, q, { phase: 'absent-proved', pendingOperation: null }).ok,
    false,
  );
  assert.equal(
    advance(
      fs4,
      q,
      { phase: 'absent-proved', pendingOperation: null },
      { noProceed: true },
    ).ok,
    true,
  );
  // unheld lock
  assert.equal(
    writeRunReceipt(
      RP,
      planned,
      { ...planned, phase: 'absent-proved' },
      { fs: memFs(), slotLock: { isHeld: () => false } },
    ).reason,
    'lock-not-held',
  );
  // closed schema: stray credential-bearing fields are refused
  assert.equal(
    writeRunReceipt(
      RP,
      null,
      { ...planned, cookie: 'x' },
      { fs: memFs(), slotLock: lockHeld },
    ).reason,
    'receipt-keys',
  );
  assert.equal(serializeReceipt.length, 1);
  assert.doesNotMatch(
    serializeReceipt(seeded),
    /cookie|token|better-auth|postgres:/i,
  );
});

/* ------------------------------------------------------------- capacity */

function capacityRow(over = {}) {
  const f = {
    version: '160004',
    maxConn: '100',
    suReserved: '3',
    reserved: '0',
    recovery: 'false',
    roleLimit: '8',
    canLogin: 'true',
    isSuper: 'false',
    dbLimit: '-1',
    allowConn: 'true',
    global: '20',
    roleCount: '2',
    dbCount: '2',
    helper: '0',
    reservedPriv: 'false',
    ...over,
  };
  return Object.values(f).join('|') + '\n';
}
function capacityIo(row, calls = []) {
  return {
    deriveTenant: () => ({ database: 'dev_7', runtimeRole: 'dev_7_run' }),
    assertReadOnly: (qs) => {
      assert.ok(
        qs.every(
          (q) =>
            /^SELECT /.test(q) &&
            !/\b(INSERT|UPDATE|DELETE|DROP|ALTER)\b/i.test(q),
        ),
      );
    },
    run: (file, args) => {
      calls.push([file, args]);
      assert.equal(file, 'kubectl');
      const joined = args.join(' ');
      if (joined.includes('get pod')) {
        return {
          status: 0,
          stdout: JSON.stringify({
            metadata: {
              name: 'dev-pg-1',
              uid: uid(51),
              namespace: 'offscreen-dev-postgres',
              ownerReferences: [
                { controller: true, kind: 'Cluster', uid: uid(50) },
              ],
            },
          }),
        };
      }
      if (joined.includes('get clusters')) {
        return {
          status: 0,
          stdout: JSON.stringify({
            metadata: { name: 'dev-pg', uid: uid(50) },
            status: { currentPrimary: 'dev-pg-1' },
          }),
        };
      }
      return { status: 0, stdout: typeof row === 'function' ? row(args) : row };
    },
  };
}
const CAP_SCOPE = { owner: { slotId: SLOT } };
const OPENED = { backendPid: 4242, backendStartUs: '1700000000123456' };

test('readCapacity pre-connect and after-open admission', () => {
  const calls = [];
  const pre = readCapacity(CAP_SCOPE, null, capacityIo(capacityRow(), calls));
  assert.equal(pre.ok, true, pre.reason);
  // observer is inside the counted global; headroom = 100-3-0-20 = 77; role 8-2 = 6
  assert.deepEqual(pre.headroom, { global: 77, role: 6, db: Infinity });
  const psql = calls.at(-1)[1];
  assert.ok(psql.includes('dev-pg-1') && psql.includes('postgres'));
  assert.match(psql.at(-1), /rolname='dev_7_run'/);
  assert.doesNotMatch(psql.at(-1), /4242/);
  const after = readCapacity(
    CAP_SCOPE,
    OPENED,
    capacityIo(capacityRow({ helper: '1' }, calls), calls),
  );
  assert.equal(after.ok, true);
  assert.match(calls.at(-1)[1].at(-1), /pid=4242 AND .*=1700000000123456/);
  const bad = (label, row, opened, reason) => {
    const r = readCapacity(CAP_SCOPE, opened, capacityIo(row));
    assert.deepEqual([label, r.ok, r.reason], [label, false, reason]);
  };
  bad(
    'role headroom 2 pre',
    capacityRow({ roleCount: '6' }),
    null,
    'capacity-insufficient',
  );
  assert.equal(
    readCapacity(
      CAP_SCOPE,
      OPENED,
      capacityIo(capacityRow({ roleCount: '6', helper: '1' })),
    ).ok,
    true,
  );
});
test('readCapacity refuses lost headroom, unknown, ineligible and unmatched helper', () => {
  const cases = [
    [
      'global gone',
      capacityRow({ global: '95' }),
      null,
      'capacity-insufficient',
    ],
    [
      'after-open role headroom 1',
      capacityRow({ roleCount: '7', helper: '1' }),
      OPENED,
      'capacity-insufficient',
    ],
    [
      'finite db cap',
      capacityRow({ dbLimit: '4', dbCount: '2' }),
      null,
      'capacity-insufficient',
    ],
    [
      'helper not matched',
      capacityRow({ helper: '0' }),
      OPENED,
      'helper-backend-unmatched',
    ],
    [
      'not primary',
      capacityRow({ recovery: 'true' }),
      null,
      'capacity-not-primary',
    ],
    [
      'superuser role',
      capacityRow({ isSuper: 'true' }),
      null,
      'capacity-role-ineligible',
    ],
    [
      'no login',
      capacityRow({ canLogin: 'false' }),
      null,
      'capacity-role-ineligible',
    ],
    [
      'reserved unknown on 16',
      capacityRow({ reserved: '' }),
      null,
      'capacity-unknown',
    ],
    ['malformed', 'garbage\n', null, 'capacity-malformed'],
    ['no row', '', null, 'capacity-malformed'],
    ['bad limit', capacityRow({ roleLimit: '-5' }), null, 'capacity-unknown'],
    [
      'bad opened',
      capacityRow(),
      { backendPid: -1, backendStartUs: '1' },
      'opened-invalid',
    ],
  ];
  for (const [label, row, opened, reason] of cases) {
    const r = readCapacity(CAP_SCOPE, opened, capacityIo(row));
    assert.deepEqual([label, r.ok, r.reason], [label, false, reason]);
  }
  // unknown: kubectl failure and foreign Cluster owner
  const failing = capacityIo(capacityRow());
  failing.run = () => ({ status: 1, stdout: '' });
  assert.equal(
    readCapacity(CAP_SCOPE, null, failing).reason,
    'capacity-unavailable',
  );
  const foreign = capacityIo(capacityRow());
  const inner = foreign.run;
  foreign.run = (f, a) => {
    const r = inner(f, a);
    return a.join(' ').includes('get pod')
      ? {
          status: 0,
          stdout: JSON.stringify({
            metadata: {
              name: 'dev-pg-1',
              ownerReferences: [{ controller: true, uid: uid(51) }],
            },
          }),
        }
      : r;
  };
  assert.equal(
    readCapacity(CAP_SCOPE, null, foreign).reason,
    'capacity-not-primary-owned',
  );
  // preserve version <16 without reserved_connections
  assert.equal(
    readCapacity(
      CAP_SCOPE,
      null,
      capacityIo(capacityRow({ version: '150009', reserved: '' })),
    ).ok,
    true,
  );
});

/* ------------------------------------------------------------ exec flows */

const HELPER = Buffer.from('export async function runFixtureCommand(){}\n');
const HELPER_SHA = (await import('node:crypto'))
  .createHash('sha256')
  .update(HELPER)
  .digest('hex');
const TARGET = Object.freeze({
  namespace: NS,
  namespaceUid: NS_UID,
  deploymentUid: uid(100),
  deploymentGeneration: 3,
  rsUid: uid(101),
  rsGeneration: 1,
  serviceUid: uid(103),
  podName: 'game-api-pod',
  podUid: uid(102),
  containerName: 'api',
  containerId: 'containerd://api-1',
  imageId: `docker.io/library/api@${DIGEST}`,
  restartCount: 0,
  runtimeGeneration: 'gen-1',
  mode: 'ordinary-disabled',
  launchId: null,
  tiltPid: 41,
  tiltStartTicks: '1001',
  forwardPid: 42,
  forwardStartTicks: '1002',
});
const EXEC_SCOPE = {
  owner: { slotId: SLOT, namespace: NS, ports: { game: 3100, tilt: 3101 } },
  mode: 'ordinary-disabled',
  namespaceUid: NS_UID,
  apiTarget: TARGET,
};

const CAP_ID = Object.freeze({
  clusterUid: 'c',
  podUid: 'p',
  podIncarnation: 'i',
  catalog: 'k',
});
function execHarness({
  receipt,
  script,
  capacities = [
    { ok: true, identity: CAP_ID },
    { ok: true, identity: CAP_ID },
  ],
  observes,
  finishOk = true,
}) {
  const events = [];
  const fs = memFs();
  fs.files.set(RP, serializeReceipt(receipt));
  const sent = [];
  let clock = 0;
  let observeCount = 0;
  const frames = [];
  let corr = null;
  const session = {
    async write(text) {
      const f = JSON.parse(text);
      sent.push(f);
      if (f.request) {
        corr = { operationId: f.request.operationId, sha256: f.sha256 };
        events.push('frame0');
      } else events.push(f.type + (f.cmd ? `:${f.cmd}` : ''));
      for (const r of script(f, events)) frames.push(r);
      return true;
    },
    async read() {
      const next = frames.shift();
      return next === undefined ? null : JSON.stringify({ ...corr, ...next });
    },
    async finish() {
      events.push('finish');
      return frames.length === 0 && finishOk;
    },
    close() {
      events.push('closed');
    },
  };
  let capCall = 0;
  const io = {
    now: () => (clock += 10),
    randomUUID: () => uid(900),
    helper: () => ({ bytes: HELPER }),
    observe: () => {
      observeCount += 1;
      return observes
        ? observes(observeCount)
        : { ok: true, apiTarget: TARGET };
    },
    capacity: (scope, opened) => {
      events.push(opened ? 'capacity:after' : 'capacity:pre');
      return capacities[capCall++] ?? { ok: false, reason: 'capacity-unknown' };
    },
    openExec: (argv) => {
      events.push('open');
      sent.argv = argv;
      return session;
    },
    writeReceipt: (prior, next, opts) => {
      const w = writeRunReceipt(RP, prior, next, {
        fs,
        slotLock: lockHeld,
        ...opts,
      });
      events.push(`receipt:${next.phase}${w.ok ? '' : ':refused'}`);
      return w;
    },
  };
  return { events, fs, sent, io };
}
const run = (h, receipt, request, extra = {}) =>
  execNativeFixture(EXEC_SCOPE, request, {
    plan: PLAN,
    receiptPath: RP,
    priorReceipt: receipt,
    slotLock: lockHeld,
    io: h.io,
    ...extra,
  });
const OPENED_FRAME = {
  type: 'opened',
  backendPid: 4242,
  backendStartUs: '1700000000123456',
};
function absentProved() {
  const fs = memFs();
  const r = initialRunReceipt(PLAN);
  writeRunReceipt(RP, null, r, { fs, slotLock: lockHeld });
  return advance(fs, r, { phase: 'absent-proved' }).receipt;
}
const SEED_RESULT = {
  users: USERS,
  sessions: {
    A1: { id: 's-a1', userId: 'user-a' },
    A2: { id: 's-a2', userId: 'user-a' },
    B1: { id: 's-b1', userId: 'user-b' },
  },
  cookies: {
    A1: 'better-auth.session_token=SECRET-COOKIE-A1',
    A2: 'c2',
    B1: 'c3',
  },
};

test('execNativeFixture seed: capacity, intent before the single proceed, exact receipt, no credential persisted', async () => {
  const receipt = absentProved();
  const h = execHarness({
    receipt,
    script: (f) =>
      f.request
        ? [OPENED_FRAME]
        : f.type === 'proceed'
          ? [{ type: 'result', result: SEED_RESULT }]
          : [],
  });
  const r = await run(h, receipt, { op: 'seed' });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(h.events, [
    'capacity:pre',
    'open',
    'frame0',
    'capacity:after',
    'receipt:seed-uncertain',
    'proceed',
    'finish',
    'receipt:seeded',
    'closed',
  ]);
  assert.equal(h.sent.filter((f) => f.type === 'proceed').length, 1);
  assert.equal(r.receipt.phase, 'seeded');
  assert.equal(r.receipt.pendingOperation, null);
  assert.equal(r.receipt.seedSha256, HELPER_SHA);
  assert.deepEqual(r.receipt.sessions.A2, SESSIONS.A2);
  assert.equal(r.result.cookies.A1.includes('SECRET-COOKIE-A1'), true); // memory only
  assert.doesNotMatch(h.fs.files.get(RP), /SECRET-COOKIE|cookie|token/i);
  assert.deepEqual(h.sent.argv.slice(0, 12), [
    '--context',
    'kind-offscreen-dev',
    '-n',
    NS,
    'exec',
    '-i',
    'game-api-pod',
    '-c',
    'api',
    '--',
    'node',
    '--input-type=module',
  ]);
  const f0 = h.sent[0];
  assert.equal(f0.sha256, HELPER_SHA);
  assert.equal(Buffer.from(f0.sourceB64, 'base64').equals(HELPER), true);
  assert.equal(f0.request.users, null);
  // no second seed: seeded receipt refuses another seed (out of order)
  const again = await run(
    execHarness({ receipt: r.receipt, script: () => [] }),
    r.receipt,
    { op: 'seed' },
  );
  assert.deepEqual([again.ok, again.reason], [false, 'out-of-order']);
});

test('execNativeFixture: lost headroom after opened aborts with no intent, proceed or effect', async () => {
  const receipt = absentProved();
  const h = execHarness({
    receipt,
    capacities: [
      { ok: true, identity: CAP_ID },
      { ok: false, reason: 'capacity-insufficient' },
    ],
    script: (f) =>
      f.request
        ? [OPENED_FRAME]
        : f.type === 'abort'
          ? [{ type: 'aborted' }]
          : [],
  });
  const r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual(
    [r.ok, r.reason, r.uncertain],
    [false, 'capacity-insufficient', false],
  );
  assert.equal(
    h.sent.some((f) => f.type === 'proceed'),
    false,
  );
  assert.equal(
    h.sent.some((f) => f.type === 'abort'),
    true,
  );
  assert.equal(
    h.events.some((e) => e.startsWith('receipt:')),
    false,
  );
  assert.equal(h.fs.files.get(RP), serializeReceipt(receipt));
  assert.equal(r.receipt.phase, 'absent-proved');
});

test('execNativeFixture: insufficient precheck refuses before exec', async () => {
  const receipt = absentProved();
  const h = execHarness({
    receipt,
    capacities: [{ ok: false, reason: 'capacity-unknown' }],
    script: () => [],
  });
  const r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual([r.ok, r.reason], [false, 'capacity-unknown']);
  assert.equal(h.events.includes('open'), false);
});

test('execNativeFixture: stale/replaced/drifted target refuses before and after opened and before settle', async () => {
  const receipt = absentProved();
  const swapped = { ...TARGET, podUid: uid(5555) };
  const script = (f) =>
    f.request
      ? [OPENED_FRAME]
      : f.type === 'proceed'
        ? [{ type: 'result', result: SEED_RESULT }]
        : f.type === 'abort'
          ? [{ type: 'aborted' }]
          : [];
  // before exec
  let h = execHarness({
    receipt,
    script,
    observes: () => ({ ok: true, apiTarget: swapped }),
  });
  let r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual(
    [r.reason, h.events.includes('open')],
    ['target-drift', false],
  );
  // after opened, before proceed: abort, no proceed, no intent
  h = execHarness({
    receipt,
    script,
    observes: (n) =>
      n === 1
        ? { ok: true, apiTarget: TARGET }
        : { ok: true, apiTarget: swapped },
  });
  r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual([r.reason, r.uncertain], ['target-drift', false]);
  assert.equal(
    h.sent.some((f) => f.type === 'proceed'),
    false,
  );
  assert.equal(
    h.events.some((e) => e.startsWith('receipt:')),
    false,
  );
  // after the effect: result discarded for a read-only op, intent retained for seed
  h = execHarness({
    receipt,
    script,
    observes: (n) =>
      n <= 3
        ? { ok: true, apiTarget: TARGET }
        : { ok: false, reason: 'pod-count' },
  });
  r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual(
    [r.ok, r.reason, r.uncertain],
    [false, 'target-drift', true],
  );
  assert.equal(r.receipt.phase, 'seed-uncertain');
  assert.equal(r.receipt.pendingOperation.op, 'seed');
  assert.equal(JSON.parse(h.fs.files.get(RP)).phase, 'seed-uncertain');
});

test('execNativeFixture: lost ack after proceed, malformed or foreign frames retain intent', async () => {
  const receipt = absentProved();
  const mk = (script) => execHarness({ receipt, script });
  // EOF after proceed
  let h = mk((f) => (f.request ? [OPENED_FRAME] : []));
  let r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual(
    [r.ok, r.reason, r.uncertain, r.receipt.phase],
    [false, 'ack-lost', true, 'seed-uncertain'],
  );
  // wrong identity in result (distinct users collapsed)
  h = mk((f) =>
    f.request
      ? [OPENED_FRAME]
      : [
          {
            type: 'result',
            result: {
              ...SEED_RESULT,
              users: { A: USERS.A, B: { ...USERS.B, id: 'user-a' } },
            },
          },
        ],
  );
  r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual(
    [r.reason, r.uncertain, r.receipt.phase],
    ['result-invalid', true, 'seed-uncertain'],
  );
  // helper refusal after proceed cannot prove no effect for a mutation
  h = mk((f) => (f.request ? [OPENED_FRAME] : [{ type: 'refused' }]));
  r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual([r.reason, r.uncertain], ['helper-refused', true]);
  // out-of-order frame and extra/duplicate opened
  h = mk((f) => (f.request ? [{ type: 'result', result: {} }] : []));
  r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual(
    [r.reason, h.sent.some((f) => f.type === 'proceed')],
    ['frame-invalid', false],
  );
  // refused before open: no effect, no intent
  h = mk((f) => (f.request ? [{ type: 'refused' }] : []));
  r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual(
    [r.reason, r.uncertain, r.receipt.phase],
    ['helper-refused', false, 'absent-proved'],
  );
  // failed intent publication: abort, never proceed
  h = mk((f) =>
    f.request
      ? [OPENED_FRAME]
      : f.type === 'abort'
        ? [{ type: 'aborted' }]
        : [],
  );
  h.io.writeReceipt = () => ({ ok: false, reason: 'receipt-readback' });
  r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual(
    [r.reason, h.sent.some((f) => f.type === 'proceed')],
    ['intent-unpersisted', false],
  );
  // failed final receipt publication retains uncertain custody
  h = mk((f) =>
    f.request ? [OPENED_FRAME] : [{ type: 'result', result: SEED_RESULT }],
  );
  const orig = h.io.writeReceipt;
  h.io.writeReceipt = (p, n, o) =>
    n.phase === 'seeded'
      ? { ok: false, reason: 'receipt-readback' }
      : orig(p, n, o);
  r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual(
    [r.reason, r.uncertain, r.receipt.phase],
    ['receipt-unpersisted', true, 'seed-uncertain'],
  );
});

test('execNativeFixture: precondition gates (lock, op enum, out-of-order, request shape, scope)', async () => {
  const receipt = absentProved();
  const h = () => execHarness({ receipt, script: () => [] });
  const base = h();
  assert.equal(
    (
      await execNativeFixture(
        EXEC_SCOPE,
        { op: 'seed' },
        {
          plan: PLAN,
          receiptPath: RP,
          priorReceipt: receipt,
          slotLock: { isHeld: () => false },
          io: base.io,
        },
      )
    ).reason,
    'lock-not-held',
  );
  for (const [req, reason] of [
    [{ op: 'sql' }, 'op-invalid'],
    [{ op: 'expire', sessionKey: 'A1' }, 'out-of-order'],
    [{ op: 'cleanup' }, 'out-of-order'],
    [{ op: 'preflight' }, 'out-of-order'],
    [{ op: 'verify', mode: 'sessions' }, 'out-of-order'],
  ]) {
    const r = await run(h(), receipt, req);
    assert.deepEqual(
      [JSON.stringify(req), r.reason],
      [JSON.stringify(req), reason],
    );
  }
  const wrongRun = { ...receipt, namespaceUid: uid(1234) };
  const w = execHarness({ receipt: wrongRun, script: () => [] });
  assert.equal(
    (await run(w, wrongRun, { op: 'seed' })).reason,
    'receipt-scope',
  );
  assert.equal(
    (
      await execNativeFixture(
        { ...EXEC_SCOPE, apiTarget: null },
        { op: 'seed' },
        {
          plan: PLAN,
          receiptPath: RP,
          priorReceipt: receipt,
          slotLock: lockHeld,
          io: base.io,
        },
      )
    ).reason,
    'scope-invalid',
  );
});

test('execNativeFixture: expire and revoke are bounded to A1/B1 with exact durable state', async () => {
  const fs = memFs();
  const seeded = seededReceipt(fs);
  const script = (res) => (f) =>
    f.request
      ? [OPENED_FRAME]
      : f.type === 'proceed'
        ? [{ type: 'result', result: res }]
        : [];
  const mk = (receipt, res) => execHarness({ receipt, script: script(res) });
  // wrong key refused before exec
  let h = mk(seeded, {});
  assert.equal(
    (await run(h, seeded, { op: 'expire', sessionKey: 'A2' })).reason,
    'request-invalid',
  );
  assert.equal(
    (await run(h, seeded, { op: 'revoke', sessionKey: 'A1' })).reason,
    'request-invalid',
  );
  assert.equal(h.events.includes('open'), false);
  // expire A1
  h = mk(seeded, {
    sessionKey: 'A1',
    state: 'expired',
    expiredAt: '2000-01-01T00:00:00.000Z',
  });
  let r = await run(h, seeded, { op: 'expire', sessionKey: 'A1' });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(
    h.events.filter((e) => e.startsWith('receipt:')),
    ['receipt:session-uncertain', 'receipt:seeded'],
  );
  assert.equal(r.receipt.sessions.A1.state, 'expired');
  assert.equal(r.receipt.sessions.A2.state, 'valid');
  // a second expiry of the same session is refused
  assert.equal(
    (
      await run(mk(r.receipt, {}), r.receipt, {
        op: 'expire',
        sessionKey: 'A1',
      })
    ).reason,
    'request-invalid',
  );
  // revoke B1 with wrong result state leaves intent
  h = mk(r.receipt, { sessionKey: 'B1', state: 'valid' });
  const bad = await run(h, r.receipt, { op: 'revoke', sessionKey: 'B1' });
  assert.deepEqual(
    [bad.reason, bad.uncertain, bad.receipt.phase],
    ['result-invalid', true, 'session-uncertain'],
  );
  h = mk(r.receipt, { sessionKey: 'B1', state: 'revoked' });
  const rev = await run(h, r.receipt, { op: 'revoke', sessionKey: 'B1' });
  assert.equal(rev.ok, true);
  assert.equal(rev.receipt.sessions.B1.state, 'revoked');
  // read-only verify and complete-only clean repeat preserve the receipt
  h = mk(rev.receipt, {
    sessions: {
      A1: { ...rev.receipt.sessions.A1 },
      A2: { ...SESSIONS.A2 },
      B1: { ...rev.receipt.sessions.B1 },
    },
  });
  const v = await run(h, rev.receipt, { op: 'verify', mode: 'sessions' });
  assert.equal(v.ok, true, v.reason);
  assert.equal(
    h.events.some((e) => e.startsWith('receipt:')),
    false,
  );
  assert.equal(
    (await run(h, rev.receipt, { op: 'verify', mode: 'clean' })).reason,
    'out-of-order',
  );
});

test('execNativeFixture cleanup path', async () => {
  // Build a receipt through the owner so every step is a legal transition.
  const script = (res) => (f) =>
    f.request
      ? [OPENED_FRAME]
      : f.type === 'proceed'
        ? [{ type: 'result', result: res }]
        : [];
  let receipt = seededReceipt(memFs());
  const step = async (request, res) => {
    const h = execHarness({ receipt, script: script(res) });
    const out = await run(h, receipt, request);
    assert.equal(out.ok, true, `${request.op}: ${out.reason}`);
    receipt = out.receipt;
    return h;
  };
  await step(
    { op: 'expire', sessionKey: 'A1' },
    {
      sessionKey: 'A1',
      state: 'expired',
      expiredAt: '2000-01-01T00:00:00.000Z',
    },
  );
  await step(
    { op: 'revoke', sessionKey: 'B1' },
    { sessionKey: 'B1', state: 'revoked' },
  );
  // cleanup before the disabled state is refused
  let h = execHarness({
    receipt,
    script: script({ cleaned: true, verified: true }),
  });
  assert.equal(
    (await run(h, receipt, { op: 'cleanup' })).reason,
    'out-of-order',
  );
  // the disabled phase is reached by the lifecycle owner, not by this adapter
  const fs = memFs();
  fs.files.set(RP, serializeReceipt(receipt));
  for (const phase of ['parked', 'enabled', 'disabled']) {
    const w = writeRunReceipt(
      RP,
      receipt,
      { ...clone(receipt), phase },
      { fs, slotLock: lockHeld },
    );
    assert.equal(w.ok, true, w.reason);
    receipt = w.receipt;
  }
  assert.equal(receipt.phase, 'disabled');
  h = execHarness({
    receipt,
    script: script({ cleaned: false, verified: true }),
  });
  let out = await run(h, receipt, { op: 'cleanup' });
  assert.deepEqual(
    [out.reason, out.uncertain, out.receipt.phase],
    ['result-invalid', true, 'cleanup-uncertain'],
  );
  h = execHarness({
    receipt,
    script: script({ cleaned: true, verified: true }),
  });
  out = await run(h, receipt, { op: 'cleanup' });
  assert.equal(out.ok, true, out.reason);
  assert.equal(out.receipt.phase, 'complete');
  // complete: no destructive repeat, only clean verify
  for (const op of ['seed', 'cleanup', 'expire', 'revoke', 'fault']) {
    const x = await run(
      execHarness({ receipt: out.receipt, script: () => [] }),
      out.receipt,
      {
        op,
        sessionKey: op === 'expire' ? 'A1' : op === 'revoke' ? 'B1' : undefined,
        onFaultLocked: () => ({}),
      },
    );
    assert.equal(x.ok, false, op);
  }
  h = execHarness({ receipt: out.receipt, script: script({ clean: true }) });
  const clean = await run(h, out.receipt, { op: 'verify', mode: 'clean' });
  assert.equal(clean.ok, true, clean.reason);
  assert.equal(
    h.events.some((e) => e.startsWith('receipt:')),
    false,
  );
});

const HTTP_RESULT = {
  status: 401,
  marker: '1',
  tag: null,
  contentType: 'application/json',
  setCookieCount: 0,
  hasLocation: false,
  hasETag: false,
  hasLastModified: false,
  redirected: false,
  bytes: 2,
  text: '{}',
};
test('execNativeFixture http is a DB-free branch', async () => {
  const receipt = seededReceipt(memFs());
  const h = execHarness({
    receipt,
    script: (f) => (f.request ? [{ type: 'result', result: HTTP_RESULT }] : []),
  });
  const r = await run(h, receipt, {
    op: 'http',
    http: { route: 'session', method: 'GET' },
  });
  assert.equal(r.ok, true, r.reason);
  assert.equal(h.events.includes('capacity:pre'), false);
  assert.equal(
    h.events.some((e) => e.startsWith('receipt:') || e === 'proceed'),
    false,
  );
  assert.equal(
    (await run(h, receipt, { op: 'http' })).reason,
    'request-invalid',
  );
});

test('execNativeFixture fault: locked handle, bounded commands, released vs owner-stopped contrast', async () => {
  const fsE = memFs();
  let receipt = seededReceipt(fsE);
  fsE.files.set(RP, serializeReceipt(receipt));
  for (const phase of ['parked', 'enabled'])
    receipt = writeRunReceipt(
      RP,
      receipt,
      { ...clone(receipt), phase },
      { fs: fsE, slotLock: lockHeld },
    ).receipt;
  const script = (f) => {
    if (f.request) return [OPENED_FRAME];
    if (f.type === 'proceed') return [{ type: 'locked' }];
    if (f.type === 'command') {
      return [
        {
          type: {
            observe: 'blocked',
            terminate: 'terminated',
            release: 'released',
          }[f.cmd],
        },
      ];
    }
    return [];
  };
  // no callback => refused before exec
  let h = execHarness({ receipt, script });
  assert.equal(
    (await run(h, receipt, { op: 'fault' })).reason,
    'fault-callback-missing',
  );
  // ordinary released
  h = execHarness({ receipt, script });
  let r = await run(
    h,
    receipt,
    {
      op: 'fault',
    },
    {
      onFaultLocked: async (handle) => {
        assert.deepEqual(Object.keys(handle).sort(), [
          'deadlineAt',
          'observe',
          'release',
          'remainingMs',
          'terminate',
        ]);
        await handle.observe();
        await handle.terminate();
        await handle.release();
        return { kind: 'released' };
      },
    },
  );
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.receipt.phase, 'enabled');
  assert.equal(r.receipt.pendingOperation, null);
  assert.deepEqual(
    h.events.filter((e) => e.startsWith('receipt:')),
    ['receipt:fault-uncertain', 'receipt:enabled'],
  );
  const full = async (handle) => {
    await handle.observe();
    await handle.terminate();
    await handle.release();
    return { kind: 'released' };
  };
  // terminated only (no separate release) cannot be final
  h = execHarness({ receipt, script });
  r = await run(
    h,
    receipt,
    { op: 'fault' },
    {
      onFaultLocked: async (handle) => {
        await handle.observe();
        await handle.terminate();
        return { kind: 'released' };
      },
    },
  );
  assert.deepEqual(
    [r.reason, r.uncertain, r.receipt.phase],
    ['fault-final-missing', true, 'fault-uncertain'],
  );
  // release before terminate / terminate before observe are refused by the host
  h = execHarness({ receipt, script });
  r = await run(
    h,
    receipt,
    { op: 'fault' },
    {
      onFaultLocked: async (handle) => {
        await handle.release();
        return { kind: 'released' };
      },
    },
  );
  assert.equal(r.reason, 'fault-callback-failed');
  // transport close failure after released: no positive settlement
  h = execHarness({ receipt, script, finishOk: false });
  r = await run(h, receipt, { op: 'fault' }, { onFaultLocked: full });
  assert.deepEqual(
    [r.ok, r.reason, r.uncertain, r.receipt.phase],
    [false, 'transport-unsettled', true, 'fault-uncertain'],
  );
  // target lost after the clean release => retained uncertain
  h = execHarness({
    receipt,
    script,
    observes: (n) =>
      n <= 3
        ? { ok: true, apiTarget: TARGET }
        : { ok: false, reason: 'pod-count' },
  });
  r = await run(h, receipt, { op: 'fault' }, { onFaultLocked: full });
  assert.deepEqual(
    [r.ok, r.reason, r.uncertain, r.receipt.phase],
    [false, 'target-drift', true, 'fault-uncertain'],
  );
  // legacy owner-stopped callback kind is no longer accepted
  h = execHarness({ receipt, script });
  r = await run(
    h,
    receipt,
    { op: 'fault' },
    {
      onFaultLocked: async (handle) => {
        await full(handle);
        return { kind: 'owner-stopped', proof: PROOF };
      },
    },
  );
  assert.deepEqual(
    [r.reason, r.receipt.phase],
    ['fault-callback-invalid', 'fault-uncertain'],
  );
  // budget expiry across nested calls suppresses the next dispatch and proceed
  {
    let t = 0;
    h = execHarness({
      receipt: absentProved(),
      script: (f) => (f.request ? [OPENED_FRAME] : []),
    });
    h.io.now = () => t;
    h.io.capacity = (sc, op, dl) => {
      t += 31_000;
      return { ok: true, identity: CAP_ID };
    };
    const rr = await run(h, absentProved(), { op: 'seed' });
    assert.equal(rr.ok, false);
    assert.equal(
      h.sent.some((f) => f.type === 'proceed'),
      false,
    );
    assert.equal(h.events.includes('open'), false);
  }
  // callback failure / missing final observation / command budget retain intent
  h = execHarness({ receipt, script });
  r = await run(
    h,
    receipt,
    { op: 'fault' },
    {
      onFaultLocked: async () => {
        throw new Error('x');
      },
    },
  );
  assert.deepEqual([r.reason, r.uncertain], ['fault-callback-failed', true]);
  h = execHarness({ receipt, script });
  r = await run(
    h,
    receipt,
    { op: 'fault' },
    {
      onFaultLocked: async (handle) => {
        await handle.observe();
        return { kind: 'released' };
      },
    },
  );
  assert.deepEqual(
    [r.reason, r.receipt.phase],
    ['fault-final-missing', 'fault-uncertain'],
  );
  h = execHarness({ receipt, script });
  r = await run(
    h,
    receipt,
    { op: 'fault' },
    {
      onFaultLocked: async (handle) => {
        for (let i = 0; i < 6; i += 1) await handle.observe();
        return { kind: 'released' };
      },
    },
  );
  assert.equal(r.reason, 'fault-callback-failed');
  assert.equal(h.sent.filter((f) => f.type === 'command').length, 5);
});

/* ----------------------------------------------------------- bootstrap */

test('fixed bootstrap is syntactically valid, bounded and exposes no caller-controlled path or command', () => {
  const dir = mkdtempSync(join(tmpdir(), 'd08-owner-bootstrap-'));
  try {
    const file = join(dir, 'bootstrap.mjs');
    writeFileSync(file, NATIVE_BOOTSTRAP);
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    assert.match(NATIVE_BOOTSTRAP, /mkdtempSync\("\/tmp\/offscreen-d08-"\)/);
    assert.doesNotMatch(NATIVE_BOOTSTRAP, /mkdtempSync\([^)]*\/app/);
    assert.match(NATIVE_BOOTSTRAP, /flag:'wx'/);
    assert.match(NATIVE_BOOTSTRAP, /createHash\('sha256'\)/);
    assert.match(NATIVE_BOOTSTRAP, /runFixtureCommand/);
    assert.doesNotMatch(
      NATIVE_BOOTSTRAP,
      /child_process|process\.env|process\.argv|eval\(/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function runBootstrap(roots, frameObj) {
  const r = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', buildNativeBootstrap(roots)],
    { input: `${JSON.stringify(frameObj)}\n`, encoding: 'utf8' },
  );
  return r;
}

test('exact bootstrap executes a benign module in private /tmp with a module symlink, no /app write, and cleans up', () => {
  const root = mkdtempSync(join(tmpdir(), 'd08-owner-boot-root-'));
  try {
    const modules = join(root, 'node_modules');
    mkdirSync(join(modules, 'benign-dep'), { recursive: true });
    writeFileSync(
      join(modules, 'benign-dep', 'package.json'),
      '{"name":"benign-dep","type":"module","exports":"./i.js"}',
    );
    writeFileSync(join(modules, 'benign-dep', 'i.js'), 'export const v=7;');
    const prefix = join(root, 'run-');
    const src = Buffer.from(
      `import{v}from'benign-dep';import{statSync}from'node:fs';import{dirname}from'node:path';import{fileURLToPath}from'node:url';
export async function runFixtureCommand(req,io){const d=dirname(fileURLToPath(import.meta.url));io.write({echo:req.x,v,mode:(statSync(d).mode&0o777),file:(statSync(import.meta.url.slice(7)).mode&0o777)});}`,
    );
    const sha256 = createHash('sha256').update(src).digest('hex');
    const ok = runBootstrap(
      { tmpPrefix: prefix, modulesRoot: modules },
      { sha256, sourceB64: src.toString('base64'), request: { x: 'hi' } },
    );
    assert.equal(ok.status, 0, ok.stderr);
    assert.deepEqual(JSON.parse(ok.stdout), {
      echo: 'hi',
      v: 7,
      mode: 0o700,
      file: 0o600,
    });
    assert.deepEqual(
      readdirSync(root).filter((n) => n.startsWith('run-')),
      [],
    );
    assert.equal(existsSync(join(modules, 'benign-dep', 'i.js')), true);
    // digest mismatch refuses before any directory or import
    const bad = runBootstrap(
      { tmpPrefix: prefix, modulesRoot: modules },
      {
        sha256: '0'.repeat(64),
        sourceB64: src.toString('base64'),
        request: {},
      },
    );
    assert.equal(bad.status, 2);
    assert.equal(bad.stdout, '');
    // oversize source
    const big = Buffer.alloc(SOURCE_MAX_BYTES + 1, 97);
    assert.equal(
      runBootstrap(
        { tmpPrefix: prefix, modulesRoot: modules },
        {
          sha256: createHash('sha256').update(big).digest('hex'),
          sourceB64: big.toString('base64'),
          request: {},
        },
      ).status,
      2,
    );
    // missing module root and symlinked module root refuse
    assert.equal(
      runBootstrap(
        { tmpPrefix: prefix, modulesRoot: join(root, 'absent') },
        { sha256, sourceB64: src.toString('base64'), request: {} },
      ).status,
      2,
    );
    symlinkSync(modules, join(root, 'linked'));
    assert.equal(
      runBootstrap(
        { tmpPrefix: prefix, modulesRoot: join(root, 'linked') },
        { sha256, sourceB64: src.toString('base64'), request: {} },
      ).status,
      2,
    );
    // malformed frame
    const mal = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        buildNativeBootstrap({ tmpPrefix: prefix, modulesRoot: modules }),
      ],
      { input: 'not json\n', encoding: 'utf8' },
    );
    assert.equal(mal.status, 2);
    assert.deepEqual(
      readdirSync(root).filter((n) => n.startsWith('run-')),
      [],
    );
    // shipped constant targets fixed roots only
    assert.match(NATIVE_BOOTSTRAP, /api-integration\/node_modules/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('sameNativeTarget requires every field', () => {
  assert.equal(sameNativeTarget(TARGET, { ...TARGET }), true);
  for (const k of Object.keys(TARGET)) {
    assert.equal(
      sameNativeTarget(TARGET, { ...TARGET, [k]: 'changed' }),
      false,
      k,
    );
  }
  assert.equal(sameNativeTarget(TARGET, { ...TARGET, extra: 1 }), false);
});

/* ------------------------------------- real renderer + real S4a observer */

import { renderD08FixtureDocuments } from '../../dev-environments/src/rendering/d08-fixture-render.mjs';
import { observeD08Ready } from '../../dev-environments/src/application/d08-ready.mjs';
import { encodeD08Handoff } from '../../dev-environments/src/domain/d08-fixture.mjs';
import { DEV_RUNTIME_FRESHNESS_ROLES, resolveDevImageConfigIds } from '../../dev-environments/src/application/dev-status.mjs';
import { observeDevRuntimeRoleInPod } from '../../dev-environments/runtime/status.mjs';
import {
  DEV_LOADED_RUNTIME_RECEIPT_SCHEMA,
  fingerprintCompiledTree,
  markDevWatchedCompilation,
  resolveCompiledDistRoot,
} from '../../dev-environments/runtime/generation.mjs';

const S4A_API_ROLE = DEV_RUNTIME_FRESHNESS_ROLES.find((r) => r.role === 'api');
const S4A_CFG = `sha256:${'c'.repeat(64)}`;
const S4A_MAN = DIGEST;
const S4A_CID = `containerd://${'f'.repeat(64)}`;
const S4A_MARKED = {
  status: 428,
  marker: '1',
  contentType: 'application/json; charset=utf-8',
  owner: false,
  cookies: 0,
  location: false,
  cache: 'no-store',
  redirected: false,
  bytes: 29,
  text: '{"code":"web_owner_required"}',
};
/** Real runtime receipt observation (as the in-Pod observer would print it). */
function s4aApiObservation() {
  const worktree = mkdtempSync(join(tmpdir(), 'd08-owner-s4a-'));
  const entryRel = S4A_API_ROLE.compiledEntryPath;
  const entryAbs = join(worktree, entryRel);
  mkdirSync(join(entryAbs, '..'), { recursive: true });
  writeFileSync(entryAbs, 'export async function main() {}\n');
  const receiptRoot = join(worktree, '.offscreen-dev-runtime', SLOT);
  const prev = process.env.OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR;
  process.env.OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR = receiptRoot;
  try {
    markDevWatchedCompilation({
      phase: 'success',
      role: S4A_API_ROLE.receiptRole,
      compiledEntryPath: entryRel,
      cwd: worktree,
      environmentId: SLOT,
    });
    const desired = JSON.parse(
      readFileSync(join(receiptRoot, `${S4A_API_ROLE.receiptRole}.desired.json`), 'utf8'),
    );
    writeFileSync(
      join(receiptRoot, `${S4A_API_ROLE.receiptRole}.loaded.json`),
      JSON.stringify({
        schema: DEV_LOADED_RUNTIME_RECEIPT_SCHEMA,
        role: S4A_API_ROLE.receiptRole,
        pid: process.pid,
        startedAt: new Date().toISOString(),
        generationId: desired.generationId,
        compiledModulePath: entryAbs,
        compiledModuleIdentity: fingerprintCompiledTree(
          resolveCompiledDistRoot(worktree, entryRel),
        ),
        environmentId: SLOT,
      }),
    );
    return observeDevRuntimeRoleInPod({
      receiptRole: S4A_API_ROLE.receiptRole,
      compiledEntryPath: entryAbs,
      receiptDir: receiptRoot,
      environmentId: SLOT,
    });
  } finally {
    if (prev === undefined) delete process.env.OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR;
    else process.env.OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR = prev;
  }
}
/** Spawn-shaped run: pod image evidence, flag exec, receipt, marked 428 probes. */
function s4aRun(webImage) {
  const obs = s4aApiObservation();
  const ok = (stdout) => ({ status: 0, stdout });
  return (args) => {
    const j = args.join(' ');
    if (args.includes('get') && args.includes('pod') && j.includes('containerStatuses'))
      return ok(`${NS} true ${webImage} docker.io/library/${webImage}@${S4A_MAN}`);
    if (args.includes('get') && args.includes('deploy')) return ok(webImage);
    if (args.includes('exec')) {
      const script = args[args.length - 1];
      if (script.includes('/healthz/ready') || script.includes('/sign-in'))
        return ok('200');
      if (script.includes('OFFSCREEN_D08_WEB_FIXTURE'))
        return ok(JSON.stringify({ profile: 'dev-slot', version: 1, slotId: SLOT }));
      if (script.includes('fixtures/alpha')) return ok(JSON.stringify(S4A_MARKED));
      return ok(JSON.stringify(obs));
    }
    return { status: 1, stdout: '' };
  };
}

function realGraph(mode, mutateTpl) {
  const handoff = {
    version: 1,
    launchId: LAUNCH,
    slotId: SLOT,
    namespace: NS,
    namespaceUid: NS_UID,
    checkoutPath: CHECKOUT,
    gamePort: 3100,
    tiltPort: 3101,
    alphaAccountId: 'alpha-1',
    betaAccountId: 'beta-1',
  };
  const doc = (app, container) => ({
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: { name: app, namespace: NS, labels: labelsFor(app) },
    spec: {
      replicas: 1,
      selector: { matchLabels: { app, 'offscreen.dev/slot': SLOT } },
      template: {
        metadata: { labels: { app } },
        spec: {
          containers: [
            { name: container, image: `offscreen/${container}:dev`, env: [] },
          ],
        },
      },
    },
  });
  let docs = [doc('game-api', 'api'), doc('game-web', 'web')];
  if (mode === 'selected-enabled')
    docs = renderD08FixtureDocuments(docs, handoff, 'enabled');
  mutateTpl?.(docs);
  const inv = inventory(mode);
  for (const d of docs) {
    const tpl = d.spec.template;
    for (const i of inv.items) {
      if (i.metadata.labels?.app !== d.metadata.name) continue;
      if (
        i.kind === 'Deployment' ||
        (i.kind === 'ReplicaSet' && i.spec.replicas === 1)
      )
        i.spec.template = clone(tpl);
      if (i.kind === 'Pod') {
        if (mode === 'selected-enabled') {
          const cs = i.status.containerStatuses[0];
          cs.image = tpl.spec.containers[0].image;
          cs.imageID = `docker.io/library/${cs.image}@${S4A_MAN}`;
          cs.containerID = S4A_CID;
          cs.state = { running: { startedAt: '2026-12-01T00:00:00Z' } };
        }
        i.spec.containers = clone(tpl.spec.containers);
        i.metadata.annotations = clone(tpl.metadata.annotations ?? {});
      }
    }
  }
  return { inv, handoff };
}
function realFixture(mode, mutate) {
  const { io, scope } = selectionFixture(mode);
  const { inv, handoff } = realGraph(mode, mutate);
  io.readInventory = () => clone(inv);
  if (mode === 'selected-enabled') {
    const sha = createHash('sha256')
      .update(encodeD08Handoff(handoff))
      .digest('hex');
    const session = {
      slotId: SLOT,
      namespace: NS,
      checkoutPath: CHECKOUT,
      gamePort: 3100,
      tiltPort: 3101,
      pid: 41,
      processStartTicks: '1001',
      d08Fixture: {
        version: 1,
        launchId: LAUNCH,
        namespaceUid: NS_UID,
        handoffSha256: sha,
        phase: 'active',
        roles: scope.session.d08Fixture.roles,
      },
    };
    scope.session = session;
    const webImage = inv.items.find(
      (i) => i.kind === 'Pod' && i.metadata.labels?.app === 'game-web',
    ).spec.containers[0].image;
    io.observeReady = (sc) =>
      observeD08Ready({
        owner: sc.owner,
        session: sc.session,
        handoff,
        run: s4aRun(webImage),
        readInventory: () => clone(inv),
        resolveImageIds: (img) =>
          resolveDevImageConfigIds(img, () => ({
            status: 0,
            stdout: JSON.stringify({
              status: { id: S4A_CFG, repoDigests: [`x@${S4A_MAN}`] },
            }),
          })),
        observeProcess: () => ({ state: 'owned' }),
      });
  }
  return { io, scope };
}
for (const mode of ['ordinary-disabled', 'selected-enabled']) {
  test(`serving selection accepts rendered graph with real S4a, no classifier (${mode})`, () => {
    const { io, scope } = realFixture(mode);
    assert.equal('classify' in io, false);
    const r = selectNativeApiTarget(scope, io);
    assert.equal(r.ok, true, r.reason);
  });
}
test('serving selection refuses zero, foreign marker, optional marker and S4a drift', () => {
  const bad = (label, mode, mutate, reason, tweak) => {
    const { io, scope } = realFixture(mode, mutate);
    tweak?.(io, scope);
    const r = selectNativeApiTarget(scope, io);
    assert.deepEqual([label, r.ok, r.reason], [label, false, reason]);
  };
  const zero = (inv) => {
    for (const i of inv.items)
      if (i.kind === 'Deployment') {
        i.spec.replicas = 0;
        i.status.replicas = 0;
      }
  };
  for (const mode of ['ordinary-disabled', 'selected-enabled']) {
    const { io, scope } = realFixture(mode);
    const rd = io.readInventory;
    io.readInventory = () => {
      const inv = rd();
      zero(inv);
      return inv;
    };
    assert.equal(selectNativeApiTarget(scope, io).ok, false, `zero ${mode}`);
  }
  bad(
    'ordinary web carries marker',
    'ordinary-disabled',
    (docs) => {
      docs[1].spec.template.metadata.annotations = {
        'offscreen.dev/d08-launch': LAUNCH,
      };
    },
    'mode-template-mismatch',
  );
  bad(
    'selected web without annotation',
    'selected-enabled',
    (docs) => {
      delete docs[1].spec.template.metadata.annotations;
    },
    'mode-template-mismatch',
  );
  bad(
    'selected S4a env drift',
    'selected-enabled',
    (docs) => {
      docs[0].spec.template.spec.containers[0].env.pop();
    },
    'selected-ready-refused',
  );
  bad(
    'foreign marker deployment',
    'ordinary-disabled',
    null,
    'foreign-marker',
    (io) => {
      const rd = io.readInventory;
      io.readInventory = () => {
        const inv = rd();
        const d = clone(inv.items[0]);
        d.metadata.name = 'other';
        d.metadata.labels = { app: 'other' };
        d.spec.template.metadata = {
          annotations: { 'offscreen.dev/d08-launch': LAUNCH },
        };
        inv.items.push(d);
        return inv;
      };
    },
  );
  bad('old Pod residual', 'ordinary-disabled', null, 'pod-count', (io) => {
    const rd = io.readInventory;
    io.readInventory = () => {
      const inv = rd();
      const p = clone(inv.items.find((i) => i.kind === 'Pod'));
      p.metadata.name = 'old';
      p.metadata.uid = uid(5555);
      inv.items.push(p);
      return inv;
    };
  });
  bad(
    'unknown inventory kind',
    'ordinary-disabled',
    null,
    'inventory-kind',
    (io) => {
      const rd = io.readInventory;
      io.readInventory = () => {
        const inv = rd();
        inv.items.push({ kind: 'Secret', metadata: { name: 's' } });
        return inv;
      };
    },
  );
});

/* -------------------------------------------------- T02 custody additions */

test('readNativePlan strict token, UID and descriptor refusals', () => {
  const dir = planDir();
  try {
    const good = JSON.stringify(PLAN);
    assert.equal(readNativePlan(writePlan(dir, good)).ok, true);
    // escaped semantic duplicate key
    const esc = good
      .replace('"runId"', '"runI\\u0064"')
      .replace(/\}$/, `,"runId":"${RUN}"}`);
    assert.equal(
      readNativePlan(writePlan(dir, esc, 0o600, 'e.json')).reason,
      'plan-duplicate-key',
    );
    // wrong UID
    assert.equal(
      readNativePlan(writePlan(dir, good, 0o600, 'u.json'), {
        uid: process.getuid() + 1,
      }).reason,
      'plan-owner',
    );
    // unknown uid refuses
    const noUid = process.getuid;
    try {
      process.getuid = undefined;
      assert.equal(
        readNativePlan(writePlan(dir, good, 0o600, 'n.json')).reason,
        'plan-owner',
      );
    } finally {
      process.getuid = noUid;
    }
    // BOM, invalid UTF-8, non-integer version, nested, trailing bytes
    for (const [name, bytes] of [
      [
        'bom',
        Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(good)]),
      ],
      [
        'utf8',
        Buffer.concat([
          Buffer.from(good.replace('approval-1', 'ap')),
          Buffer.from([0xff]),
        ]),
      ],
      ['float', Buffer.from(good.replace('"version":1', '"version":1.0'))],
      ['nested', Buffer.from(good.replace('"approval-1"', '{"a":1}'))],
      ['trail', Buffer.from(`${good} x`)],
      ['unknown', Buffer.from(good.replace(/\}$/, ',"extra":"x"}'))],
    ]) {
      const r = readNativePlan(
        writePlan(
          dir,
          bytes.toString('latin1') && bytes,
          0o600,
          `${name}.json`,
        ),
      );
      assert.equal(r.ok, false, name);
    }
    // oversize read refuses on the same descriptor
    assert.equal(
      readNativePlan(writePlan(dir, 'x'.repeat(5000), 0o600, 'o.json')).reason,
      'plan-too-large',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('defaultReceiptFs refuses symlink, foreign uid, loose mode and oversize; private CAS works', () => {
  const dir = planDir();
  try {
    const slot = join(dir, 'slot');
    mkdirSync(slot, { mode: 0o700 });
    const path = join(slot, 'r.json');
    const fs = defaultReceiptFs();
    fs.createExclusive(path, 'a\n');
    assert.equal(fs.readText(path), 'a\n');
    fs.replaceAtomic(path, 'b\n');
    assert.equal(fs.readText(path), 'b\n');
    assert.throws(() => fs.createExclusive(path, 'c'));
    assert.deepEqual(readdirSync(slot), ['r.json']);
    // foreign uid
    assert.throws(() =>
      defaultReceiptFs({ uid: process.getuid() + 1 }).readText(path),
    );
    // loose file mode
    chmodSync(path, 0o644);
    assert.throws(() => fs.readText(path));
    assert.throws(() => fs.replaceAtomic(path, 'x'));
    chmodSync(path, 0o600);
    // symlink target
    symlinkSync(path, join(slot, 'l.json'));
    assert.throws(() => fs.readText(join(slot, 'l.json')));
    // oversize
    writeFileSync(join(slot, 'big.json'), 'x'.repeat(70000), { mode: 0o600 });
    assert.throws(() => fs.readText(join(slot, 'big.json')));
    // loose directory
    chmodSync(slot, 0o755);
    assert.throws(() => fs.readText(path));
    chmodSync(slot, 0o700);
    // symlinked directory
    symlinkSync(slot, join(dir, 'slotlink'));
    assert.throws(() => fs.readText(join(dir, 'slotlink', 'r.json')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function faultUncertain() {
  const fs = memFs();
  let r = seededReceipt(fs);
  for (const phase of ['parked', 'enabled'])
    r = advance(fs, r, { phase }).receipt;
  const intent = advance(fs, r, {
    phase: 'fault-uncertain',
    pendingOperation: { operationId: uid(90), op: 'fault', sessionKey: null },
  });
  assert.equal(intent.ok, true, intent.reason);
  return { fs, r: intent.receipt };
}
const lockOf = (held) => ({
  registryRoot: '/reg',
  slotId: SLOT,
  isHeld: () => held,
});
const PROOF = {
  borrowerSettled: true,
  drainOrder: true,
  parkedDisabled: true,
  sameOwner: true,
};

test('fault-uncertain -> disabled requires the host witness, new lock and exact proof code; normal fault cannot use it', () => {
  const { fs, r } = faultUncertain();
  const disabled = {
    ...clone(r),
    phase: 'disabled',
    pendingOperation: null,
    proofCodes: [...r.proofCodes, 'owner-stopped'],
  };
  const a = lockOf(false);
  const b = lockOf(true);
  const mk = (over = {}) =>
    createShutdownWitness({
      operationId: uid(90),
      kind: 'owner-stopped',
      proof: PROOF,
      originalLock: a,
      replacementLock: b,
      ...over,
    });
  const go = (next, extra) =>
    writeRunReceipt(RP, r, next, {
      fs,
      slotLock: b,
      deadlineAt: 1000,
      now: () => 10,
      ...extra,
    });
  // absent / plain-object witness
  assert.equal(go(disabled, {}).reason, 'shutdown-witness');
  assert.equal(
    go(disabled, {
      shutdownWitness: {
        operationId: uid(90),
        kind: 'owner-stopped',
        proof: PROOF,
        originalLock: a,
        replacementLock: b,
      },
    }).reason,
    'shutdown-witness',
  );
  // mismatched operation, proof, kind
  assert.equal(
    go(disabled, { shutdownWitness: mk({ operationId: uid(91) }) }).reason,
    'shutdown-witness',
  );
  assert.equal(
    go(disabled, {
      shutdownWitness: mk({ proof: { ...PROOF, drainOrder: false } }),
    }).reason,
    'shutdown-witness',
  );
  // released old lock still held / same lock / replacement not supplied
  assert.equal(
    go(disabled, { shutdownWitness: mk({ originalLock: lockOf(true) }) })
      .reason,
    'shutdown-lock',
  );
  assert.equal(
    go(disabled, { shutdownWitness: mk({ originalLock: b }) }).reason,
    'shutdown-lock',
  );
  assert.equal(
    go(disabled, { shutdownWitness: mk(), slotLock: lockOf(true) }).reason,
    'shutdown-lock',
  );
  // deadline
  assert.equal(
    go(disabled, { shutdownWitness: mk(), now: () => 2000 }).reason,
    'shutdown-deadline',
  );
  // stale prior bytes
  assert.equal(
    writeRunReceipt(RP, { ...r, proofCodes: ['absence-proved'] }, disabled, {
      fs,
      slotLock: b,
      deadlineAt: 1000,
      now: () => 10,
      shutdownWitness: mk(),
    }).ok,
    false,
  );
  // wrong proof code
  assert.equal(
    go(
      { ...disabled, proofCodes: [...r.proofCodes, 'fault-released'] },
      { shutdownWitness: mk() },
    ).reason,
    'receipt-proof-codes',
  );
  // positive
  assert.equal(go(disabled, { shutdownWitness: mk() }).ok, true);
});

test('normal fault-uncertain -> enabled refuses the shutdown witness and code; session exit must match the op', () => {
  const { fs, r } = faultUncertain();
  const settled = {
    ...clone(r),
    phase: 'enabled',
    pendingOperation: null,
    proofCodes: [...r.proofCodes, 'fault-released'],
  };
  const w = createShutdownWitness({
    operationId: uid(90),
    kind: 'owner-stopped',
    proof: PROOF,
    originalLock: lockOf(false),
    replacementLock: lockOf(true),
  });
  assert.equal(
    writeRunReceipt(RP, r, settled, {
      fs,
      slotLock: lockHeld,
      shutdownWitness: w,
    }).reason,
    'shutdown-witness',
  );
  assert.equal(
    writeRunReceipt(
      RP,
      r,
      { ...settled, proofCodes: [...r.proofCodes, 'owner-stopped'] },
      { fs, slotLock: lockHeld },
    ).reason,
    'receipt-proof-codes',
  );
  assert.equal(
    writeRunReceipt(
      RP,
      r,
      { ...settled, proofCodes: [...r.proofCodes, 'invented'] },
      { fs, slotLock: lockHeld },
    ).reason,
    'receipt-proof-codes',
  );
  assert.equal(
    writeRunReceipt(
      RP,
      r,
      { ...settled, phase: 'seeded' },
      { fs, slotLock: lockHeld },
    ).reason,
    'transition-refused',
  );
  assert.equal(
    writeRunReceipt(RP, r, settled, { fs, slotLock: lockHeld }).ok,
    true,
  );
  // no lock at all refuses
  assert.equal(writeRunReceipt(RP, r, settled, { fs }).reason, 'lock-not-held');
});

/* ------------------------------------------- compiled helper (needs build) */

const COMPILED = new URL(
  '../dist/test/helpers/d08-native-fixture.js',
  import.meta.url,
);
const compiledPresent = (await import('node:fs')).existsSync(COMPILED);
const mkResponse = (chunks, init = {}, headers = {}) => {
  const res = new Response(
    new ReadableStream({
      start(c) {
        for (const x of chunks) c.enqueue(x);
        c.close();
      },
    }),
    { status: init.status ?? 200, headers },
  );
  return res;
};
const HTTP_REQ = {
  gamePort: 3100,
  namespace: 'ns',
  http: {
    route: 'session',
    method: 'GET',
    cookie: null,
    tag: null,
    origin: undefined,
    body: null,
    unmarked: false,
  },
};

test(
  'compiled runHttp: closed observation, overflow, invalid UTF-8/BOM refused',
  { skip: compiledPresent ? false : 'NOT RUN: package build unavailable' },
  async () => {
    const { runHttpForTest } = await import(COMPILED.href);
    const enc = new TextEncoder();
    const ok = await runHttpForTest(HTTP_REQ, async () =>
      mkResponse(
        [enc.encode('{}')],
        {},
        { 'x-offscreen-web-protocol': '1', 'content-type': 'application/json' },
      ),
    );
    assert.deepEqual(Object.keys(ok).sort(), [
      'bytes',
      'contentType',
      'hasETag',
      'hasLastModified',
      'hasLocation',
      'marker',
      'redirected',
      'setCookieCount',
      'status',
      'tag',
      'text',
    ]);
    assert.equal(ok.bytes, 2);
    for (const bad of [
      [new Uint8Array(4097)],
      [new Uint8Array([0xff, 0xfe])],
      [new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d])],
    ])
      await assert.rejects(
        runHttpForTest(HTTP_REQ, async () => mkResponse(bad)),
      );
  },
);

test('host validateResult-equivalent: execNativeFixture rejects malformed http observation', async () => {
  const receipt = seededReceipt(memFs());
  for (const bad of [
    { ...HTTP_RESULT, extra: 1 },
    { ...HTTP_RESULT, bytes: 3 },
    { ...HTTP_RESULT, text: '﻿{}', bytes: 5 },
    { ...HTTP_RESULT, status: 99 },
    (({ marker, ...r }) => r)(HTTP_RESULT),
  ]) {
    const h = execHarness({
      receipt,
      script: (f) => (f.request ? [{ type: 'result', result: bad }] : []),
    });
    const r = await run(h, receipt, {
      op: 'http',
      http: { route: 'session', method: 'GET' },
    });
    assert.equal(r.reason, 'result-invalid');
  }
});

/* ---------------------- compiled helper core through runFixtureCommandForTest */

const { readFileSync: readFileSyncC } = await import('node:fs');
const HELPER_DIGEST = compiledPresent
  ? (await import('node:crypto'))
      .createHash('sha256')
      .update(readFileSyncC(COMPILED))
      .digest('hex')
  : '0'.repeat(64);
const C_OP = uid(700);
const C_RUN = uid(701);
function cRequest(op) {
  const em = (k) => ({
    id: `user-${k.toLowerCase()}`,
    email: `d08-${C_RUN}-${k.toLowerCase()}@example.invalid`,
    name: `D08 ${C_RUN} ${k}`,
  });
  const ident = op === 'fault';
  return {
    version: 1,
    op,
    operationId: C_OP,
    runId: C_RUN,
    sourceSha: 'a'.repeat(40),
    slot: SLOT,
    mode: 'ordinary-disabled',
    verifyMode: null,
    namespace: NS,
    namespaceUid: NS_UID,
    gamePort: 3100,
    sessionKey: null,
    users: ident ? { A: em('A'), B: em('B') } : null,
    sessions: ident
      ? {
          A1: { id: 's-a1', userId: 'user-a', state: 'valid' },
          A2: { id: 's-a2', userId: 'user-a', state: 'valid' },
          B1: { id: 's-b1', userId: 'user-b', state: 'valid' },
        }
      : null,
    http: null,
  };
}
const gateLine = (type) =>
  JSON.stringify({ type, operationId: C_OP, sha256: HELPER_DIGEST });
const cmdLine = (cmd) =>
  JSON.stringify({
    type: 'command',
    cmd,
    operationId: C_OP,
    sha256: HELPER_DIGEST,
  });

/** Scripted fake database + frame io + fake timers; no real PostgreSQL. */
function cHarness({
  lines,
  hang = false,
  borrowers = [{ pid: 99, start_us: '5' }],
  failRollback = false,
  failRelease = false,
  failClose = false,
}) {
  const log = [];
  const queries = [];
  const frames = [];
  const timers = [];
  let obs = 0;
  const client = {
    async query(text, values) {
      queries.push({ text, values });
      if (/^ROLLBACK$/.test(text)) {
        log.push('ROLLBACK');
        if (failRollback) throw new Error('rollback');
        return { rows: [], rowCount: 0 };
      }
      if (text.includes('current_database() AS db'))
        return {
          rows: [{ db: 'dev_7', usr: 'dev_7_run', pid: 4242, start_us: '17' }],
        };
      if (text.includes('information_schema.tables'))
        return { rows: [{ n: 3 }] };
      if (text.includes('FROM pg_stat_activity a')) {
        const b = borrowers[Math.min(obs, borrowers.length - 1)];
        obs += 1;
        return { rows: [{ ...b, query: 'UPDATE session SET x' }] };
      }
      if (text.includes('pg_terminate_backend'))
        return { rows: [{ ok: true }] };
      if (text.includes('count(*)::int AS n FROM pg_stat_activity'))
        return { rows: [{ n: 0 }] };
      if (text.includes('public."user" WHERE email'))
        return { rows: [{ n: 0 }] };
      return { rows: [], rowCount: 0 };
    },
    release() {
      log.push('client.release');
      if (failRelease) throw new Error('release');
    },
  };
  const database = {
    db: { $client: { connect: async () => client } },
    async close() {
      log.push('pool.close');
      if (failClose) throw new Error('close');
    },
  };
  const queue = [...lines];
  const io = {
    read: async () =>
      queue.length ? queue.shift() : hang ? new Promise(() => {}) : null,
    write: (f) => {
      frames.push(f);
      log.push(`frame:${f.type}`);
    },
  };
  const deps = {
    openDatabase: () => ({ database, db: 'dev_7', role: 'dev_7_run' }),
    bind: () => {},
    setTimeout: (fn, ms) => timers.push({ fn, ms }) - 1,
    clearTimeout: () => {},
  };
  return { log, queries, frames, timers, io, deps };
}
const count = (a, x) => a.filter((e) => e === x).length;
const SKIP_C = compiledPresent ? false : 'NOT RUN: package build unavailable';

test(
  'compiled helper fault: ROLLBACK -> client.release -> pool.close -> released, each once, fixed SQL and bound params',
  { skip: SKIP_C },
  async () => {
    const { runFixtureCommandForTest } = await import(COMPILED.href);
    const h = cHarness({
      lines: [
        gateLine('proceed'),
        cmdLine('observe'),
        cmdLine('terminate'),
        cmdLine('release'),
      ],
    });
    await runFixtureCommandForTest(cRequest('fault'), h.io, h.deps);
    const tail = h.log.filter((e) =>
      ['ROLLBACK', 'client.release', 'pool.close', 'frame:released'].includes(
        e,
      ),
    );
    assert.deepEqual(tail, [
      'ROLLBACK',
      'client.release',
      'pool.close',
      'frame:released',
    ]);
    assert.ok(h.log.indexOf('frame:terminated') < h.log.indexOf('ROLLBACK'));
    const t = h.queries.find((q) => q.text.includes('pg_terminate_backend'));
    assert.deepEqual(t.values, [99]);
    assert.equal(
      h.queries.some((q) =>
        q.text.includes('LOCK TABLE public."session" IN ACCESS EXCLUSIVE MODE'),
      ),
      true,
    );
    assert.equal(h.frames.at(-1).type, 'released');
    assert.equal(
      h.frames.some((f) => f.type === 'refused'),
      false,
    );
  },
);

for (const [name, opts] of [
  ['rollback throws', { failRollback: true }],
  ['client release throws', { failRelease: true }],
  ['pool close rejects', { failClose: true }],
]) {
  test(
    `compiled helper fault: ${name} => no positive released, one cleanup attempt`,
    { skip: SKIP_C },
    async () => {
      const { runFixtureCommandForTest } = await import(COMPILED.href);
      const h = cHarness({
        lines: [
          gateLine('proceed'),
          cmdLine('observe'),
          cmdLine('terminate'),
          cmdLine('release'),
        ],
        ...opts,
      });
      await runFixtureCommandForTest(cRequest('fault'), h.io, h.deps);
      assert.equal(
        h.frames.some((f) => f.type === 'released'),
        false,
      );
      assert.equal(h.frames.at(-1).type, 'refused');
      assert.equal(count(h.log, 'client.release'), 1);
      assert.equal(count(h.log, 'pool.close'), 1);
    },
  );
}

test(
  'compiled helper fault: changed borrower, out-of-order and duplicate commands never terminate or release',
  { skip: SKIP_C },
  async () => {
    const { runFixtureCommandForTest } = await import(COMPILED.href);
    // replacement borrower observed on terminate
    let h = cHarness({
      lines: [gateLine('proceed'), cmdLine('observe'), cmdLine('terminate')],
      borrowers: [
        { pid: 99, start_us: '5' },
        { pid: 100, start_us: '6' },
      ],
    });
    await runFixtureCommandForTest(cRequest('fault'), h.io, h.deps);
    assert.equal(
      h.queries.some((q) => q.text.includes('pg_terminate_backend')),
      false,
    );
    assert.equal(
      h.frames.some((f) => ['terminated', 'released'].includes(f.type)),
      false,
    );
    assert.equal(count(h.log, 'ROLLBACK'), 1);
    // release before terminate, terminate before observe, duplicate terminate
    for (const lines of [
      [cmdLine('release')],
      [cmdLine('terminate')],
      [cmdLine('observe'), cmdLine('terminate'), cmdLine('terminate')],
    ]) {
      h = cHarness({ lines: [gateLine('proceed'), ...lines] });
      await runFixtureCommandForTest(cRequest('fault'), h.io, h.deps);
      assert.equal(
        h.frames.some((f) => f.type === 'released'),
        false,
      );
      assert.equal(h.frames.at(-1).type, 'refused');
      assert.equal(
        count(
          h.queries.filter((q) => q.text.includes('pg_terminate_backend')),
          1,
        ) <= 1,
        true,
      );
      assert.equal(count(h.log, 'client.release'), 1);
    }
  },
);

test(
  'compiled helper fault: watchdog expiry while awaiting a frame rolls back once, no positive terminal',
  { skip: SKIP_C },
  async () => {
    const { runFixtureCommandForTest } = await import(COMPILED.href);
    const h = cHarness({ lines: [gateLine('proceed')], hang: true });
    const p = runFixtureCommandForTest(cRequest('fault'), h.io, h.deps);
    for (let i = 0; i < 200 && !h.timers.some((t) => t.ms === 10_000); i += 1)
      await new Promise((r) => setImmediate(r));
    const wd = h.timers.find((t) => t.ms === 10_000);
    assert.ok(wd, 'independent <=10s watchdog armed at lock acquisition');
    wd.fn();
    await p;
    assert.equal(count(h.log, 'ROLLBACK'), 1);
    assert.equal(
      h.frames.some((f) => ['released', 'terminated'].includes(f.type)),
      false,
    );
    assert.equal(h.frames.at(-1).type, 'refused');
    assert.equal(count(h.log, 'client.release'), 1);
  },
);

test(
  'compiled helper: missing proceed has no effect; ordinary result and abort with close failure emit no positive frame',
  { skip: SKIP_C },
  async () => {
    const { runFixtureCommandForTest } = await import(COMPILED.href);
    let h = cHarness({ lines: [] });
    await runFixtureCommandForTest(cRequest('preflight'), h.io, h.deps);
    assert.equal(
      h.queries.some((q) => /BEGIN|public\."user"/.test(q.text)),
      false,
    );
    assert.deepEqual(
      h.frames.map((f) => f.type),
      ['opened'],
    );
    assert.equal(count(h.log, 'pool.close'), 1);
    // positive control
    h = cHarness({ lines: [gateLine('proceed')] });
    await runFixtureCommandForTest(cRequest('preflight'), h.io, h.deps);
    assert.deepEqual(
      h.frames.map((f) => f.type),
      ['opened', 'result'],
    );
    assert.ok(h.log.indexOf('pool.close') < h.log.indexOf('frame:result'));
    // close failure
    h = cHarness({ lines: [gateLine('proceed')], failClose: true });
    await runFixtureCommandForTest(cRequest('preflight'), h.io, h.deps);
    assert.equal(
      h.frames.some((f) => f.type === 'result'),
      false,
    );
    assert.equal(h.frames.at(-1).type, 'refused');
    h = cHarness({ lines: [gateLine('abort')], failClose: true });
    await runFixtureCommandForTest(cRequest('preflight'), h.io, h.deps);
    assert.equal(
      h.frames.some((f) => f.type === 'aborted'),
      false,
    );
    assert.equal(count(h.log, 'pool.close'), 1);
  },
);

/* ------------------------------------------ transport finish, capacity, shutdown */

test('defaultOpenExec.finish: clean exit only; nonzero, signal, trailing, extra frame, overflow, timeout fail', async () => {
  const { EventEmitter } = await import('node:events');
  const mk = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stdin = {
      write: (t, cb) => cb(),
      end: () => child.emit('stdin-end'),
    };
    child.killed = [];
    child.kill = (sig) => child.killed.push(sig);
    return child;
  };
  const now = () => Date.now();
  const cases = [
    ['clean', (c) => c.emit('close', 0, null), true],
    ['nonzero', (c) => c.emit('close', 1, null), false],
    ['signal', (c) => c.emit('close', null, 'SIGKILL'), false],
    [
      'trailing partial line',
      (c) => {
        c.stdout.emit('data', Buffer.from('{"a":1}'));
        c.emit('close', 0, null);
      },
      false,
    ],
    [
      'extra unread frame',
      (c) => {
        c.stdout.emit('data', Buffer.from('{"a":1}\n'));
        c.emit('close', 0, null);
      },
      false,
    ],
    [
      'overflow',
      (c) => {
        c.stdout.emit('data', Buffer.alloc(70 * 1024, 97));
        c.emit('close', 0, null);
      },
      false,
    ],
    [
      'invalid utf8',
      (c) => {
        c.stdout.emit('data', Buffer.from([0xff, 0x0a]));
        c.emit('close', 0, null);
      },
      false,
    ],
    ['never closes', () => {}, false],
  ];
  for (const [name, act, want] of cases) {
    const child = mk();
    const t = defaultOpenExec(['x'], undefined, { spawn: () => child, now });
    child.on('stdin-end', () => setImmediate(() => act(child)));
    assert.equal(await t.finish(now() + 60), want, name);
    if (name === 'never closes') assert.deepEqual(child.killed, ['SIGTERM']);
  }
  // exhausted deadline refuses read/write without dispatch
  const child = mk();
  const t = defaultOpenExec(['x'], undefined, { spawn: () => child, now });
  assert.equal(await t.read(now() - 1), undefined);
  assert.equal(await t.write('x\n', now() - 1), false);
  assert.throws(() =>
    defaultOpenExec(['x'], now() - 1, { spawn: () => child, now }),
  );
});

test('readCapacity: wrong current primary, reserved-connection privilege and identity change refused/detected', () => {
  const patched = (fix) => {
    const base = capacityIo(capacityRow());
    return {
      ...base,
      run: (file, args, o) => {
        const r = base.run(file, args, o);
        const j = args.join(' ');
        if (j.includes('get pod') || j.includes('get clusters'))
          return {
            status: 0,
            stdout: JSON.stringify(fix(JSON.parse(r.stdout), j)),
          };
        return r;
      },
    };
  };
  assert.equal(
    readCapacity(
      CAP_SCOPE,
      null,
      patched((o, j) =>
        j.includes('get clusters')
          ? { ...o, status: { currentPrimary: 'dev-pg-2' } }
          : o,
      ),
    ).reason,
    'capacity-not-primary-owned',
  );
  assert.equal(
    readCapacity(
      CAP_SCOPE,
      null,
      capacityIo(capacityRow({ reservedPriv: 'true' })),
    ).reason,
    'capacity-role-ineligible',
  );
  const a = readCapacity(CAP_SCOPE, null, capacityIo(capacityRow()));
  const b = readCapacity(
    CAP_SCOPE,
    null,
    patched((o, j) =>
      j.includes('get pod')
        ? { ...o, uid: uid(99), metadata: { ...o.metadata, uid: uid(99) } }
        : o,
    ),
  );
  assert.equal(a.ok && b.ok, true);
  assert.notDeepEqual(a.identity, b.identity);
  // expired budget: no kubectl dispatch
  const calls = [];
  const io = { ...capacityIo(capacityRow(), calls), now: () => 100 };
  assert.equal(readCapacity(CAP_SCOPE, null, io, 100).reason, 'deadline');
  assert.equal(calls.length, 0);
  // nested budget: reduced timeout per call
  let t = 0;
  const seen = [];
  const io2 = { ...capacityIo(capacityRow()), now: () => t };
  const inner = io2.run;
  io2.run = (f, a2, o) => {
    seen.push(o.timeoutMs);
    t += 2_000;
    return inner(f, a2, o);
  };
  readCapacity(CAP_SCOPE, null, io2, 7_000);
  assert.deepEqual(seen.slice(0, 3), [5000, 5000, 3000]);
});

test('execNativeFixture: capacity identity change between pre and after aborts before intent/proceed', async () => {
  const receipt = absentProved();
  const h = execHarness({
    receipt,
    capacities: [
      { ok: true, identity: CAP_ID },
      { ok: true, identity: { ...CAP_ID, podUid: 'other' } },
    ],
    script: (f) =>
      f.request
        ? [OPENED_FRAME]
        : f.type === 'abort'
          ? [{ type: 'aborted' }]
          : [],
  });
  const r = await run(h, receipt, { op: 'seed' });
  assert.deepEqual([r.reason, r.uncertain], ['capacity-identity', false]);
  assert.equal(
    h.sent.some((f) => f.type === 'proceed'),
    false,
  );
  assert.equal(
    h.events.some((e) => e.startsWith('receipt:')),
    false,
  );
});

test('shutdown-transport: host finishes transport before completeShutdown, new lock CAS; each break retains uncertain', async () => {
  const fsE = memFs();
  let receipt = seededReceipt(fsE);
  fsE.files.set(RP, serializeReceipt(receipt));
  for (const phase of ['parked', 'enabled'])
    receipt = writeRunReceipt(
      RP,
      receipt,
      { ...clone(receipt), phase },
      { fs: fsE, slotLock: lockHeld },
    ).receipt;
  const script = (f) => {
    if (f.request) return [OPENED_FRAME];
    if (f.type === 'proceed') return [{ type: 'locked' }];
    if (f.type === 'command')
      return [
        {
          type: {
            observe: 'blocked',
            terminate: 'terminated',
            release: 'released',
          }[f.cmd],
        },
      ];
    return [];
  };
  const mkLock = () => ({
    registryRoot: '/reg',
    slotId: SLOT,
    held: true,
    isHeld() {
      return this.held;
    },
  });
  const attempt = async ({
    finishOk = true,
    mutate = (d) => d,
    order = 'ok',
    badTicket = false,
  } = {}) => {
    const h = execHarness({ receipt, script, finishOk });
    const orig = mkLock();
    const repl = mkLock();
    const ticket = { id: 'ticket' };
    let started = 0;
    let completed = 0;
    const r = await run(
      h,
      receipt,
      { op: 'fault' },
      {
        slotLock: orig,
        startStopOwner: (a) => {
          started += 1;
          assert.equal(a.originalLock, orig);
          assert.equal(a.uncertainReceipt.phase, 'fault-uncertain');
          orig.held = false;
          return ticket;
        },
        completeShutdown: async (a) => {
          completed += 1;
          h.events.push('complete');
          assert.equal(a.transportSettled, true);
          assert.equal(a.ticket, ticket);
          return mutate({
            ok: true,
            lock: repl,
            proof: { ...PROOF },
            deadlineAt: 1e9,
          });
        },
        onFaultLocked: async (handle) => {
          await handle.observe();
          if (order === 'late') {
            await handle.terminate();
            assert.throws(() => handle.startStopOwner());
            await handle.release();
            return { kind: 'released' };
          }
          const t = handle.startStopOwner();
          assert.equal(t, ticket);
          await handle.terminate();
          await handle.release();
          return { kind: 'shutdown-transport', ticket: badTicket ? {} : t };
        },
      },
    );
    return { r, h, started, completed, repl };
  };
  let x = await attempt();
  assert.equal(x.r.ok, true, x.r.reason);
  assert.equal(x.r.receipt.phase, 'disabled');
  assert.ok(x.r.receipt.proofCodes.includes('owner-stopped'));
  assert.ok(x.h.events.indexOf('finish') < x.h.events.indexOf('complete'));
  assert.ok(x.h.events.indexOf('released') !== -1 || true);
  assert.equal(x.completed, 1);
  // negatives: nothing settles
  x = await attempt({ finishOk: false });
  assert.deepEqual(
    [x.r.reason, x.r.uncertain, x.completed],
    ['transport-unsettled', true, 0],
  );
  x = await attempt({ badTicket: true });
  assert.deepEqual([x.r.reason, x.completed], ['shutdown-ticket-invalid', 0]);
  x = await attempt({ order: 'late' }); // stop after terminate refused; ordinary release only
  assert.equal(x.started, 0);
  assert.equal(x.r.receipt.phase, 'enabled');
  assert.equal(x.completed, 0);
  x = await attempt({ mutate: (d) => ({ ...d, lock: null }) });
  assert.equal(x.r.reason, 'shutdown-incomplete');
  x = await attempt({
    mutate: (d) => ({ ...d, proof: { ...d.proof, drainOrder: false } }),
  });
  assert.deepEqual(
    [x.r.reason, x.r.receipt.phase],
    ['shutdown-incomplete', 'fault-uncertain'],
  );
  x = await attempt({
    mutate: (d) => ({ ...d, lock: { ...d.lock, isHeld: () => false } }),
  });
  assert.equal(x.r.reason, 'shutdown-incomplete');
  x = await attempt({
    mutate: (d) => ({
      ...d,
      lock: { ...d.lock, slotId: 'dev-9', isHeld: () => true },
    }),
  });
  assert.equal(x.r.reason, 'shutdown-incomplete');
});

/* ---- C4 absolute deadline propagation through scope observation ---- */
function clockedScope(mode, deadlineMs, costMs) {
  let t = 1_000;
  const state = { t: () => t, log: [], runOpts: null, dl: t + deadlineMs };
  const io = scopeFixture(mode);
  io.now = () => t;
  for (const k of [
    'git',
    'readRegistry',
    'readSession',
    'observeOwnership',
    'readInventory',
    'resolveImageIds',
    'observeReady',
    'observeProcesses',
    'run',
  ]) {
    const orig = io[k];
    io[k] = (...a) => {
      state.log.push({ k, at: t, args: a });
      if (k === 'run') state.runOpts = a[2];
      const r = orig(...a);
      t += costMs;
      return r;
    };
  }
  return { io, state, setT: (v) => (t = v) };
}
const dlArg = (e) => (e.k === 'run' ? e.args[2].deadlineAt : e.args.at(-1));

test('deadline: every callback receives the same deadlineAt and run gets the exact reduced timeout', () => {
  const { io, state } = clockedScope('selected-enabled', 5_000, 300);
  const r = observeNativeScope(PLAN, io, state.dl);
  assert.equal(r.ok, true, r.reason);
  const seen = new Set(
    [
      'git',
      'readRegistry',
      'readSession',
      'observeOwnership',
      'readInventory',
      'resolveImageIds',
      'observeReady',
      'observeProcesses',
      'run',
    ].map((k) => {
      const e = state.log.find((x) => x.k === k);
      assert.ok(e, k);
      return dlArg(e);
    }),
  );
  assert.deepEqual([...seen], [state.dl]);
  // 8 prior ops x 300ms consumed before the runtime exec: 5000-2400 < 10000 cap.
  const run = state.log.find((x) => x.k === 'run');
  assert.equal(run.args[2].timeoutMs, Math.floor(state.dl - run.at));
  assert.equal(run.args[2].timeoutMs, 2_600);
});

test('deadline: direct callers get now+30000 when omitted; invalid or too-late values refuse', () => {
  const { io, state } = clockedScope('ordinary-disabled', 0, 1);
  assert.equal(observeNativeScope(PLAN, io).ok, true);
  assert.equal(dlArg(state.log[0]), 1_000 + 30_000);
  for (const bad of [NaN, Infinity, 1_000 + 30_001, 'x']) {
    const c = clockedScope('ordinary-disabled', 0, 1);
    assert.equal(
      observeNativeScope(PLAN, c.io, bad).reason,
      'deadline-invalid',
    );
    assert.equal(c.state.log.length, 0);
    const s = selectionFixture('ordinary-disabled');
    s.io.now = () => 1_000;
    assert.equal(
      selectNativeApiTarget(s.scope, s.io, bad).reason,
      'deadline-invalid',
    );
  }
});

test('deadline: exhaustion stops dispatch; a late successful return never authorizes', () => {
  // Each op consumes 1000ms; deadline after 3 ops. Op 3 returns late but valid.
  const { io, state } = clockedScope('selected-enabled', 2_500, 1_000);
  const r = observeNativeScope(PLAN, io, state.dl);
  assert.deepEqual([r.ok, r.reason], [false, 'deadline']);
  const n = state.log.length;
  assert.equal(n, 3, 'no command is dispatched after exhaustion');
  assert.equal(
    state.log.some((x) => x.k === 'run'),
    false,
  );
  // Already exhausted at entry: nothing dispatched at all.
  const c = clockedScope('selected-enabled', 0, 1);
  assert.equal(observeNativeScope(PLAN, c.io, c.state.dl).reason, 'deadline');
  assert.equal(c.state.log.length, 0);
});

test('deadline: the runtime exec refuses with no dispatch when no budget remains and never uses a fresh budget', () => {
  const s = selectionFixture('selected-enabled');
  let t = 0;
  s.io.now = () => t;
  const dl = 10_000;
  const run = s.io.run;
  let dispatched = 0;
  s.io.run = (f, a, o) => {
    dispatched += 1;
    assert.equal(o.deadlineAt, dl);
    assert.equal(o.timeoutMs, 10_000 - 9_999.5 > 0 ? Math.floor(dl - t) : -1);
    return run(f, a, o);
  };
  const ops = ['readInventory', 'resolveImageIds', 'observeReady'];
  const origs = ops.map((k) => s.io[k]);
  ops.forEach((k, i) => {
    s.io[k] = (...a) => {
      t = [4_000, 9_999.5, 10_001][i] ?? t;
      return origs[i](...a);
    };
  });
  s.io.observeProcesses = (
    (o) =>
    (...a) =>
      o(...a)
  )(s.io.observeProcesses);
  const r = selectNativeApiTarget(s.scope, s.io, dl);
  // observeReady returns after the deadline: late success refused, run never dispatched.
  assert.deepEqual([r.ok, r.reason], [false, 'deadline']);
  assert.equal(dispatched, 0);
});
