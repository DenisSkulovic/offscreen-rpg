// D08-E1-11 T02: joined owner driver + renderer proof (H03 fail-closed matrix).
// Actual source with injected IO only. No cluster, kubectl, Tilt or Docker.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildD08DisablePatch,
  classifyD08Inventory,
  ensureD08DisabledZero,
} from '../src/application/d08-zero-barrier.mjs';
import { LAB_RESOURCES } from '../src/application/dev-status.mjs';
import {
  D08_API_ENV,
  D08_LAUNCH_ANNOTATION,
  D08_LAUNCH_ENV,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
  D08_WEB_ENV,
  encodeD08Handoff,
} from '../src/domain/d08-fixture.mjs';
import {
  environmentSessionRoot,
  parkSelectedEnvironment,
  readEnvironmentSession,
  writeEnvironmentSession,
} from '../src/domain/dev-environment-session.mjs';
import { writeRegistry } from '../src/domain/dev-worktree-registry.mjs';
import {
  renderDevSlotAppGraph,
  renderTiltDeploymentDocuments,
} from '../src/rendering/dev-slot-app-graph.mjs';

const clone = (v) => JSON.parse(JSON.stringify(v));
const LAUNCH = '11111111-1111-4111-8111-111111111111';
const NS_UID = '22222222-2222-4222-8222-222222222222';
const API_UID = '33333333-3333-4333-8333-333333333333';
const WEB_UID = '44444444-4444-4444-8444-444444444444';
const FOREIGN = '55555555-5555-4555-8555-555555555555';
const SHA = 'a'.repeat(64);
const PHASES = ['pending', 'active', 'park-incomplete', 'disabled'];

// ============================ A. park lifecycle matrix =======================
const PSLOT = 'dev-2';
const PNS = 'offscreen-dev-2';

function parkEnv() {
  const root = mkdtempSync(join(tmpdir(), 'd08-joint-'));
  const worktree = join(root, 'wt');
  const registryRoot = join(root, 'registry');
  mkdirSync(worktree, { recursive: true });
  mkdirSync(registryRoot, { recursive: true });
  const sessionRoot = environmentSessionRoot(registryRoot);
  mkdirSync(sessionRoot, { recursive: true });
  const owner = {
    slotId: PSLOT,
    worktreePath: worktree,
    cluster: 'kind-offscreen-dev',
    namespace: PNS,
    ports: { game: 13110, control: 13111, tilt: 13111, spare: 13112 },
    processIdentity: null,
    resourceUids: {},
    lease: null,
  };
  writeRegistry(registryRoot, {
    version: 2,
    nextSequence: 3,
    environmentsById: { [PSLOT]: owner },
    defaultEnvironmentByCheckout: { [worktree]: PSLOT },
  });
  return {
    worktree,
    sessionRoot,
    owner,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
const fx = (phase) => ({
  version: 1,
  launchId: LAUNCH,
  namespaceUid: NS_UID,
  handoffSha256: SHA,
  phase,
  roles: {
    api: { uid: API_UID, generation: 3 },
    web: { uid: WEB_UID, generation: 3 },
  },
});
function parkSession(e, phase, extra = {}) {
  return {
    pid: 99,
    processStartTicks: '5',
    forwardPid: null,
    forwardStartTicks: null,
    slotId: PSLOT,
    namespace: PNS,
    gamePort: 13110,
    tiltPort: 13111,
    startedAt: '2026-01-01T00:00:00.000Z',
    checkoutPath: e.worktree,
    parked: phase === 'disabled',
    released: phase === 'disabled',
    d08Fixture: fx(phase),
    ...extra,
  };
}
const STOPPED = { pidAlive: () => false, readStartTicks: () => null };
const LIVE = { pidAlive: () => true, readStartTicks: () => '5' };
const GOOD = () => ({ ok: true, state: 'disabled', roles: fx('x').roles });
const BARRIERS = {
  positive: [GOOD, true],
  failed: [() => ({ ok: false, reason: 'boom' }), false],
  'state enabled': [() => ({ ok: true, state: 'enabled' }), false],
  'no state': [() => ({ ok: true }), false],
  null: [() => null, false],
  throws: [
    () => {
      throw new Error('x');
    },
    false,
  ],
  missing: [undefined, false],
};

test('H03 park matrix: only a positive disabled barrier with a stopped process releases; everything else fails closed and retains selection', () => {
  for (const phase of PHASES) {
    for (const [bName, [d08Barrier, allowed]] of Object.entries(BARRIERS)) {
      for (const [pName, deps] of [
        ['stopped', STOPPED],
        ['live', LIVE],
      ]) {
        const e = parkEnv();
        try {
          const session = parkSession(e, phase);
          writeEnvironmentSession(e.sessionRoot, session);
          const signals = [];
          const order = [];
          const result = parkSelectedEnvironment({
            owner: e.owner,
            sessionRoot: e.sessionRoot,
            session,
            processDeps: deps,
            scaleRole: () => {},
            readDesiredReplicas: () =>
              Object.fromEntries(LAB_RESOURCES.map((r) => [r, 0])),
            portOccupied: () => false,
            signal: (pid, sig) => signals.push([pid, sig]),
            ...(d08Barrier
              ? {
                  d08Barrier: (a) => {
                    order.push('barrier');
                    return d08Barrier(a);
                  },
                }
              : {}),
            d08Cleanup: () => {
              order.push('cleanup');
              return true;
            },
          });
          const label = `${phase}/${bName}/${pName}`;
          const after = readEnvironmentSession(e.sessionRoot, PSLOT);
          // Selection and metadata identity is never rewritten or dropped.
          assert.ok(after.d08Fixture, `${label}: metadata retained`);
          for (const k of ['launchId', 'namespaceUid', 'handoffSha256']) {
            assert.equal(after.d08Fixture[k], fx(phase)[k], `${label}: ${k}`);
          }
          assert.deepEqual(
            after.d08Fixture.roles,
            fx(phase).roles,
            `${label}: role identity`,
          );
          if (allowed && pName === 'stopped') {
            assert.equal(
              result.ok,
              true,
              `${label}: ${JSON.stringify(result)}`,
            );
            assert.equal(after.d08Fixture.phase, 'disabled', label);
            assert.equal(after.released, true, label);
            assert.deepEqual(
              signals,
              [],
              `${label}: no signal to dead process`,
            );
          } else {
            // Live process: this driver never reports success (it signals the
            // exact owned process then re-observes; the identity stays live).
            assert.equal(result.ok, false, `${label}: must not park`);
            assert.notEqual(result.released, true, label);
            if (phase !== 'disabled') {
              assert.equal(after.released, false, `${label}: no release`);
            }
            assert.ok(!order.includes('cleanup'), `${label}: no cleanup`);
          }
        } finally {
          e.cleanup();
        }
      }
    }
  }
});

test('H03 park: a failed barrier persists park-incomplete and keeps lease/record bytes unreleased', () => {
  for (const phase of ['pending', 'active', 'park-incomplete', 'disabled']) {
    const e = parkEnv();
    try {
      const session = parkSession(e, phase, { released: false, parked: false });
      writeEnvironmentSession(e.sessionRoot, session);
      const r = parkSelectedEnvironment({
        owner: e.owner,
        sessionRoot: e.sessionRoot,
        session,
        processDeps: STOPPED,
        scaleRole: () => {},
        readDesiredReplicas: () =>
          Object.fromEntries(LAB_RESOURCES.map((x) => [x, 0])),
        portOccupied: () => false,
        signal: () => {},
        d08Barrier: () => ({ ok: false, reason: 'drift' }),
        d08Cleanup: () => assert.fail('no cleanup after failed barrier'),
      });
      assert.equal(r.ok, false, phase);
      assert.match(r.reason, /d08_barrier:drift/);
      const after = readEnvironmentSession(e.sessionRoot, PSLOT);
      assert.equal(after.parkIncomplete, true, phase);
      assert.equal(after.released, false, phase);
      assert.equal(after.parked, false, phase);
    } finally {
      e.cleanup();
    }
  }
});

// ============================ B. zero barrier matrix =========================
const SLOT = 'slot-a';
const NS = 'offscreen-dev-slot-a';
const OWNER = { slotId: SLOT, namespace: NS };
const BNS_UID = '00000000-0000-4000-8000-000000000001';
const UID = {
  api: '00000000-0000-4000-8000-0000000000a1',
  web: '00000000-0000-4000-8000-0000000000b1',
};
const SVC_UID = {
  api: '00000000-0000-4000-8000-0000000000a2',
  web: '00000000-0000-4000-8000-0000000000b2',
};
const APP = { api: 'game-api', web: 'game-web' };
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
  { enabled = false, generation = 3, replicas = 0 } = {},
) {
  const app = APP[role];
  const env = [{ name: 'KEEP_A', value: '1' }];
  if (enabled) {
    env.push(
      { name: D08_API_ENV, value: 'x' },
      { name: 'KEEP_B', value: '2' },
      { name: D08_LAUNCH_ENV, value: 'l' },
      { name: D08_PORT_ENV, value: '1' },
      { name: D08_NAMESPACE_ENV, value: NS },
      { name: D08_WEB_ENV, value: 'y' },
    );
  }
  return {
    kind: 'Deployment',
    metadata: meta(app, {
      uid: UID[role],
      generation,
      resourceVersion: '100',
    }),
    spec: {
      replicas,
      selector: { matchLabels: { app, 'offscreen.dev/slot': SLOT } },
      template: {
        metadata: {
          annotations: enabled
            ? { [D08_LAUNCH_ANNOTATION]: 'id', other: 'keep' }
            : { other: 'keep' },
        },
        spec: { containers: [{ name: 'main', image: 'img', env }] },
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
const slice = (role) => ({
  kind: 'EndpointSlice',
  metadata: {
    name: `${APP[role]}-x`,
    namespace: NS,
    labels: { 'kubernetes.io/service-name': APP[role] },
  },
  endpoints: [],
});
const strayPod = (role) => ({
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
        uid: BNS_UID,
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
  namespaceUid: BNS_UID,
  roles: {
    api: { uid: UID.api, generation: 3 },
    web: { uid: UID.web, generation: 3 },
  },
};
function applyPatch(doc, patch) {
  for (const op of patch) {
    const parts = op.path
      .split('/')
      .slice(1)
      .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
    const last = parts.pop();
    let cur = doc;
    for (const p of parts) cur = cur[p];
    if (op.op === 'test') assert.deepEqual(cur[last], op.value);
    else if (op.op === 'remove') {
      if (Array.isArray(cur)) cur.splice(Number(last), 1);
      else delete cur[last];
    } else assert.fail(`unexpected op ${op.op}`);
  }
}
function cluster(world, { failPatch = false, reenable = false } = {}) {
  const log = [];
  const c = {
    world,
    log,
    read() {
      log.push('read');
      return clone(c.world);
    },
    patch(_o, { name, patch }) {
      log.push(`patch:${name}`);
      if (failPatch) return { kind: 'unknown', reason: 'boom' };
      const dep = c.world.items.find(
        (o) => o.kind === 'Deployment' && o.metadata.name === name,
      );
      const next = clone(dep);
      applyPatch(next, patch);
      next.metadata.generation += 1;
      next.metadata.resourceVersion = String(
        Number(next.metadata.resourceVersion) + 1,
      );
      Object.assign(dep, next);
      dep.status.observedGeneration = next.metadata.generation;
      if (reenable) {
        dep.spec.template.spec.containers[0].env.push({
          name: D08_WEB_ENV,
          value: 'z',
        });
      }
      return { kind: 'patched', deployment: clone(next) };
    },
  };
  return c;
}
function runBarrier(c, over = {}) {
  let now = 0;
  return ensureD08DisabledZero({
    owner: OWNER,
    expected: EXPECTED,
    clock: () => now,
    deadlineMs: 2000,
    observeWriterStopped: () => true,
    observeOwner: () => true,
    read: (...a) => c.read(...a),
    patch: (...a) => c.patch(...a),
    wait: (ms) => {
      now += ms;
    },
    ...over,
  });
}
const patches = (c) => c.log.filter((x) => x.startsWith('patch'));

test('H03 barrier matrix: each retained state either converges to exact zero or fails closed with a static code', () => {
  const rows = {
    'both enabled -> disabled': {
      world: present({ api: { enabled: true }, web: { enabled: true } }),
      ok: true,
      patched: 2,
    },
    'already disabled -> no mutation': {
      world: present(),
      ok: true,
      patched: 0,
    },
    'api only enabled': {
      world: present({ api: { enabled: true } }),
      ok: true,
      patched: 1,
    },
    'stale expected role uid': {
      world: (() => {
        const w = present({ api: { enabled: true } });
        w.items[0].metadata.uid = FOREIGN;
        return w;
      })(),
      ok: false,
      patched: 0,
    },
    'foreign namespace uid': {
      world: (() => {
        const w = present({ api: { enabled: true } });
        w.namespace.metadata.uid = FOREIGN;
        return w;
      })(),
      ok: false,
      patched: 0,
    },
    'role Service missing': {
      world: (() => {
        const w = present({ api: { enabled: true } });
        w.items = w.items.filter(
          (o) => o.kind !== 'Service' || o.metadata.name !== 'game-web',
        );
        return w;
      })(),
      ok: false,
      patched: 0,
    },
    'enabled with nonzero replicas': {
      world: present({ api: { enabled: true, replicas: 1 } }),
      ok: false,
      patched: 0,
    },
    'residual pod': {
      world: present({ api: { enabled: true } }, [strayPod('api')]),
      ok: false,
      anyPatch: true,
    },
    'unknown read': {
      world: { kind: 'unknown', reason: 'timeout' },
      ok: false,
      patched: 0,
    },
    'patch refused': {
      world: present({ api: { enabled: true } }),
      opts: { failPatch: true },
      ok: false,
      patched: 1,
    },
    'template re-enabled after patch': {
      world: present({ api: { enabled: true } }),
      opts: { reenable: true },
      ok: false,
      anyPatch: true,
    },
  };
  for (const [label, row] of Object.entries(rows)) {
    const c = cluster(clone(row.world), row.opts);
    const r = runBarrier(c);
    assert.equal(r.ok, row.ok, `${label}: ${JSON.stringify(r)}`);
    if (row.patched !== undefined)
      assert.equal(patches(c).length, row.patched, label);
    if (row.ok) {
      assert.equal(r.state, 'disabled', label);
      assert.equal(r.namespaceUid, BNS_UID, label);
      for (const role of ['api', 'web']) {
        assert.equal(
          r.roles[role].uid,
          UID[role],
          `${label}: identity retained`,
        );
      }
    } else {
      assert.equal(r.state, undefined, `${label}: no state on failure`);
      assert.match(
        String(r.reason),
        /^[a-z][a-z0-9-]*$/,
        `${label}: static code`,
      );
    }
  }
});

test('H03 barrier gates: writer-stopped/owner gates must be exactly true, else no read or write', () => {
  for (const gate of ['observeWriterStopped', 'observeOwner']) {
    for (const val of [false, undefined, null, 1, 'true']) {
      const c = cluster(present({ api: { enabled: true } }));
      const r = runBarrier(c, { [gate]: () => val });
      assert.equal(r.ok, false, `${gate}=${String(val)}`);
      assert.deepEqual(patches(c), [], `${gate}=${String(val)}`);
    }
    // Gate lost at the instant of the write blocks the patch.
    const c = cluster(present({ api: { enabled: true } }));
    let n = 0;
    const r = runBarrier(c, { [gate]: () => ++n < 2 });
    assert.equal(r.ok, false, `${gate} lost`);
    assert.deepEqual(patches(c), [], `${gate} lost`);
  }
});

test('H03 classifier: enabled, partial and foreign-marker states are never quiescent disabled', () => {
  const enabled = classifyD08Inventory(
    OWNER,
    present({ api: { enabled: true } }),
    EXPECTED,
  );
  assert.notDeepEqual(
    { ok: enabled.ok, state: enabled.state },
    { ok: true, state: 'disabled' },
  );
  const disabled = classifyD08Inventory(OWNER, present(), EXPECTED);
  assert.equal(disabled.ok, true);
  assert.equal(disabled.state, 'disabled');
  const before = clone(present({ api: { enabled: true } }));
  const patch = buildD08DisablePatch(before.items[0]);
  assert.ok(patch.patch.every((o) => o.op === 'test' || o.op === 'remove'));
  assert.ok(
    patch.patch.every(
      (o) => o.op === 'test' || o.path.startsWith('/spec/template/'),
    ),
    'only template removals; never replicas, delete or force',
  );
});

// ============================ C. renderer matrix =============================
const RSLOT = 'dev-1';
const RNS = 'offscreen-dev-1';
const GAME_PORT = 3100;
const TILT_PORT = 14001;
const CHECKOUT = '/canonical/checkout';
const ALPHA = 'alpha-account-secret';
const BETA = 'beta-account-secret';
const RESERVED = [D08_API_ENV, D08_WEB_ENV, D08_NAMESPACE_ENV, D08_PORT_ENV];
const input = { schemaReady: true, ports: { game: GAME_PORT } };
const nsLabels = renderDevSlotAppGraph(RSLOT, input).documents.find(
  (d) => d.kind === 'Namespace',
).metadata.labels;
const handoffRecord = {
  version: 1,
  launchId: LAUNCH,
  slotId: RSLOT,
  namespace: RNS,
  namespaceUid: NS_UID,
  checkoutPath: CHECKOUT,
  gamePort: GAME_PORT,
  tiltPort: TILT_PORT,
  alphaAccountId: ALPHA,
  betaAccountId: BETA,
};
const hsha = createHash('sha256')
  .update(encodeD08Handoff(handoffRecord))
  .digest('hex');
function rig({ phase = 'active', fixtureOver = {}, sessionOver = {} } = {}) {
  const owner = {
    slotId: RSLOT,
    worktreePath: CHECKOUT,
    cluster: 'kind-offscreen-dev',
    namespace: RNS,
    ports: { game: GAME_PORT, control: 3101, tilt: TILT_PORT, spare: 3102 },
    processIdentity: null,
    resourceUids: { namespace: NS_UID },
    lease: null,
  };
  const session = {
    slotId: RSLOT,
    namespace: RNS,
    checkoutPath: CHECKOUT,
    gamePort: GAME_PORT,
    tiltPort: TILT_PORT,
    pid: 40,
    processStartTicks: '100',
    startedAt: '2026-11-29T00:00:00.000Z',
    parked: false,
    released: false,
    d08Fixture: {
      version: 1,
      launchId: LAUNCH,
      namespaceUid: NS_UID,
      handoffSha256: hsha,
      phase,
      roles: {
        api: { uid: API_UID, generation: 1 },
        web: { uid: WEB_UID, generation: 1 },
      },
      ...fixtureOver,
    },
    ...sessionOver,
  };
  return { owner, session };
}
function ioFor(r, over = {}) {
  let clock = 0;
  return {
    registryRoot: '/injected/registry',
    readOwner: () => r.owner,
    readSession: () => ({ state: 'present', session: r.session }),
    readNamespace: () => ({
      name: RNS,
      uid: NS_UID,
      labels: nsLabels,
      deleting: false,
    }),
    readHandoff: () => handoffRecord,
    observeProcess: () => ({ state: 'owned' }),
    cwd: () => `${CHECKOUT}/sub`,
    now: () => clock,
    wait: (ms) => {
      clock += ms;
    },
    ...over,
  };
}
const tiltEnv = (extra = {}) => ({
  OFFSCREEN_DEV_SLOT: RSLOT,
  OFFSCREEN_DEV_NAMESPACE: RNS,
  OFFSCREEN_DEV_GAME_PORT: String(GAME_PORT),
  ...extra,
});
const ordinaryDeployments = renderDevSlotAppGraph(
  RSLOT,
  input,
).documents.filter((d) => d.kind === 'Deployment');
const refuses = (fn, label) =>
  assert.throws(
    fn,
    (e) => ['d08-render', 'corrupt-session'].includes(e.code),
    label,
  );

test('H03 renderer matrix: enabled only for (pending|active) same-launch unparked owned state; all else refuses or stays ordinary', () => {
  const marker = tiltEnv({ [D08_LAUNCH_ENV]: LAUNCH });
  const procStates = ['owned', 'reused', 'dead', 'unknown', undefined];
  for (const phase of PHASES) {
    for (const sessionState of [
      'present-unparked',
      'parked',
      'released',
      'missing',
      'unreadable',
    ]) {
      for (const proc of procStates) {
        const sessionOver =
          sessionState === 'parked'
            ? { parked: true }
            : sessionState === 'released'
              ? { released: true }
              : {};
        const r = rig({ phase, sessionOver });
        const io = ioFor(r, {
          observeProcess: () => (proc ? { state: proc } : undefined),
          ...(sessionState === 'missing'
            ? { readSession: () => ({ state: 'missing' }) }
            : sessionState === 'unreadable'
              ? { readSession: () => ({ state: 'unknown' }) }
              : {}),
        });
        const label = `${phase}/${sessionState}/${proc}`;
        const shouldEnable =
          (phase === 'pending' || phase === 'active') &&
          sessionState === 'present-unparked' &&
          proc === 'owned';
        if (shouldEnable) {
          const out = renderTiltDeploymentDocuments(marker, io);
          const api = out.find((d) => d.metadata.name === 'game-api');
          assert.equal(
            api.spec.template.metadata.annotations[D08_LAUNCH_ANNOTATION],
            LAUNCH,
            label,
          );
        } else {
          refuses(() => renderTiltDeploymentDocuments(marker, io), label);
        }
      }
    }
  }
});

test('H03 renderer: no marker is ordinary for absent/disabled, retained enabled/pending/park-incomplete never silently renders ordinary', () => {
  const missing = ioFor(rig(), { readSession: () => ({ state: 'missing' }) });
  assert.deepEqual(
    renderTiltDeploymentDocuments(tiltEnv(), missing),
    ordinaryDeployments,
  );
  assert.deepEqual(
    renderTiltDeploymentDocuments(tiltEnv(), ioFor(rig({ phase: 'disabled' }))),
    ordinaryDeployments,
  );
  for (const phase of ['pending', 'active', 'park-incomplete']) {
    refuses(
      () => renderTiltDeploymentDocuments(tiltEnv(), ioFor(rig({ phase }))),
      phase,
    );
  }
  // Ambient reserved variables alone never enable, with or without a marker.
  for (const name of RESERVED) {
    refuses(
      () =>
        renderTiltDeploymentDocuments(tiltEnv({ [name]: '{"x":1}' }), missing),
      name,
    );
    refuses(
      () =>
        renderTiltDeploymentDocuments(
          tiltEnv({ [D08_LAUNCH_ENV]: LAUNCH, [name]: 'x' }),
          ioFor(rig()),
        ),
      `${name}+marker`,
    );
  }
});

test('H03 renderer: drift between admission and recheck, foreign launch, hash and uid mismatch refuse', () => {
  const marker = tiltEnv({ [D08_LAUNCH_ENV]: LAUNCH });
  const mutated = {
    'foreign launch': tiltEnv({ [D08_LAUNCH_ENV]: FOREIGN }),
    'malformed marker': tiltEnv({ [D08_LAUNCH_ENV]: 'nope' }),
  };
  for (const [l, e] of Object.entries(mutated)) {
    refuses(() => renderTiltDeploymentDocuments(e, ioFor(rig())), l);
  }
  refuses(
    () =>
      renderTiltDeploymentDocuments(
        marker,
        ioFor(rig({ fixtureOver: { handoffSha256: 'b'.repeat(64) } })),
      ),
    'hash mismatch',
  );
  refuses(
    () =>
      renderTiltDeploymentDocuments(
        marker,
        ioFor(rig({ fixtureOver: { namespaceUid: FOREIGN } })),
      ),
    'ns uid mismatch',
  );
  // Session flips to parked between first admission and pre-output recheck.
  const r = rig();
  let reads = 0;
  refuses(
    () =>
      renderTiltDeploymentDocuments(
        marker,
        ioFor(r, {
          readSession: () => {
            reads += 1;
            return {
              state: 'present',
              session: reads >= 2 ? { ...r.session, parked: true } : r.session,
            };
          },
        }),
      ),
    'drift',
  );
});

test('no new role, Service, pool or secret: enabled delta is exactly the reserved env and launch annotation', () => {
  const out = renderTiltDeploymentDocuments(
    tiltEnv({ [D08_LAUNCH_ENV]: LAUNCH }),
    ioFor(rig()),
  );
  assert.deepEqual(
    out.map((d) => `${d.kind}/${d.metadata.name}`),
    ordinaryDeployments.map((d) => `${d.kind}/${d.metadata.name}`),
    'same role set',
  );
  assert.ok(
    out.every((d) => d.kind === 'Deployment'),
    'no Service/Secret/other kind',
  );
  const strip = (dep) => {
    const c = clone(dep);
    const cs = c.spec.template.spec.containers;
    for (const ct of cs) {
      ct.env = (ct.env ?? []).filter((e) => !RESERVED.includes(e.name));
    }
    const a = c.spec.template.metadata.annotations;
    if (a) {
      delete a[D08_LAUNCH_ANNOTATION];
      if (!Object.keys(a).length) delete c.spec.template.metadata.annotations;
    }
    return c;
  };
  for (let i = 0; i < out.length; i += 1) {
    assert.deepEqual(
      strip(out[i]),
      ordinaryDeployments[i],
      out[i].metadata.name,
    );
    const ordinary = ordinaryDeployments[i];
    // No new containers, ports, volumes, envFrom/secretKeyRef or pool setting.
    assert.equal(
      out[i].spec.template.spec.containers.length,
      ordinary.spec.template.spec.containers.length,
    );
    assert.equal(
      JSON.stringify(out[i].spec.template.spec.volumes ?? null),
      JSON.stringify(ordinary.spec.template.spec.volumes ?? null),
    );
    const added = clone(out[i]).spec.template.spec.containers.flatMap((c) =>
      (c.env ?? []).filter((e) => RESERVED.includes(e.name)),
    );
    for (const e of added) {
      if (e.valueFrom !== undefined) {
        // The only reference is the downward-API namespace; never a secret/configmap.
        assert.equal(e.name, D08_NAMESPACE_ENV);
        assert.deepEqual(Object.keys(e.valueFrom), ['fieldRef']);
        assert.equal(e.valueFrom.fieldRef.fieldPath, 'metadata.namespace');
      }
    }
    const refs = (d) =>
      (
        JSON.stringify(d).match(
          /secretKeyRef|configMapKeyRef|envFrom|secretRef/g,
        ) ?? []
      ).length;
    assert.equal(refs(out[i]), refs(ordinary), 'no added secret reference');
  }
  // Only API/web carry any delta; optional/other roles are byte-identical.
  for (let i = 0; i < out.length; i += 1) {
    const n = out[i].metadata.name;
    if (n !== 'game-api' && n !== 'game-web') {
      assert.deepEqual(out[i], ordinaryDeployments[i], `${n} unchanged`);
    }
  }
  // Web never receives the account identities.
  const web = out.find((d) => d.metadata.name === 'game-web');
  assert.equal(JSON.stringify(web).includes(ALPHA), false);
  assert.equal(JSON.stringify(web).includes(BETA), false);
});
