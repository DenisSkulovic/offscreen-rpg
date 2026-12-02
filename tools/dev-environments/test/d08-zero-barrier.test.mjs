import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildD08DisablePatch,
  classifyD08Inventory,
  ensureD08DisabledZero,
  inspectD08Layout,
  readD08Inventory,
} from '../src/application/d08-zero-barrier.mjs';
import {
  D08_API_ENV,
  D08_LAUNCH_ANNOTATION,
  D08_LAUNCH_ENV,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
  D08_WEB_ENV,
} from '../src/domain/d08-fixture.mjs';

const SLOT = 'slot-a';
const NS = 'offscreen-dev-slot-a';
const OWNER = { slotId: SLOT, namespace: NS };
const NS_UID = '00000000-0000-4000-8000-000000000001';
const UID = {
  api: '00000000-0000-4000-8000-0000000000a1',
  web: '00000000-0000-4000-8000-0000000000b1',
};
const SVC_UID = {
  api: '00000000-0000-4000-8000-0000000000a2',
  web: '00000000-0000-4000-8000-0000000000b2',
};
const APP = { api: 'game-api', web: 'game-web' };
const clone = (v) => structuredClone(v);

const labels = (app) => ({
  app,
  'offscreen.dev/slot': SLOT,
  'offscreen.dev/owner': 'offscreen-dev',
  'offscreen.rpg/profile': 'dev-slot',
});
const meta = (app, extra = {}) => ({
  name: app,
  namespace: NS,
  labels: labels(app),
  ...extra,
});

function deployment(
  role,
  {
    enabled = false,
    generation = 3,
    resourceVersion = '100',
    replicas = 0,
  } = {},
) {
  const app = APP[role];
  const env = [{ name: 'KEEP_A', value: '1' }];
  if (enabled) {
    env.push(
      { name: D08_API_ENV, value: 'x' },
      { name: 'KEEP_B', value: '2' },
      { name: D08_LAUNCH_ENV, value: 'l' },
    );
    env.push(
      { name: D08_PORT_ENV, value: '1' },
      { name: D08_NAMESPACE_ENV, value: NS },
      { name: D08_WEB_ENV, value: 'y' },
    );
  }
  return {
    kind: 'Deployment',
    metadata: meta(app, { uid: UID[role], generation, resourceVersion }),
    spec: {
      replicas,
      selector: { matchLabels: { app, 'offscreen.dev/slot': SLOT } },
      template: {
        metadata: {
          annotations: enabled
            ? { [D08_LAUNCH_ANNOTATION]: 'id', other: 'keep' }
            : { other: 'keep' },
        },
        spec: { containers: [{ name: role === 'api' ? 'api' : 'web', image: 'img', env }] },
      },
    },
    status: { observedGeneration: generation },
  };
}
const service = (role) => ({
  kind: 'Service',
  metadata: meta(APP[role], { uid: SVC_UID[role] }),
  spec: { selector: { app: APP[role], 'offscreen.dev/slot': SLOT } },
});
const slice = (role, endpoints = []) => ({
  kind: 'EndpointSlice',
  metadata: {
    name: `${APP[role]}-x`,
    namespace: NS,
    labels: { 'kubernetes.io/service-name': APP[role] },
  },
  endpoints,
});
const replicaSet = (
  role,
  { replicas = 0, status = {}, ownerUid = UID[role] } = {},
) => ({
  kind: 'ReplicaSet',
  metadata: {
    name: `${APP[role]}-rs`,
    namespace: NS,
    uid: '00000000-0000-4000-8000-0000000000c1',
    generation: 1,
    labels: labels(APP[role]),
    ownerReferences: [
      { kind: 'Deployment', name: APP[role], uid: ownerUid, controller: true },
    ],
  },
  spec: { replicas },
  status: { observedGeneration: 1, ...status },
});
const pod = (role) => ({
  kind: 'Pod',
  metadata: {
    name: `${APP[role]}-pod`,
    namespace: NS,
    labels: { app: APP[role] },
    deletionTimestamp: '2026-01-01T00:00:00Z',
  },
});

function present(opts = {}, extra = []) {
  return {
    kind: 'present',
    namespace: {
      kind: 'Namespace',
      metadata: {
        name: NS,
        uid: NS_UID,
        labels: { 'offscreen.dev/slot': SLOT },
      },
    },
    items: [
      deployment('api', opts.api),
      deployment('web', opts.web),
      service('api'),
      service('web'),
      slice('api'),
      slice('web'),
      ...extra,
    ],
  };
}

const EXPECTED = {
  namespaceUid: NS_UID,
  roles: {
    api: { uid: UID.api, generation: 3 },
    web: { uid: UID.web, generation: 3 },
  },
};

// --- mini JSON patch (test/remove) used by the fake cluster -------------------
function applyPatch(doc, patch) {
  for (const op of patch) {
    const parts = op.path
      .split('/')
      .slice(1)
      .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
    const last = parts.pop();
    let cur = doc;
    for (const p of parts) cur = cur[p];
    if (op.op === 'test') {
      assert.deepEqual(cur[last], op.value, `patch test failed at ${op.path}`);
    } else if (op.op === 'remove') {
      if (Array.isArray(cur)) cur.splice(Number(last), 1);
      else delete cur[last];
    } else {
      assert.fail(`unexpected op ${op.op}`);
    }
  }
}

/** Fake cluster: read returns the current world; patch applies CAS and bumps generation. */
function fakeCluster(world, { staleObservedAfterPatch = 0 } = {}) {
  const log = [];
  let stale = 0;
  const hold = {};
  const cluster = {
    world,
    log,
    read() {
      log.push('read');
      const w = clone(cluster.world);
      for (const [name, gen] of Object.entries(hold)) {
        if (stale > 0)
          w.items.find(
            (o) => o.kind === 'Deployment' && o.metadata.name === name,
          ).status.observedGeneration = gen;
      }
      if (stale > 0) stale -= 1;
      return w;
    },
    patch(_owner, { name, patch }) {
      log.push(`patch:${name}`);
      const dep = cluster.world.items.find(
        (o) => o.kind === 'Deployment' && o.metadata.name === name,
      );
      if (cluster.failPatch) return { kind: 'unknown', reason: 'boom' };
      const next = clone(dep);
      applyPatch(next, patch);
      next.metadata.generation += 1;
      next.metadata.resourceVersion = String(
        Number(next.metadata.resourceVersion) + 1,
      );
      Object.assign(dep, next);
      dep.status.observedGeneration = cluster.lagStatus
        ? next.metadata.generation - 1
        : next.metadata.generation;
      if (staleObservedAfterPatch > 0) {
        hold[name] = next.metadata.generation - 1;
        stale = staleObservedAfterPatch;
        dep.status.observedGeneration = next.metadata.generation;
      }
      return { kind: 'patched', deployment: clone(next) };
    },
  };
  return cluster;
}

function barrier(cluster, over = {}) {
  let now = 0;
  const waits = [];
  const args = {
    owner: OWNER,
    expected: EXPECTED,
    clock: () => now,
    deadlineMs: 60000,
    observeWriterStopped: () => true,
    observeOwner: () => true,
    read: (...a) => cluster.read(...a),
    patch: (...a) => cluster.patch(...a),
    wait: (ms) => {
      waits.push(ms);
      now += ms;
    },
    ...over,
  };
  return {
    args,
    waits,
    run: () => ensureD08DisabledZero(args),
    tick: (ms) => (now += ms),
  };
}

// ============================ classifier =====================================

test('classifier: complete positive disabled inventory is quiescent disabled', () => {
  const c = classifyD08Inventory(OWNER, present(), EXPECTED);
  assert.equal(c.ok, true);
  assert.equal(c.state, 'disabled');
  assert.equal(c.quiescent, true);
  assert.equal(c.namespaceUid, NS_UID);
  assert.deepEqual(c.roles.api, { uid: UID.api, generation: 3 });
});

test('classifier: enabled template state is separate from quiescence', () => {
  const c = classifyD08Inventory(
    OWNER,
    present({ api: { enabled: true } }),
    EXPECTED,
  );
  assert.equal(c.ok, true);
  assert.equal(c.state, 'enabled');
  assert.equal(c.quiescent, true);
});

test('classifier: positive absence only with no expectation', () => {
  const absent = { kind: 'absent', namespaceUid: null };
  assert.equal(classifyD08Inventory(OWNER, absent, null).state, 'absent');
  assert.equal(classifyD08Inventory(OWNER, absent, EXPECTED).ok, false);
  assert.equal(
    classifyD08Inventory(OWNER, { kind: 'unknown', reason: 'x' }, null).ok,
    false,
  );
  assert.equal(classifyD08Inventory(OWNER, undefined, null).ok, false);
});

const REFUSALS = {
  'desired zero but old ready endpoint': [
    (w) =>
      (w.items.find((o) => o.kind === 'EndpointSlice').endpoints = [
        { conditions: { ready: true } },
      ]),
    'endpoint-residual',
  ],
  'not-ready endpoint': [
    (w) =>
      (w.items.find((o) => o.kind === 'EndpointSlice').endpoints = [
        { conditions: { ready: false } },
      ]),
    'endpoint-residual',
  ],
  'terminating endpoint': [
    (w) =>
      (w.items.find((o) => o.kind === 'EndpointSlice').endpoints = [
        { conditions: { terminating: true } },
      ]),
    'endpoint-residual',
  ],
  'stale ReplicaSet desired nonzero': [
    (w) => w.items.push(replicaSet('api', { replicas: 1 })),
    'replicaset-desired-nonzero',
  ],
  'ReplicaSet observed nonzero': [
    (w) => w.items.push(replicaSet('api', { status: { readyReplicas: 1 } })),
    'replicaset-observed-nonzero',
  ],
  'ReplicaSet foreign controller': [
    (w) =>
      w.items.push(
        replicaSet('api', { ownerUid: '00000000-0000-4000-8000-00000000ffff' }),
      ),
    'replicaset-foreign',
  ],
  'terminating pod without ReplicaSet': [
    (w) => w.items.push(pod('web')),
    'pod-residual',
  ],
  'deployment desired nonzero': [
    (w) => (w.items.find((o) => o.kind === 'Deployment').spec.replicas = 1),
    'role-desired-nonzero',
  ],
  'deployment observed nonzero': [
    (w) =>
      (w.items.find((o) => o.kind === 'Deployment').status.readyReplicas = 1),
    'role-observed-nonzero',
  ],
  'old observed generation': [
    (w) =>
      (w.items.find((o) => o.kind === 'Deployment').status.observedGeneration =
        2),
    'role-generation-stale',
  ],
  'missing observation': [
    (w) =>
      delete w.items.find((o) => o.kind === 'Deployment').status
        .observedGeneration,
    'generation-unobserved',
  ],
  'missing status': [
    (w) => delete w.items.find((o) => o.kind === 'Deployment').status,
    'inventory-malformed',
  ],
  'foreign deployment uid': [
    (w) =>
      (w.items.find((o) => o.kind === 'Deployment').metadata.uid =
        '00000000-0000-4000-8000-00000000ffff'),
    'role-uid-drift',
  ],
  'foreign labels': [
    (w) =>
      (w.items.find((o) => o.kind === 'Deployment').metadata.labels[
        'offscreen.dev/slot'
      ] = 'other'),
    'role-foreign',
  ],
  'foreign namespace uid': [
    (w) => (w.namespace.metadata.uid = '00000000-0000-4000-8000-00000000ffff'),
    'namespace-uid-drift',
  ],
  'foreign namespace slot': [
    (w) => (w.namespace.metadata.labels['offscreen.dev/slot'] = 'other'),
    'namespace-foreign',
  ],
  'deleting namespace': [
    (w) => (w.namespace.metadata.deletionTimestamp = 'now'),
    'namespace-deleting',
  ],
  'generation regressed': [
    (w) => {
      const d = w.items.find((o) => o.kind === 'Deployment');
      d.metadata.generation = 2;
      d.status.observedGeneration = 2;
    },
    'role-generation-regressed',
  ],
  'missing service': [
    (w) =>
      w.items.splice(
        w.items.findIndex((o) => o.kind === 'Service'),
        1,
      ),
    'role-service-missing',
  ],
  'role missing against expectation': [
    (w) =>
      w.items.splice(
        w.items.findIndex((o) => o.kind === 'Deployment'),
        1,
      ),
    'role-missing-expected',
  ],
  'unknown kind': [
    (w) =>
      w.items.push({ kind: 'Secret', metadata: { name: 's', namespace: NS } }),
    'inventory-unexpected-kind',
  ],
  'items not an array': [(w) => (w.items = null), 'inventory-incomplete'],
  'duplicate deployment': [
    (w) => w.items.push(deployment('api')),
    'role-ambiguous',
  ],
};
for (const [name, [mutate, reason]] of Object.entries(REFUSALS)) {
  test(`classifier refuses: ${name}`, () => {
    const w = present();
    mutate(w);
    const c = classifyD08Inventory(OWNER, w, EXPECTED);
    assert.equal(c.ok, false);
    assert.equal(c.reason, reason);
  });
}

test('classifier: partial role disable and foreign reserved marker are ambiguous, not quiescent', () => {
  const w = present();
  w.items.splice(
    w.items.findIndex(
      (o) => o.kind === 'Deployment' && o.metadata.name === 'game-web',
    ),
    1,
  );
  w.items = w.items.filter(
    (o) =>
      !(o.metadata.name === 'game-web' || o.metadata.name === 'game-web-x'),
  );
  const c = classifyD08Inventory(OWNER, w, null);
  assert.equal(c.reason, undefined);
  assert.equal(c.ok, true);
  assert.equal(c.state, 'ambiguous');
  assert.equal(c.quiescent, false);

  const f = present();
  const stray = deployment('api', { enabled: true });
  stray.metadata.name = 'stray';
  f.items.push(stray);
  const cf = classifyD08Inventory(OWNER, f, EXPECTED);
  assert.equal(cf.state, 'ambiguous');
  assert.equal(cf.quiescent, false);
});

test('classifier does not mutate its input', () => {
  const w = present({ api: { enabled: true } });
  const before = clone(w);
  classifyD08Inventory(OWNER, w, EXPECTED);
  assert.deepEqual(w, before);
});

// ============================ patch builder ==================================

test('patch: tests CAS fields, removes env descending and annotation, preserves unrelated', () => {
  const dep = deployment('api', { enabled: true, resourceVersion: '77' });
  const before = clone(dep);
  const r = buildD08DisablePatch(dep);
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.deepEqual(dep, before);
  const p = r.patch;
  assert.deepEqual(p.slice(0, 4), [
    { op: 'test', path: '/metadata/uid', value: UID.api },
    { op: 'test', path: '/metadata/resourceVersion', value: '77' },
    { op: 'test', path: '/spec/replicas', value: 0 },
    {
      op: 'test',
      path: '/spec/template/spec/containers/0/name',
      value: 'api',
    },
  ]);
  const removes = p.filter((o) => o.op === 'remove');
  const envRemoves = removes
    .filter((o) => o.path.includes('/env/'))
    .map((o) => Number(o.path.split('/').pop()));
  assert.deepEqual(
    envRemoves,
    [...envRemoves].sort((a, b) => b - a),
  );
  assert.equal(envRemoves.length, 5);
  assert.equal(removes.filter((o) => o.path.includes('annotations')).length, 1);
  assert.ok(removes.every((o) => o.path.startsWith('/spec/template/')));
  for (const rm of removes) {
    const idx = p.indexOf(rm);
    assert.equal(p[idx - 1].op, 'test');
    assert.equal(p[idx - 1].path.startsWith(rm.path), true);
  }
  assert.ok(p.some((o) => o.path.endsWith('offscreen.dev~1d08-launch')));
  // applying yields only KEEP_* env and unrelated annotation
  const next = clone(dep);
  applyPatch(next, p);
  assert.deepEqual(
    next.spec.template.spec.containers[0].env.map((e) => e.name),
    ['KEEP_A', 'KEEP_B'],
  );
  assert.deepEqual(next.spec.template.metadata.annotations, { other: 'keep' });
  assert.deepEqual(r.expectedTemplate, next.spec.template);
});

test('patch: already disabled is a no-op; nonzero replicas and bad inputs refuse', () => {
  const r = buildD08DisablePatch(deployment('web'));
  assert.equal(r.ok, true);
  assert.equal(r.changed, false);
  assert.equal(
    buildD08DisablePatch(deployment('web', { replicas: 1 })).reason,
    'role-desired-nonzero',
  );
  const noRv = deployment('web');
  delete noRv.metadata.resourceVersion;
  assert.equal(buildD08DisablePatch(noRv).reason, 'patch-input-invalid');
  const noUid = deployment('web');
  noUid.metadata.uid = 'nope';
  assert.equal(buildD08DisablePatch(noUid).reason, 'patch-input-invalid');
  const two = deployment('web');
  two.spec.template.spec.containers.push({ name: 'x' });
  assert.equal(buildD08DisablePatch(two).reason, 'container-not-single');
  assert.equal(buildD08DisablePatch(null).ok, false);
});

// ============================ barrier: positive ==============================

test('barrier: enabled both roles -> exactly two CAS patches then fresh re-observation, no unrelated change', () => {
  const c = fakeCluster(
    present({ api: { enabled: true }, web: { enabled: true } }),
  );
  const b = barrier(c);
  const r = b.run();
  assert.equal(r.ok, true);
  assert.equal(r.state, 'disabled');
  assert.equal(r.namespaceUid, NS_UID);
  assert.deepEqual(c.log, ['read', 'patch:game-api', 'patch:game-web', 'read']);
  for (const role of ['api', 'web']) {
    const d = c.world.items.find(
      (o) => o.kind === 'Deployment' && o.metadata.name === APP[role],
    );
    assert.equal(d.spec.replicas, 0);
    assert.deepEqual(
      d.spec.template.spec.containers[0].env.map((e) => e.name),
      ['KEEP_A', 'KEEP_B'],
    );
    assert.deepEqual(d.spec.template.metadata.annotations, { other: 'keep' });
    assert.equal(d.metadata.generation, 4);
    assert.equal(r.roles[role].generation, 4);
  }
});

test('barrier: already disabled performs zero mutations (initial plus fresh re-observation)', () => {
  const c = fakeCluster(present());
  const r = barrier(c).run();
  assert.equal(r.ok, true);
  assert.deepEqual(c.log, ['read', 'read']);
});

test('barrier: only enabled role is patched (partial role disable)', () => {
  const c = fakeCluster(present({ web: { enabled: true } }));
  const r = barrier(c).run();
  assert.equal(r.ok, true);
  assert.deepEqual(c.log, ['read', 'patch:game-web', 'read']);
});

test('barrier: lagging controller observation drains via wait then releases at written generation', () => {
  const c = fakeCluster(present({ api: { enabled: true } }), {
    staleObservedAfterPatch: 3,
  });
  const b = barrier(c);
  const r = b.run();
  assert.equal(r.ok, true);
  assert.equal(r.state, 'disabled');
  assert.equal(b.waits.length, 3);
  assert.ok(b.waits.every((w) => w === 250));
  assert.equal(r.roles.api.generation, 4);
  assert.equal(c.log.filter((x) => x.startsWith('patch')).length, 1);
});

test('barrier: lag until the deadline -> barrier-deadline with partial receipt, no release', () => {
  const c = fakeCluster(present({ api: { enabled: true } }), {
    staleObservedAfterPatch: 1e9,
  });
  const b = barrier(c, { deadlineMs: 1000 });
  const r = b.run();
  assertNoRelease(r, 'barrier-deadline');
  assert.equal(r.partial.namespaceUid, NS_UID);
  assert.ok(b.waits.length > 0);
  assert.equal(c.log.filter((x) => x.startsWith('patch')).length, 1);
});

const RESIDUALS = {
  pod: [(w) => w.items.push(pod('api')), 'pod-residual'],
  endpoint: [
    (w) =>
      (w.items.find((o) => o.kind === 'EndpointSlice').endpoints = [
        { conditions: { ready: false } },
      ]),
    'endpoint-residual',
  ],
  'ReplicaSet desired': [
    (w) => w.items.push(replicaSet('api', { replicas: 1 })),
    'replicaset-desired-nonzero',
  ],
  'ReplicaSet observed': [
    (w) => w.items.push(replicaSet('api', { status: { readyReplicas: 1 } })),
    'replicaset-observed-nonzero',
  ],
  'Deployment observed': [
    (w) =>
      (w.items.find((o) => o.kind === 'Deployment').status.readyReplicas = 1),
    'role-observed-nonzero',
  ],
};
function residualAfterPatch(add, drainReads) {
  const c = fakeCluster(present({ api: { enabled: true } }));
  const origPatch = c.patch;
  const origRead = c.read;
  let after = false;
  let reads = 0;
  c.patch = (o, a) => ((after = true), origPatch(o, a));
  c.read = (...a) => {
    const w = origRead(...a);
    if (after && reads++ < drainReads) add(w);
    return w;
  };
  return c;
}
for (const [name, [add, reason]] of Object.entries(RESIDUALS)) {
  test(`barrier: ${name} residual draining after patch polls then releases`, () => {
    const c = residualAfterPatch(add, 2);
    const b = barrier(c);
    const r = b.run();
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(b.waits.length, 2);
  });
  test(`barrier: ${name} residual persisting after patch -> barrier-deadline with partial`, () => {
    const c = residualAfterPatch(add, 1e9);
    const b = barrier(c, { deadlineMs: 1000 });
    const r = b.run();
    assertNoRelease(r, 'barrier-deadline');
    assert.ok(r.partial);
    assert.ok(b.waits.length > 0, reason);
  });
}

const NON_DRAINING = {
  'foreign deployment UID': (w) =>
    (w.items.find((o) => o.kind === 'Deployment').metadata.uid =
      '00000000-0000-4000-8000-00000000ffff'),
  'foreign labels': (w) =>
    (w.items.find((o) => o.kind === 'Deployment').metadata.labels[
      'offscreen.dev/slot'
    ] = 'other'),
  'foreign namespace UID': (w) =>
    (w.namespace.metadata.uid = '00000000-0000-4000-8000-00000000ffff'),
  'foreign ReplicaSet controller': (w) =>
    w.items.push(
      replicaSet('api', { ownerUid: '00000000-0000-4000-8000-00000000ffff' }),
    ),
  'missing service': (w) =>
    w.items.splice(
      w.items.findIndex((o) => o.kind === 'Service'),
      1,
    ),
};
for (const [name, mutate] of Object.entries(NON_DRAINING)) {
  test(`barrier: ${name} after patch is immediate (no wait)`, () => {
    const c = residualAfterPatch(mutate, 1e9);
    const b = barrier(c);
    const r = b.run();
    assertNoRelease(r);
    assert.notEqual(r.reason, 'barrier-deadline');
    assert.equal(b.waits.length, 0);
    assert.ok(r.partial);
  });
}

// Current T02 behaviour: an ambiguous (not refused) re-observation after a patch polls to the deadline.
// Never releases; reported to the coordinator as differing from "immediate".
test('barrier: stray reserved marker (ambiguous) after patch never releases (deadline-bounded)', () => {
  const c = residualAfterPatch((w) => {
    const stray = deployment('api', { enabled: true });
    stray.metadata.name = 'stray';
    w.items.push(stray);
  }, 1e9);
  const b = barrier(c, { deadlineMs: 1000 });
  const r = b.run();
  assertNoRelease(r, 'barrier-deadline');
  assert.ok(r.partial);
});

test('barrier: unknown read after patch is immediate (no wait)', () => {
  const c = fakeCluster(present({ api: { enabled: true } }));
  let reads = 0;
  const b = barrier(c, {
    read: (o, a) =>
      ++reads >= 2 ? { kind: 'unknown', reason: 'down' } : c.read(o, a),
  });
  assertNoRelease(b.run(), 'inventory-unknown');
  assert.equal(b.waits.length, 0);
});

test('barrier: observe gate lost while draining after patch is immediate', () => {
  const c = fakeCluster(present({ api: { enabled: true } }), {
    staleObservedAfterPatch: 5,
  });
  let calls = 0;
  const b = barrier(c, { observeWriterStopped: () => ++calls < 4 });
  const r = b.run();
  assertNoRelease(r, 'writer-not-stopped');
  assert.equal(b.waits.length, 1);
});

test('barrier: template re-enabled after the patch polls only within budget, then never releases', () => {
  const c = fakeCluster(present({ api: { enabled: true } }));
  const orig = c.patch;
  c.patch = (o, a) => {
    const res = orig(o, a);
    const live = present({ api: { enabled: true, generation: 4 } });
    c.world.items = live.items;
    return res;
  };
  const b = barrier(c, { deadlineMs: 1000 });
  const r = b.run();
  assertNoRelease(r, 'barrier-deadline');
  assert.ok(b.waits.length > 0 && b.waits.every((w) => w > 0 && w <= 250));
  assert.equal(c.log.filter((x) => x.startsWith('patch')).length, 1);
});

test('barrier: absent namespace with no expectation is positive absence', () => {
  const r = barrier(
    { read: () => ({ kind: 'absent', namespaceUid: null }) },
    { expected: null, read: () => ({ kind: 'absent', namespaceUid: null }) },
  ).run();
  assert.equal(r.ok, true);
  assert.equal(r.state, 'absent');
});

// ============================ barrier: never releases ========================

function assertNoRelease(r, reason) {
  assert.equal(r.ok, false);
  assert.equal(r.state, undefined);
  if (reason) assert.equal(r.reason, reason);
}

for (const [name, [mutate, reason]] of Object.entries(REFUSALS)) {
  test(`barrier never releases: ${name} (no patch issued)`, () => {
    const w = present({ api: { enabled: true } });
    mutate(w);
    const c = fakeCluster(w);
    const r = barrier(c).run();
    assertNoRelease(r, reason);
    assert.equal(c.log.filter((x) => x.startsWith('patch')).length, 0);
  });
}

test('barrier never releases: stale expected resourceVersion is a CAS failure (no write lands)', () => {
  const c = fakeCluster(present({ api: { enabled: true } }));
  const orig = c.patch;
  c.patch = (o, a) => {
    // another writer bumped RV between read and patch
    c.world.items.find(
      (x) => x.kind === 'Deployment' && x.metadata.name === 'game-api',
    ).metadata.resourceVersion = '999';
    try {
      return orig(o, a);
    } catch {
      return { kind: 'unknown', reason: 'cas-failed' };
    }
  };
  const r = barrier(c).run();
  assertNoRelease(r);
});

test('barrier never releases: failed patch', () => {
  const c = fakeCluster(present({ api: { enabled: true } }));
  c.failPatch = true;
  const r = barrier(c).run();
  assertNoRelease(r, 'patch-incomplete');
  assert.deepEqual(c.log, ['read', 'patch:game-api']);
});

function readbackCase(name, reason, tweak) {
  test(`barrier never releases: patch readback ${name}`, () => {
    const c = fakeCluster(present({ api: { enabled: true } }));
    const orig = c.patch;
    c.patch = (o, a) => {
      const res = orig(o, a);
      tweak(res.deployment);
      return res;
    };
    const r = barrier(c).run();
    assertNoRelease(r, reason);
    assert.equal(r.partial.namespaceUid, NS_UID);
    assert.equal(
      c.log.includes('read') && c.log.filter((x) => x === 'read').length,
      1,
    );
  });
}
readbackCase(
  'uid drift',
  'patch-uid-drift',
  (d) => (d.metadata.uid = '00000000-0000-4000-8000-00000000ffff'),
);
readbackCase(
  'generation not advanced',
  'patch-generation-unwritten',
  (d) => (d.metadata.generation = 3),
);
readbackCase('marker still present', 'patch-readback-mismatch', (d) =>
  d.spec.template.spec.containers[0].env.push({
    name: D08_API_ENV,
    value: 'x',
  }),
);
readbackCase('unrelated env lost', 'patch-readback-mismatch', (d) =>
  d.spec.template.spec.containers[0].env.shift(),
);
readbackCase(
  'replicas changed',
  'patch-readback-mismatch',
  (d) => (d.spec.replicas = 1),
);
readbackCase(
  'labels changed',
  'patch-readback-mismatch',
  (d) => (d.metadata.labels.extra = 'x'),
);

test('barrier never releases: post-patch re-observation finds residual pod/endpoint/ReplicaSet', () => {
  for (const add of [
    (w) => w.items.push(pod('api')),
    (w) =>
      (w.items.find((o) => o.kind === 'EndpointSlice').endpoints = [
        { conditions: { ready: false } },
      ]),
    (w) => w.items.push(replicaSet('api', { replicas: 1 })),
  ]) {
    const c = fakeCluster(present({ api: { enabled: true } }));
    const orig = c.patch;
    c.patch = (o, a) => {
      const res = orig(o, a);
      add(c.world);
      return res;
    };
    const r = barrier(c).run();
    assertNoRelease(r);
  }
});

// ============================ gates, deadline, no force ======================

test('barrier: writer-stopped and owner gates must be exactly true before any read or write', () => {
  for (const [key, reason] of [
    ['observeWriterStopped', 'writer-not-stopped'],
    ['observeOwner', 'owner-unverified'],
  ]) {
    for (const bad of [false, undefined, 'yes', 1, null]) {
      const c = fakeCluster(present({ api: { enabled: true } }));
      const r = barrier(c, { [key]: () => bad }).run();
      assertNoRelease(r, reason);
      assert.deepEqual(c.log, [], `${key}=${String(bad)}`);
    }
  }
});

test('barrier: gate losing truth before the patch blocks the write', () => {
  const c = fakeCluster(present({ api: { enabled: true } }));
  let calls = 0;
  const r = barrier(c, { observeOwner: () => ++calls < 2 }).run();
  assertNoRelease(r, 'owner-unverified');
  assert.deepEqual(c.log, ['read']);
});

test('barrier: gate loss after the final re-observation blocks release', () => {
  const c = fakeCluster(present());
  let calls = 0;
  const r = barrier(c, { observeWriterStopped: () => ++calls < 3 }).run();
  assertNoRelease(r, 'writer-not-stopped');
});

test('barrier: invalid adapters or deadline refuse without cluster access', () => {
  for (const over of [
    { read: undefined },
    { patch: 'x' },
    { wait: null },
    { clock: null },
    { deadlineMs: NaN },
    { deadlineMs: '5' },
    { observeOwner: undefined },
  ]) {
    const c = fakeCluster(present());
    const r = barrier(c, over).run();
    assertNoRelease(r, 'barrier-input-invalid');
    assert.deepEqual(c.log, []);
  }
  assertNoRelease(ensureD08DisabledZero(undefined), 'barrier-input-invalid');
});

test('barrier: expired deadline refuses before any read; per-call timeout is bounded', () => {
  const c = fakeCluster(present());
  const r = barrier(c, { deadlineMs: 0 }).run();
  assertNoRelease(r, 'barrier-deadline');
  assert.deepEqual(c.log, []);

  const seen = [];
  const c2 = fakeCluster(present({ api: { enabled: true } }));
  const b = barrier(c2, {
    deadlineMs: 2000,
    read: (o, a) => (seen.push(a.timeoutMs), c2.read(o, a)),
    patch: (o, a) => (seen.push(a.timeoutMs), c2.patch(o, a)),
  });
  assert.equal(b.run().ok, true);
  assert.ok(
    seen.every((t) => t > 0 && t <= 2000),
    JSON.stringify(seen),
  );
});

test('barrier: total polling budget is capped at 60s even with a larger deadline', () => {
  const c = fakeCluster(present({ api: { enabled: true } }));
  const orig = c.patch;
  c.patch = (o, a) => {
    const res = orig(o, a);
    c.world.items = present({ api: { enabled: true, generation: 4 } }).items;
    return res;
  };
  const b = barrier(c, { deadlineMs: 10 ** 9 });
  const r = b.run();
  assertNoRelease(r, 'barrier-deadline');
  const total = b.waits.reduce((x, y) => x + y, 0);
  assert.ok(total <= 60000 && total >= 59000, String(total));
});

test('barrier: a failing observation after the patch keeps a partial record, never a success', () => {
  const c = fakeCluster(present({ api: { enabled: true } }));
  let reads = 0;
  const r = barrier(c, {
    read: (o, a) =>
      ++reads >= 2 ? { kind: 'unknown', reason: 'down' } : c.read(o, a),
  }).run();
  assertNoRelease(r, 'inventory-unknown');
  assert.equal(r.partial.namespaceUid, NS_UID);
});

test('barrier: adapter exceptions never escape and never release', () => {
  const c = fakeCluster(present());
  const r = barrier(c, {
    read: () => {
      throw new Error('x');
    },
  }).run();
  assertNoRelease(r);
});

test('barrier: only patch ops issued are test/remove inside the template (no force, delete, replicas write)', () => {
  const c = fakeCluster(
    present({ api: { enabled: true }, web: { enabled: true } }),
  );
  const patches = [];
  const orig = c.patch;
  c.patch = (o, a) => (patches.push(a), orig(o, a));
  assert.equal(barrier(c).run().ok, true);
  assert.equal(patches.length, 2);
  for (const a of patches) {
    assert.ok(a.patch.every((op) => op.op === 'test' || op.op === 'remove'));
    assert.ok(
      a.patch
        .filter((op) => op.op === 'remove')
        .every((op) => op.path.startsWith('/spec/template/')),
    );
    assert.ok(
      !a.patch.some(
        (op) =>
          /replicas|metadata\/(labels|name)|finalizers/.test(op.path) &&
          op.op !== 'test',
      ),
    );
    assert.ok(
      Object.keys(a).every((k) => ['name', 'patch', 'timeoutMs'].includes(k)),
    );
  }
});

// ============================ read adapter ===================================

function runFake(responses) {
  const calls = [];
  const run = (args, opts) => {
    calls.push({ args, opts });
    return responses.shift();
  };
  return { run, calls };
}
const ok = (obj) => ({
  status: 0,
  stdout: typeof obj === 'string' ? obj : JSON.stringify(obj),
});

test('read adapter: issues only bounded read-only gets against the pinned context', () => {
  const ns = { kind: 'Namespace', metadata: { name: NS, uid: NS_UID } };
  const { run, calls } = runFake([ok(ns), ok({ kind: 'List', items: [] })]);
  const inv = readD08Inventory(OWNER, { run });
  assert.equal(inv.kind, 'present');
  assert.equal(calls.length, 2);
  for (const { args, opts } of calls) {
    assert.deepEqual(args.slice(0, 2), ['--context', 'kind-offscreen-dev']);
    assert.ok(args.includes('--request-timeout=5s'));
    assert.ok(args.includes('get'));
    assert.ok(
      !args.some((a) =>
        [
          'delete',
          'patch',
          'apply',
          'scale',
          'replace',
          'edit',
          'exec',
        ].includes(a),
      ),
    );
    assert.ok(opts.timeoutMs <= 5000 && opts.timeoutMs > 0);
  }
});

test('read adapter: empty namespace result is positive absence', () => {
  const { run } = runFake([ok('')]);
  assert.deepEqual(readD08Inventory(OWNER, { run }), {
    kind: 'absent',
    namespaceUid: null,
  });
});

test('read adapter: every doubt is unknown, never absent or present', () => {
  const ns = { kind: 'Namespace', metadata: { name: NS, uid: NS_UID } };
  const cases = [
    [{ status: 1, stdout: '' }],
    [{ status: 0, stdout: '', error: new Error('x') }],
    [{ status: null, signal: 'SIGTERM', stdout: '' }],
    [ok('{not json')],
    [ok({ kind: 'Pod' })],
    [ok(ns), ok({ kind: 'List', items: [], metadata: { continue: 'tok' } })],
    [ok(ns), ok({ kind: 'List' })],
    [ok(ns), { status: 1, stdout: '' }],
    [ok(ns), ok('x'.repeat(9 * 1024 * 1024))],
    [undefined],
  ];
  for (const responses of cases) {
    const { run } = runFake([...responses]);
    assert.equal(readD08Inventory(OWNER, { run }).kind, 'unknown');
  }
  assert.equal(
    readD08Inventory(
      { slotId: SLOT, namespace: 'Bad_NS' },
      { run: () => ok('') },
    ).kind,
    'unknown',
  );
  assert.equal(readD08Inventory(OWNER, {}).kind, 'unknown');
  assert.equal(
    readD08Inventory(OWNER, {
      run: () => {
        throw new Error('x');
      },
    }).kind,
    'unknown',
  );
});

// --- C1 layout discriminator (inspectD08Layout) --------------------------------
const POD_UID = (role) =>
  role === 'api'
    ? '00000000-0000-4000-8000-0000000000a3'
    : '00000000-0000-4000-8000-0000000000b3';

/** Raw owned graph: desired-one selected chain, or zero disabled chain. */
function layoutGraph({ selected, historicalMarkedRs = false } = {}) {
  const items = [];
  for (const role of ['api', 'web']) {
    const app = APP[role];
    const dep = deployment(role, { enabled: false, replicas: selected ? 1 : 0 });
    if (selected) {
      const c = dep.spec.template.spec.containers[0];
      dep.spec.template.metadata.annotations[D08_LAUNCH_ANNOTATION] = 'launch-1';
      if (role === 'api') {
        c.env.push(
          { name: D08_API_ENV, value: 'x' },
          { name: D08_NAMESPACE_ENV, value: NS },
          { name: D08_PORT_ENV, value: '1' },
        );
      } else c.env.push({ name: D08_WEB_ENV, value: 'y' });
      dep.status = {
        observedGeneration: 3,
        replicas: 1,
        updatedReplicas: 1,
        readyReplicas: 1,
        availableReplicas: 1,
      };
    }
    const svc = service(role);
    const rs = replicaSet(role, { replicas: selected ? 1 : 0 });
    const rsUid = `00000000-0000-4000-8000-0000000000c${role === 'api' ? 1 : 2}`;
    rs.metadata.uid = rsUid;
    if (selected) rs.status = { observedGeneration: 1, replicas: 1 };
    const sl = slice(role, []);
    sl.metadata.ownerReferences = [
      { kind: 'Service', name: app, uid: SVC_UID[role], controller: true },
    ];
    items.push(dep, svc, rs, sl);
    if (selected) {
      items.push({
        kind: 'Pod',
        metadata: {
          name: `${app}-pod`,
          namespace: NS,
          uid: POD_UID(role),
          labels: labels(app),
          ownerReferences: [
            {
              kind: 'ReplicaSet',
              name: `${app}-rs`,
              uid: rsUid,
              controller: true,
            },
          ],
        },
        spec: { containers: [{ name: role }] },
        status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }] },
      });
      sl.endpoints = [
        {
          conditions: { ready: true },
          targetRef: { kind: 'Pod', name: `${app}-pod` },
        },
      ];
    }
    if (historicalMarkedRs) {
      const old = replicaSet(role, {});
      old.metadata.name = `${app}-old`;
      old.metadata.uid = '00000000-0000-4000-8000-0000000000c9';
      old.spec.template = {
        metadata: { annotations: { [D08_LAUNCH_ANNOTATION]: 'old' } },
        spec: { containers: [{ name: role, env: [{ name: D08_WEB_ENV, value: 'z' }] }] },
      };
      items.push(old);
    }
  }
  const inv = present();
  inv.items = items;
  return inv;
}
const layoutOf = (inv, uid = null) => inspectD08Layout(OWNER, inv, uid);
const find = (inv, kind, name) =>
  inv.items.find((o) => o.kind === kind && o.metadata.name === name);

test('layout: raw desired-one selected graph is selected+ready yet S2 rejects it', () => {
  const inv = layoutGraph({ selected: true });
  const r = layoutOf(inv, NS_UID);
  assert.equal(r.ok, true);
  assert.equal(r.state, 'selected');
  assert.equal(r.roles.api.ready, true);
  assert.equal(r.roles.web.desired, 1);
  assert.equal(r.roles.api.launchId, 'launch-1');
  assert.equal(r.namespaceUid, NS_UID);
  const s2 = classifyD08Inventory(OWNER, inv, null);
  assert.equal(s2.ok, false, 'serving can never satisfy S2');
});

test('layout: raw zero graph is disabled and S2 accepts it', () => {
  const inv = layoutGraph({ selected: false });
  const r = layoutOf(inv);
  assert.equal(r.state, 'disabled');
  assert.equal(r.roles.api.desired, 0);
  assert.equal(r.roles.api.ready, false);
  assert.equal(classifyD08Inventory(OWNER, inv, null).ok, true);
});

test('layout: absent namespace only without prior UID', () => {
  const absent = { kind: 'absent', namespaceUid: null };
  assert.equal(inspectD08Layout(OWNER, absent).state, 'absent');
  assert.equal(inspectD08Layout(OWNER, absent, NS_UID).ok, false);
  assert.equal(inspectD08Layout(OWNER, { kind: 'unknown' }).ok, false);
  assert.equal(layoutOf(layoutGraph({}), '00000000-0000-4000-8000-0000000000ff').ok, false);
});

test('layout: known historical zero RS with markers is inert; live one is partial', () => {
  const inv = layoutGraph({ selected: false, historicalMarkedRs: true });
  assert.equal(layoutOf(inv).state, 'disabled');
  const live = layoutGraph({ selected: false, historicalMarkedRs: true });
  find(live, 'ReplicaSet', 'game-api-old').status.replicas = 1;
  const r = layoutOf(live);
  assert.equal(r.ok, true);
  assert.equal(r.state, 'partial');
});

test('layout: incomplete selected markers and lag are partial, never disabled', () => {
  const inv = layoutGraph({ selected: true });
  const c = find(inv, 'Deployment', 'game-web').spec.template.spec.containers[0];
  c.env = c.env.filter((e) => e.name !== D08_WEB_ENV);
  assert.equal(layoutOf(inv).state, 'partial');
  const lag = layoutGraph({ selected: true });
  find(lag, 'Deployment', 'game-api').status.readyReplicas = 0;
  const r = layoutOf(lag);
  assert.equal(r.state, 'selected');
  assert.equal(r.roles.api.ready, false);
  const mixed = layoutGraph({ selected: false });
  find(mixed, 'Deployment', 'game-api').spec.template.metadata.annotations[
    D08_LAUNCH_ANNOTATION
  ] = 'x';
  assert.equal(layoutOf(mixed).state, 'partial');
  const oneRole = layoutGraph({ selected: false });
  oneRole.items = oneRole.items.filter((o) => !o.metadata.name.startsWith('game-web'));
  assert.equal(layoutOf(oneRole).state, 'partial');
});

test('layout: foreign, missing, marker, UID and name contrasts refuse', () => {
  const mutate = (fn) => {
    const inv = layoutGraph({ selected: true });
    fn(inv);
    return layoutOf(inv, NS_UID);
  };
  assert.equal(
    mutate((i) => delete find(i, 'Service', 'game-api').spec.selector.app).ok,
    false,
  );
  assert.equal(mutate((i) => (i.items = i.items.filter((o) => o.kind !== 'Service'))).ok, false);
  assert.equal(
    mutate((i) => (find(i, 'Deployment', 'game-api').metadata.labels.app = 'x')).ok,
    false,
  );
  // orphan descendants and foreign controller
  assert.equal(
    mutate((i) => (find(i, 'Pod', 'game-api-pod').metadata.ownerReferences = [])).ok,
    false,
  );
  assert.equal(
    mutate((i) => (find(i, 'ReplicaSet', 'game-api-rs').metadata.ownerReferences[0].uid = UID.web)).ok,
    false,
  );
  assert.equal(
    mutate((i) => (find(i, 'EndpointSlice', 'game-api-x').metadata.ownerReferences[0].uid = SVC_UID.web)).ok,
    false,
  );
  assert.equal(
    mutate((i) => (find(i, 'EndpointSlice', 'game-api-x').metadata.ownerReferences = [])).ok,
    false,
  );
  // noncanonical container name
  assert.equal(
    mutate((i) => (find(i, 'Deployment', 'game-api').spec.template.spec.containers[0].name = 'main')).ok,
    false,
  );
  assert.equal(
    mutate((i) => find(i, 'Deployment', 'game-api').spec.template.spec.containers.push({ name: 'x' })).ok,
    false,
  );
  // selected marker in an unrelated role / foreign workload / init container
  const foreign = (obj) =>
    mutate((i) => {
      i.items.push(obj);
    });
  assert.equal(
    foreign({
      kind: 'Deployment',
      metadata: { name: 'other', namespace: NS },
      spec: {
        template: {
          metadata: { annotations: { [D08_LAUNCH_ANNOTATION]: 'z' } },
          spec: { containers: [] },
        },
      },
    }).reason,
    'reserved-marker-foreign',
  );
  assert.equal(
    foreign({
      kind: 'Pod',
      metadata: { name: 'stray', namespace: NS, annotations: { [D08_LAUNCH_ANNOTATION]: 'z' } },
    }).reason,
    'reserved-marker-foreign',
  );
  assert.equal(
    mutate((i) =>
      (find(i, 'Deployment', 'game-web').spec.template.spec.initContainers = [
        { name: 'i', env: [{ name: D08_WEB_ENV, value: 'v' }] },
      ]),
    ).reason,
    'reserved-marker-foreign',
  );
  // Disabled graph with a marker in a stray RS of an unrelated name refuses.
  const dis = layoutGraph({ selected: false });
  const stray = replicaSet('api');
  stray.metadata.name = 'unrelated-rs';
  stray.metadata.labels = { app: 'other' };
  stray.metadata.ownerReferences = [];
  stray.spec.template = { metadata: { annotations: { [D08_LAUNCH_ANNOTATION]: 'q' } } };
  dis.items.push(stray);
  assert.equal(layoutOf(dis).reason, 'reserved-marker-foreign');
});

test('layout: terminating pod or foreign endpoint is not ready; layout is read-only', () => {
  const inv = layoutGraph({ selected: true });
  const before = structuredClone(inv);
  find(inv, 'Pod', 'game-web-pod').metadata.deletionTimestamp = 't';
  const r = layoutOf(inv, NS_UID);
  assert.equal(r.roles.web.ready, false);
  const inv2 = layoutGraph({ selected: true });
  find(inv2, 'EndpointSlice', 'game-api-x').endpoints[0].targetRef.name = 'other';
  assert.equal(layoutOf(inv2).roles.api.ready, false);
  layoutOf(before);
  assert.deepEqual(before, layoutGraph({ selected: true }));
});

test('S2 hardening: wrong canonical container name is never patched or classified', () => {
  const inv = present();
  find(inv, 'Deployment', 'game-api').spec.template.spec.containers[0].name = 'main';
  assert.equal(classifyD08Inventory(OWNER, inv, null).reason, 'container-noncanonical');
  const dep = deployment('api');
  dep.spec.template.spec.containers[0].name = 'web';
  assert.equal(buildD08DisablePatch(dep).reason, 'container-noncanonical');
});
