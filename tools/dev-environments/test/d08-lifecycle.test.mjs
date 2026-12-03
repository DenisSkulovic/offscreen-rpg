import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { LAB_RESOURCES } from '../src/application/dev-status.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  environmentSessionPath,
  environmentSessionRoot,
  parkSelectedEnvironment,
  readEnvironmentSession,
  writeEnvironmentSession,
} from '../src/domain/dev-environment-session.mjs';
import { runDevSelectedStatusCli } from '../src/cli/dev-tilt.mjs';
import {
  d08OwnerObserver,
  runScopedDevTiltLaunchForTests,
} from '../src/application/dev-lifecycle.mjs';
import {
  D08_API_ENV,
  D08_LAUNCH_ANNOTATION,
  D08_LAUNCH_ENV,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
  D08_WEB_ENV,
} from '../src/domain/d08-fixture.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { inspectD08Layout, readD08Inventory } from '../src/application/d08-zero-barrier.mjs';
import { writeRegistry } from '../src/domain/dev-worktree-registry.mjs';

const LAUNCH = '11111111-1111-4111-8111-111111111111';
const NS_UID = '22222222-2222-4222-8222-222222222222';
const API_UID = '33333333-3333-4333-8333-333333333333';
const WEB_UID = '44444444-4444-4444-8444-444444444444';
const SHA = 'a'.repeat(64);
const SLOT = 'dev-2';

function ownerFor(worktree) {
  return {
    slotId: SLOT,
    worktreePath: worktree,
    cluster: 'kind-offscreen-dev',
    namespace: 'offscreen-dev-2',
    ports: { game: 13110, control: 13111, tilt: 13111, spare: 13112 },
    processIdentity: null,
    resourceUids: {},
    lease: null,
  };
}

function fixture(phase) {
  return {
    version: 1,
    launchId: LAUNCH,
    namespaceUid: NS_UID,
    handoffSha256: SHA,
    phase,
    roles: {
      api: { uid: API_UID, generation: 3 },
      web: { uid: WEB_UID, generation: 3 },
    },
  };
}

function sessionFor(worktree, extra = {}) {
  return {
    pid: 99,
    processStartTicks: '5',
    forwardPid: null,
    forwardStartTicks: null,
    slotId: SLOT,
    namespace: 'offscreen-dev-2',
    gamePort: 13110,
    tiltPort: 13111,
    startedAt: '2026-01-01T00:00:00.000Z',
    checkoutPath: worktree,
    parked: true,
    released: true,
    ...extra,
  };
}

function env(label) {
  const root = mkdtempSync(join(tmpdir(), `d08-life-${label}-`));
  const worktree = join(root, 'wt');
  const registryRoot = join(root, 'registry');
  mkdirSync(worktree, { recursive: true });
  mkdirSync(registryRoot, { recursive: true });
  const sessionRoot = environmentSessionRoot(registryRoot);
  mkdirSync(sessionRoot, { recursive: true });
  const owner = ownerFor(worktree);
  writeRegistry(registryRoot, {
    version: 2,
    nextSequence: 3,
    environmentsById: { [SLOT]: owner },
    defaultEnvironmentByCheckout: { [worktree]: SLOT },
  });
  return {
    root,
    worktree,
    registryRoot,
    sessionRoot,
    owner,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

// Dead recorded process: ticks differ so identity is "reused" -> stopped.
const stopped = { pidAlive: () => true, readStartTicks: () => '11' };

function parkInput(e, session, extra = {}) {
  return {
    owner: e.owner,
    sessionRoot: e.sessionRoot,
    session,
    processDeps: stopped,
    scaleRole: () => {},
    readDesiredReplicas: () =>
      Object.fromEntries(LAB_RESOURCES.map((r) => [r, 0])),
    portOccupied: () => false,
    signal: () => assert.fail('no signal expected'),
    ...extra,
  };
}

// ---- (2) park barrier -------------------------------------------------------

test('park: barrier runs before already-parked success; success only on positive barrier', () => {
  const e = env('park-early');
  try {
    const session = sessionFor(e.worktree, { d08Fixture: fixture('disabled') });
    writeEnvironmentSession(e.sessionRoot, session);
    const calls = [];
    const result = parkSelectedEnvironment(
      parkInput(e, session, {
        d08Barrier: () => {
          calls.push('barrier');
          return { ok: true, state: 'disabled', roles: fixture('disabled').roles };
        },
      }),
    );
    assert.equal(result.ok, true);
    assert.deepEqual(calls, ['barrier']);
  } finally {
    e.cleanup();
  }
});

test('park: barrier failure keeps park-incomplete, partial receipt, no release', () => {
  const e = env('park-fail');
  try {
    const session = sessionFor(e.worktree, { d08Fixture: fixture('disabled') });
    writeEnvironmentSession(e.sessionRoot, session);
    const partial = { namespaceUid: NS_UID, roles: { api: { uid: API_UID } } };
    const result = parkSelectedEnvironment(
      parkInput(e, session, {
        d08Barrier: () => ({ ok: false, reason: 'boom', partial }),
      }),
    );
    assert.equal(result.ok, false);
    assert.equal(result.released, false);
    assert.match(result.reason, /d08_barrier:boom/);
    assert.deepEqual(result.partial, partial);
    const after = readEnvironmentSession(e.sessionRoot, SLOT);
    assert.equal(after.parkIncomplete, true);
    assert.equal(after.released, false);
    assert.equal(after.parked, false);
  } finally {
    e.cleanup();
  }
});

test('park: barrier throwing or returning enabled/ambiguous state never parks', () => {
  const e = env('park-ambig');
  try {
    const session = sessionFor(e.worktree, { d08Fixture: fixture('disabled') });
    for (const d08Barrier of [
      () => {
        throw new Error('x');
      },
      () => ({ ok: true, state: 'enabled' }),
      () => ({ ok: true }),
      () => null,
    ]) {
      writeEnvironmentSession(e.sessionRoot, session);
      const result = parkSelectedEnvironment(parkInput(e, session, { d08Barrier }));
      assert.equal(result.ok, false);
      assert.equal(result.released, false);
    }
  } finally {
    e.cleanup();
  }
});

test('park: D08 metadata without a barrier is d08_barrier_missing', () => {
  const e = env('park-missing');
  try {
    const session = sessionFor(e.worktree, { d08Fixture: fixture('disabled') });
    writeEnvironmentSession(e.sessionRoot, session);
    const result = parkSelectedEnvironment(parkInput(e, session));
    assert.equal(result.ok, false);
    assert.equal(result.released ?? false, false);
    assert.match(JSON.stringify(result), /d08_barrier_missing/);
  } finally {
    e.cleanup();
  }
});

test('park: non-disabled retained fixture with live-stopped process releases only after barrier then cleanup', () => {
  const e = env('park-release');
  try {
    const session = sessionFor(e.worktree, {
      parked: false,
      released: false,
      d08Fixture: fixture('active'),
    });
    writeEnvironmentSession(e.sessionRoot, session);
    const order = [];
    const result = parkSelectedEnvironment(
      parkInput(e, session, {
        processDeps: { pidAlive: () => false, readStartTicks: () => null },
        d08Barrier: () => {
          order.push('barrier');
          const after = readEnvironmentSession(e.sessionRoot, SLOT);
          assert.equal(after.released, false);
          return { ok: true, state: 'disabled', roles: fixture('disabled').roles };
        },
        d08Cleanup: () => {
          order.push('cleanup');
          const after = readEnvironmentSession(e.sessionRoot, SLOT);
          assert.equal(after.released, true);
          assert.equal(after.d08Fixture.phase, 'disabled');
          return true;
        },
      }),
    );
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(order, ['barrier', 'cleanup']);
    assert.equal(result.d08HandoffRemoved, true);
  } finally {
    e.cleanup();
  }
});

// ---- (3)/(4) launch admission and handoff -----------------------------------

function fakeChild() {
  const child = new EventEmitter();
  child.pid = 42001;
  return child;
}
const sixReady = () => Object.fromEntries(LAB_RESOURCES.map((r) => [r, true]));

function launch(e, overrides = {}) {
  const lines = [];
  const state = { spawned: 0, reconciled: 0, reconcileArgs: null, kubectl: [] };
  const p = runScopedDevTiltLaunchForTests({
    worktree: e.worktree,
    registryRoot: e.registryRoot,
    owner: e.owner,
    allocateDevWorktreeOwner: () => e.owner,
    fingerprintDevImageContext: () => ({ ok: true, fingerprint: 'ab'.repeat(32) }),
    collectDefaultProbes: async () => ({ memAvailableKib: 8_000_000 }),
    runStackPreflight: () => ({ ok: true, refusals: [] }),
    commandOnPath: () => true,
    assertHelmAvailable: async () => {},
    probeLoopbackPortOccupied: async () => false,
    portOccupied: () => false,
    spawnFn: () => {
      state.spawned += 1;
      return fakeChild();
    },
    reconcileDevSlot: async (args) => {
      state.reconciled += 1;
      state.reconcileArgs = args;
      return { ok: true, readyForWorkloads: true, workloadsTouched: false, record: e.owner };
    },
    d08FixtureSelection: { version: 1, slotId: SLOT, alphaAccountId: 'alpha', betaAccountId: 'beta' },
    d08Run: (args) => {
      state.kubectl.push(args);
      return { status: 1, stdout: '', stderr: 'no cluster' };
    },
    d08Clock: () => 0,
    d08Wait: () => {},
    startupWindowMs: 0,
    startupPollMs: 1,
    sleep: async () => {},
    pidAlive: () => true,
    readStartTicks: () => '11',
    collectStartupReadiness: async () => sixReady(),
    log: (l) => lines.push(l),
    exitAfterSession: true,
    exit: (c) => lines.push(`exit:${c}`),
    ...overrides,
  });
  return { p, lines, state };
}

test('launch admission: optional role selected, retained non-parked record, pending spawn refuse before reconcile/spawn', async () => {
  const session0 = (e) => sessionFor(e.worktree);
  const cases = {
    'optional-role-selected': { deps: { agentWorkerSelection: {} } },
    'retained-active-api': {
      owner: { apiFoundation: { phase: 'active' } },
    },
    'pending-spawn': {
      session: (e) =>
        sessionFor(e.worktree, {
          pendingSpawn: {
            format: 1,
            attemptId: LAUNCH,
            kind: 'tilt',
            scope: {
              slotId: SLOT,
              namespace: 'offscreen-dev-2',
              cluster: 'kind-offscreen-dev',
              checkoutPath: session0(e).checkoutPath,
              gamePort: 13110,
              tiltPort: 13111,
            },
            startedAt: '2026-01-01T00:00:00.000Z',
            prior: 'existing',
            child: null,
          },
        }),
    },
  };
  for (const [name, c] of Object.entries(cases)) {
    const e = env(`adm-${name}`);
    try {
      if (c.owner) {
        e.owner = { ...e.owner, ...c.owner };
      }
      if (c.session) writeEnvironmentSession(e.sessionRoot, c.session(e));
      const l = launch(e, c.deps ?? {});
      await l.p;
      assert.equal(l.state.spawned, 0, name);
      assert.equal(l.state.reconciled, 0, name);
      assert.ok(l.lines.includes('exit:1'), `${name}: ${l.lines.join('|')}`);
    } finally {
      e.cleanup();
    }
  }
});

test('launch admission: unresolved (non-disabled) or corrupt fixture refuses', async () => {
  for (const [name, session, raw] of [
    ['unresolved', (e) => sessionFor(e.worktree, { d08Fixture: fixture('park-incomplete') })],
    ['corrupt', (e) => sessionFor(e.worktree, { d08Fixture: { version: 9 } }), true],
  ]) {
    const e = env(`adm-fx-${name}`);
    try {
      if (raw) {
        mkdirSync(e.sessionRoot, { recursive: true });
        writeFileSync(
          environmentSessionPath(e.sessionRoot, SLOT),
          JSON.stringify(session(e)),
        );
      } else {
        writeEnvironmentSession(e.sessionRoot, session(e));
      }
      const l = launch(e);
      await l.p;
      assert.equal(l.state.spawned, 0, name);
      assert.equal(l.state.reconciled, 0, name);
      assert.ok(l.lines.includes('exit:1'), name);
    } finally {
      e.cleanup();
    }
  }
});

test('launch: unreadable inventory (unknown) is never absence; no reconcile, no spawn', async () => {
  const e = env('inv-unknown');
  try {
    const l = launch(e);
    await l.p;
    assert.equal(l.state.reconciled, 0);
    assert.equal(l.state.spawned, 0);
    assert.ok(l.state.kubectl.length > 0);
    assert.ok(
      l.state.kubectl.every((a) => !a.includes('patch') && !a.includes('delete')),
    );
  } finally {
    e.cleanup();
  }
});


/** Raw owned graph for status: zero (disabled) chain, or desired-one selected chain. */
function rawStatusGraph({ selected = false, dropApiLaunch = false } = {}) {
  const items = [];
  for (const role of ['api', 'web']) {
    const app = APPS[role];
    const dep = deployment(role, { replicas: selected ? 1 : 0 });
    const rsUid = `00000000-0000-4000-8000-0000000000c${role === 'api' ? 1 : 2}`;
    const podUid = `00000000-0000-4000-8000-0000000000${role === 'api' ? 'a' : 'b'}3`;
    const sv = svc(role);
    const sl = slice(role);
    if (selected) {
      const c = dep.spec.template.spec.containers[0];
      if (!(dropApiLaunch && role === 'api')) dep.spec.template.metadata.annotations[D08_LAUNCH_ANNOTATION] = 'launch-1';
      if (role === 'api') c.env.push({ name: D08_API_ENV, value: 'x' }, { name: D08_NAMESPACE_ENV, value: NS }, { name: D08_PORT_ENV, value: '1' });
      else c.env.push({ name: D08_WEB_ENV, value: 'y' });
      dep.status = { observedGeneration: 3, replicas: 1, updatedReplicas: 1, readyReplicas: 1, availableReplicas: 1 };
    }
    const rs = {
      kind: 'ReplicaSet',
      metadata: { name: `${app}-rs`, namespace: NS, uid: rsUid, generation: 1, labels: lbl(app), ownerReferences: [{ kind: 'Deployment', name: app, uid: UIDS[role], controller: true }] },
      spec: { replicas: selected ? 1 : 0 },
      status: { observedGeneration: 1, ...(selected ? { replicas: 1 } : {}) },
    };
    items.push(dep, sv, rs, sl);
    if (selected) {
      items.push({
        kind: 'Pod',
        metadata: { name: `${app}-pod`, namespace: NS, uid: podUid, labels: lbl(app), ownerReferences: [{ kind: 'ReplicaSet', name: `${app}-rs`, uid: rsUid, controller: true }] },
        spec: { containers: [{ name: role }] },
        status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }] },
      });
      sl.endpoints = [{ conditions: { ready: true }, targetRef: { kind: 'Pod', name: `${app}-pod` } }];
    }
  }
  return {
    kind: 'present',
    namespace: { kind: 'Namespace', metadata: { name: NS, uid: NS_UID, labels: { 'offscreen.dev/slot': SLOT } } },
    items,
  };
}
const rawStatusInventory = (session) =>
  rawStatusGraph({ selected: session?.d08Fixture?.phase === 'active' });

// ---- (6) status CLI ---------------------------------------------------------

function statusFor(e, session, options = {}) {
  const lines = [];
  const code = runDevSelectedStatusCli(
    { record: e.owner },
    {
      registryRoot: e.registryRoot,
      readSession: () => session,
      processDeps: { pidAlive: () => true, readStartTicks: () => '5' },
      run: () => ({ status: 1, stdout: '' }),
      readD08Inventory: () => rawStatusInventory(session),
      print: () => {},
      log: (l) => lines.push(l),
      ...options,
    },
  );
  return { code, lines };
}

test('status CLI: pending, park-incomplete and invalid D08 metadata are not ready', () => {
  const e = env('status-nr');
  try {
    for (const fx of [fixture('pending'), fixture('park-incomplete'), { version: 7 }]) {
      const r = statusFor(
        e,
        sessionFor(e.worktree, { parked: false, released: false, d08Fixture: fx }),
        { readD08Handoff: () => assert.fail('must not read handoff'), observeD08Ready: () => assert.fail('must not observe') },
      );
      assert.equal(r.code, 2);
      assert.ok(r.lines.some((l) => /Status not ready/.test(l)), r.lines.join('|'));
    }
  } finally {
    e.cleanup();
  }
});

test('status CLI: active needs exact observation; unobserved or failed active is not ready', () => {
  const e = env('status-active');
  try {
    const session = sessionFor(e.worktree, {
      parked: false,
      released: false,
      d08Fixture: fixture('active'),
    });
    const bad = statusFor(e, session, {
      readD08Handoff: () => ({}),
      observeD08Ready: () => ({ ok: false, reason: 'fence-drift' }),
    });
    assert.equal(bad.code, 2);
    assert.ok(bad.lines.some((l) => /fence-drift/.test(l)));
    const unreadable = statusFor(e, session, {
      readD08Handoff: () => {
        throw new Error('x');
      },
      observeD08Ready: () => assert.fail('no observe without handoff'),
    });
    assert.equal(unreadable.code, 2);
    let observed = 0;
    const good = statusFor(e, session, {
      readD08Handoff: () => ({}),
      observeD08Ready: () => {
        observed += 1;
        return { ok: true };
      },
    });
    assert.equal(observed, 1);
    assert.ok(!good.lines.some((l) => /D08/.test(l)), good.lines.join('|'));
  } finally {
    e.cleanup();
  }
});


test('status CLI raw graph: partial, selected-residue and parked-with-selected are not ready; active selected continues', () => {
  const e = env('status-raw');
  try {
    const active = sessionFor(e.worktree, { parked: false, released: false, d08Fixture: fixture('active') });
    const noObserve = { readD08Handoff: () => ({}), observeD08Ready: () => assert.fail('must not observe') };
    // partial: api launch annotation missing on a selected graph
    const partial = statusFor(e, active, { ...noObserve, readD08Inventory: () => rawStatusGraph({ selected: true, dropApiLaunch: true }) });
    assert.equal(partial.code, 2);
    assert.ok(partial.lines.some((l) => /D08 layout/.test(l)), partial.lines.join('|'));
    // selected residue with no D08 metadata (ordinary session)
    const ordinary = sessionFor(e.worktree, { parked: false, released: false });
    const orphan = statusFor(e, ordinary, { ...noObserve, readD08Inventory: () => rawStatusGraph({ selected: true }) });
    assert.equal(orphan.code, 2);
    assert.ok(orphan.lines.some((l) => /residue without active metadata/.test(l)), orphan.lines.join('|'));
    // disabled metadata (parked) over a selected graph: not zero, not ready
    const parked = sessionFor(e.worktree, { stopped: true, d08Fixture: fixture('disabled') });
    const bad = statusFor(e, parked, { ...noObserve, readD08Inventory: () => rawStatusGraph({ selected: true }) });
    assert.equal(bad.code, 2);
    // parked disabled over the true zero graph continues; active over selected graph continues to S4a
    const gone = { pidAlive: () => false, readStartTicks: () => null };
    const ok = statusFor(e, parked, { ...noObserve, processDeps: gone });
    assert.notEqual(ok.code, 2, ok.lines.join('|'));
    let observed = 0;
    const good = statusFor(e, active, { readD08Handoff: () => ({}), observeD08Ready: () => (observed += 1, { ok: true }) });
    assert.equal(observed, 1);
    assert.notEqual(good.code, 2, good.lines.join('|'));
  } finally {
    e.cleanup();
  }
});

// ---- (A) d08OwnerObserver ---------------------------------------------------

const psf = (w, x = {}) =>
  sessionFor(w, { stopped: true, parkIncomplete: false, ...x });

function observerArgs(e, over = {}) {
  return {
    registryRoot: e.registryRoot,
    slotLock: { isHeld: () => true },
    ownerRecord: e.owner,
    session: psf(e.worktree, { d08Fixture: fixture('disabled') }),
    processDeps: stopped,
    ...over,
  };
}
function setRegistryOwner(e, patch) {
  writeRegistry(e.registryRoot, {
    version: 2,
    nextSequence: 3,
    environmentsById: patch === null ? {} : { [SLOT]: { ...e.owner, ...patch } },
    defaultEnvironmentByCheckout: { [e.worktree]: SLOT },
  });
}

test('d08OwnerObserver: true for held lock, matching fresh owner, session and fixture', () => {
  const e = env('obs-true');
  try {
    assert.equal(d08OwnerObserver(observerArgs(e))(), true);
    assert.equal(d08OwnerObserver(observerArgs(e, { session: null }))(), true);
  } finally {
    e.cleanup();
  }
});

const OBSERVER_FALSE = {
  'lock not held': [(e) => ({ slotLock: { isHeld: () => false } })],
  'lock missing': [() => ({ slotLock: null })],
  'registryRoot missing': [() => ({ registryRoot: undefined })],
  'owner missing from registry': [(e) => (setRegistryOwner(e, null), {})],
  'worktree mismatch': [(e) => (setRegistryOwner(e, { worktreePath: join(e.root, 'other') }), {})],
  'namespace mismatch': [(e) => (setRegistryOwner(e, { namespace: 'offscreen-dev-9' }), {})],
  'game port mismatch': [(e) => (setRegistryOwner(e, { ports: { ...e.owner.ports, game: 13999 } }), {})],
  'tilt port mismatch': [(e) => (setRegistryOwner(e, { ports: { ...e.owner.ports, tilt: 13998 } }), {})],
  'namespace UID mismatch': [(e) => (setRegistryOwner(e, { resourceUids: { namespace: NS_UID } }), {})],
  'lease mismatch': [(e) => (setRegistryOwner(e, { lease: { pid: 1, startTimeJiffies: 1 } }), {})],
  'processIdentity mismatch': [(e) => (setRegistryOwner(e, { processIdentity: { pid: 1, startTimeJiffies: 1 } }), {})],
  'session slot mismatch': [(e) => ({ session: psf(e.worktree, { slotId: 'dev-9', d08Fixture: fixture('disabled') }) })],
  'session checkout mismatch': [(e) => ({ session: psf(join(e.root, 'x'), { d08Fixture: fixture('disabled') }) })],
  'session port mismatch': [(e) => ({ session: psf(e.worktree, { gamePort: 13888, d08Fixture: fixture('disabled') }) })],
  'fixture namespace UID mismatch': [
    (e) => (
      setRegistryOwner(e, { resourceUids: { namespace: '55555555-5555-4555-8555-555555555555' } }),
      {
        ownerRecord: { ...e.owner, resourceUids: { namespace: '55555555-5555-4555-8555-555555555555' } },
      }
    ),
  ],
  'ownership conflict': [(e) => ({ session: psf(e.worktree, { namespace: 'offscreen-dev-9' }) })],
  'ownership unknown (pending spawn)': [
    (e) => ({
      session: psf(e.worktree, {
        pendingSpawn: { format: 1, attemptId: LAUNCH, kind: 'tilt', child: null },
      }),
    }),
  ],
  'thrown exception': [() => ({ processDeps: { pidAlive: () => { throw new Error('x'); }, readStartTicks: () => { throw new Error('x'); } } })],
};
for (const [name, [build]] of Object.entries(OBSERVER_FALSE)) {
  test(`d08OwnerObserver: false on ${name}`, () => {
    const e = env('obs-false');
    try {
      const over = build(e);
      assert.equal(d08OwnerObserver(observerArgs(e, over))(), false);
    } finally {
      e.cleanup();
    }
  });
}

// ---- fake kubectl cluster (injected d08Run only) ----------------------------

const NS = 'offscreen-dev-2';
const UIDS = { api: API_UID, web: WEB_UID };
const APPS = { api: 'game-api', web: 'game-web' };
const clone = (v) => structuredClone(v);
const lbl = (app) => ({
  app,
  'offscreen.dev/slot': SLOT,
  'offscreen.dev/owner': 'offscreen-dev',
  'offscreen.rpg/profile': 'dev-slot',
});
function deployment(role, { enabled = false, generation = 3, replicas = 0 } = {}) {
  const app = APPS[role];
  const envv = [{ name: 'KEEP_A', value: '1' }];
  if (enabled)
    envv.push(
      { name: D08_API_ENV, value: 'x' },
      { name: D08_LAUNCH_ENV, value: 'l' },
      { name: D08_PORT_ENV, value: '1' },
      { name: D08_NAMESPACE_ENV, value: NS },
      { name: D08_WEB_ENV, value: 'y' },
    );
  return {
    kind: 'Deployment',
    metadata: {
      name: app,
      namespace: NS,
      labels: lbl(app),
      uid: UIDS[role],
      generation,
      resourceVersion: '100',
    },
    spec: {
      replicas,
      selector: { matchLabels: { app, 'offscreen.dev/slot': SLOT } },
      template: {
        metadata: {
          annotations: enabled ? { [D08_LAUNCH_ANNOTATION]: 'id', other: 'keep' } : { other: 'keep' },
        },
        spec: { containers: [{ name: role, image: 'img', env: envv }] },
      },
    },
    status: { observedGeneration: generation },
  };
}
const svc = (role) => ({
  kind: 'Service',
  metadata: {
    name: APPS[role],
    namespace: NS,
    labels: lbl(APPS[role]),
    uid: role === 'api' ? '00000000-0000-4000-8000-0000000000a2' : '00000000-0000-4000-8000-0000000000b2',
  },
  spec: { selector: { app: APPS[role], 'offscreen.dev/slot': SLOT } },
});
const slice = (role) => ({
  kind: 'EndpointSlice',
  metadata: {
    name: `${APPS[role]}-x`,
    namespace: NS,
    labels: { 'kubernetes.io/service-name': APPS[role] },
    ownerReferences: [
      {
        kind: 'Service',
        name: APPS[role],
        uid: role === 'api' ? '00000000-0000-4000-8000-0000000000a2' : '00000000-0000-4000-8000-0000000000b2',
        controller: true,
      },
    ],
  },
  endpoints: [],
});

function applyPatch(doc, patch) {
  for (const op of patch) {
    const parts = op.path
      .split('/')
      .slice(1)
      .map((x) => x.replace(/~1/g, '/').replace(/~0/g, '~'));
    const last = parts.pop();
    let cur = doc;
    for (const x of parts) cur = cur[x];
    if (op.op === 'remove') {
      if (Array.isArray(cur)) cur.splice(Number(last), 1);
      else delete cur[last];
    } else if (op.op === 'test') {
      assert.deepEqual(cur[last], op.value);
    } else assert.fail(`unexpected op ${op.op}`);
  }
}

function fakeCluster(opts = {}) {
  const c = {
    log: [],
    items: [
      deployment('api', { enabled: opts.enabled === true }),
      deployment('web', { enabled: opts.enabled === true }),
      svc('api'),
      svc('web'),
      slice('api'),
      slice('web'),
    ],
    dep: (role) => c.items.find((o) => o.kind === 'Deployment' && o.metadata.name === APPS[role]),
    run(args) {
      if (args.includes('patch')) {
        const name = args[args.indexOf('deployment') + 1];
        c.log.push(`patch:${name}`);
        const patch = JSON.parse(args[args.indexOf('-p') + 1]);
        const dep = c.items.find((o) => o.kind === 'Deployment' && o.metadata.name === name);
        const next = clone(dep);
        applyPatch(next, patch);
        next.metadata.generation += 1;
        next.metadata.resourceVersion = String(Number(next.metadata.resourceVersion) + 1);
        next.status.observedGeneration = next.metadata.generation;
        Object.assign(dep, next);
        return { status: 0, stdout: JSON.stringify(next) };
      }
      if (args.includes('namespace')) {
        c.log.push('get-ns');
        return {
          status: 0,
          stdout: JSON.stringify({
            kind: 'Namespace',
            metadata: { name: NS, uid: NS_UID, labels: { 'offscreen.dev/slot': SLOT } },
          }),
        };
      }
      c.log.push('get-list');
      return { status: 0, stdout: JSON.stringify({ kind: 'List', items: clone(c.items) }) };
    },
  };
  return c;
}

const readSess = (e) => readEnvironmentSession(e.sessionRoot, SLOT);

function fullLaunch(e, cluster, over = {}) {
  let alive = true;
  const events = [];
  const l = launch(e, {
    d08Run: (a) => cluster.run(a),
    scaleRole: () => {},
    readDesiredReplicas: () => Object.fromEntries(LAB_RESOURCES.map((r) => [r, 0])),
    pidAlive: () => alive,
    signal: () => {
      alive = false;
    },
    reconcileDevSlot: async (args) => {
      events.push('reconcile');
      return { ok: true, readyForWorkloads: true, workloadsTouched: false, record: e.owner };
    },
    ...over,
  });
  return { ...l, events, cluster };
}

const CLEAN_PARKED = (e) =>
  sessionFor(e.worktree, { stopped: true, parkIncomplete: false });

// ---- (B) handoff failure => no spawn ---------------------------------------

test('launch: handoff write failure means zero Tilt spawn and no pending/fixture metadata', async () => {
  const e = env('handoff-fail');
  try {
    // A regular file where the private per-slot handoff directory must be.
    writeFileSync(join(e.sessionRoot, SLOT), 'blocker');
    const cluster = fakeCluster();
    const l = fullLaunch(e, cluster);
    await l.p;
    assert.equal(l.state.spawned, 0, l.lines.join('|'));
    assert.deepEqual(l.events, ['reconcile']);
    assert.ok(l.lines.includes('exit:1'));
    assert.ok(!cluster.log.some((x) => x.startsWith('patch:')));
  } finally {
    e.cleanup();
  }
});

// ---- (E) fence and cold reconcile ------------------------------------------

test('launch: retained enabled template is disabled through the barrier before reconcile; cold zero re-observed', async () => {
  const e = env('fence');
  try {
    writeEnvironmentSession(
      e.sessionRoot,
      sessionFor(e.worktree, {
        stopped: true,
        parkIncomplete: false,
        d08Fixture: fixture('disabled'),
      }),
    );
    const cluster = fakeCluster({ enabled: true });
    let atReconcile = null;
    const l = fullLaunch(e, cluster, {
      reconcileDevSlot: async (args) => {
        atReconcile = { args, log: [...cluster.log], session: readSess(e) };
        return { ok: true, readyForWorkloads: true, workloadsTouched: false, record: e.owner };
      },
    });
    await l.p;
    assert.ok(atReconcile, l.lines.join('|'));
    assert.deepEqual(
      atReconcile.log.filter((x) => x.startsWith('patch:')).sort(),
      ['patch:game-api', 'patch:game-web'],
    );
    assert.equal(atReconcile.args.d08ColdZero, true);
    assert.equal(atReconcile.session.d08Fixture.phase, 'disabled');
    assert.equal(atReconcile.session.d08Fixture.roles.api.generation, cluster.dep('api').metadata.generation);
    assert.ok(cluster.dep('api').metadata.generation > 3);
    // Fixture exposed only after pending metadata + handoff, spawn follows.
    assert.equal(l.state.spawned, 1);
    assert.equal(readSess(e).d08Fixture.phase, 'pending');
  } finally {
    e.cleanup();
  }
});

test('launch: reconcile that leaves workloads enabled/nonzero is refused before any handoff or spawn', async () => {
  const e = env('cold');
  try {
    const cluster = fakeCluster();
    const l = fullLaunch(e, cluster, {
      reconcileDevSlot: async () => {
        cluster.dep('web').spec.replicas = 1;
        return { ok: true, readyForWorkloads: true, workloadsTouched: true, record: e.owner };
      },
    });
    await l.p;
    assert.equal(l.state.spawned, 0, l.lines.join('|'));
    assert.ok(l.lines.includes('exit:1'));
    const files = readdirSync(e.sessionRoot, { recursive: true }).filter((f) => /d08-/.test(String(f)));
    assert.deepEqual(files, []);
  } finally {
    e.cleanup();
  }
});

// ---- (C) active only after exact observation -------------------------------

const okObs = (gen = 4, apiUid = API_UID) => ({
  ok: true,
  roles: {
    api: { uid: apiUid, generation: gen },
    web: { uid: WEB_UID, generation: gen },
  },
  pods: {},
});

test('launch: active is persisted only after observeD08Ready ok with baseline UIDs', async () => {
  const e = env('active-ok');
  try {
    const cluster = fakeCluster();
    const l = fullLaunch(e, cluster, {
      exitAfterSession: false,
      exitAfterReady: true,
      observeD08Ready: ({ session }) => {
        assert.equal(session.d08Fixture.phase, 'pending');
        return okObs(4);
      },
    });
    await l.p;
    const s = readSess(e);
    assert.equal(s.d08Fixture.phase, 'active', l.lines.join('|'));
    assert.equal(s.d08Fixture.roles.api.generation, 4);
    assert.equal(s.d08Fixture.roles.api.uid, API_UID);
  } finally {
    e.cleanup();
  }
});

test('launch: failed observation or changed UID is never active; startup fails and cleans up', async () => {
  for (const [name, obs] of [
    ['observation-failure', () => ({ ok: false, reason: 'fence-drift' })],
    ['uid-mismatch', () => okObs(4, '66666666-6666-4666-8666-666666666666')],
  ]) {
    const e = env(`active-${name}`);
    try {
      const cluster = fakeCluster();
      const l = fullLaunch(e, cluster, {
        exitAfterSession: false,
        exitAfterReady: true,
        observeD08Ready: obs,
      });
      await l.p;
      const s = readSess(e);
      assert.notEqual(s?.d08Fixture?.phase, 'active', name);
      assert.ok(l.lines.includes('exit:1'), `${name}: ${l.lines.join('|')}`);
    } finally {
      e.cleanup();
    }
  }
});

test('launch: graph drift or session change between observation and active write never persists active', async () => {
  const drifts = {
    'role uid drift': (n) => okObs(4, n === 1 ? undefined : '66666666-6666-4666-8666-666666666666'),
    'generation drift': (n) => okObs(n === 1 ? 4 : 5),
    'pod drift': (n) => ({ ...okObs(4), pods: { api: { uid: `pod-${n}` } } }),
    'unobservable second read': (n) => (n === 1 ? okObs(4) : { ok: false, reason: 'fence-drift' }),
  };
  for (const [name, make] of Object.entries(drifts)) {
    const e = env(`reobs-${name.replace(/ /g, '-')}`);
    try {
      let n = 0;
      const l = fullLaunch(e, fakeCluster(), {
        exitAfterSession: false,
        exitAfterReady: true,
        observeD08Ready: () => make((n += 1)),
      });
      await l.p;
      assert.ok(n >= 2, `${name}: reobserved ${n}`);
      assert.notEqual(readSess(e)?.d08Fixture?.phase, 'active', name);
      assert.ok(l.lines.includes('exit:1'), `${name}: ${l.lines.join('|')}`);
    } finally {
      e.cleanup();
    }
  }
  // Session bytes changed after observation: refused, changed bytes untouched.
  const e = env('reobs-session');
  try {
    let n = 0;
    let changed = null;
    const l = fullLaunch(e, fakeCluster(), {
      exitAfterSession: false,
      exitAfterReady: true,
      observeD08Ready: ({ session }) => {
        n += 1;
        if (n === 1) {
          changed = { ...readSess(e), marker: 'foreign-change' };
          writeEnvironmentSession(e.sessionRoot, changed);
        }
        return okObs(4);
      },
    });
    await l.p;
    const s = readSess(e);
    assert.notEqual(s?.d08Fixture?.phase, 'active');
    assert.equal(n, 1, 'no second observation after session drift');
    assert.ok(l.lines.includes('exit:1'), l.lines.join('|'));
  } finally {
    e.cleanup();
  }
});

// ---- (D) pending abort never restores old clean parked ----------------------

test('launch: pre-publication abort of a D08 attempt never restores the old clean parked session', async () => {
  const e = env('abort');
  try {
    const prior = CLEAN_PARKED(e);
    writeEnvironmentSession(e.sessionRoot, prior);
    const cluster = fakeCluster();
    const noPid = new EventEmitter();
    const l = fullLaunch(e, cluster, { spawnFn: () => noPid });
    await l.p;
    assert.ok(l.lines.includes('exit:1'), l.lines.join('|'));
    const s = readSess(e);
    assert.ok(s, 'record retained');
    assert.ok(s.d08Fixture, 'D08 evidence retained');
    assert.notDeepEqual(s, prior);
    assert.ok(!s.pendingSpawn);
    if (s.released === true) assert.equal(s.d08Fixture.phase, 'disabled');
    else assert.equal(s.d08Fixture.phase, 'park-incomplete');
  } finally {
    e.cleanup();
  }
});

// ---- R01 T02: exact-prior custody (real files, real park/writer, no CAS fake) ----
import { readFileSync as r01ReadFile, writeFileSync as r01WriteFile } from 'node:fs';
import {
  readEnvironmentSessionState as r01ReadState,
  writeEnvironmentSessionVerified as r01WriteVerified,
} from '../src/domain/dev-environment-session.mjs';

function r01Fixture(label) {
  const worktree = mkdtempSync(join(tmpdir(), `r01-${label}-`));
  const root = environmentSessionRoot(join(worktree, 'registry'));
  mkdirSync(root, { recursive: true });
  const owner = { ...ownerFor(worktree), lease: null, resourceUids: {} };
  const base = {
    pid: 99,
    processStartTicks: '5',
    forwardPid: null,
    forwardStartTicks: null,
    slotId: SLOT,
    namespace: owner.namespace,
    gamePort: owner.ports.game,
    tiltPort: owner.ports.tilt,
    startedAt: '2026-01-01T00:00:00.000Z',
    checkoutPath: worktree,
    parked: false,
    released: false,
  };
  writeEnvironmentSession(root, base);
  const file = environmentSessionPath(root, SLOT);
  const lock = { slotId: SLOT, isHeld: () => true };
  const drift = () =>
    r01WriteFile(file, JSON.stringify({ ...base, forwardPid: 4242, forwardStartTicks: '9' }));
  const park = (extra = {}) => {
    const calls = { signal: 0, scale: 0 };
    const result = parkSelectedEnvironment({
      owner,
      sessionRoot: root,
      session: r01ReadState(root, SLOT).session,
      slotLock: lock,
      processDeps: { pidAlive: () => false, readStartTicks: () => null },
      signal: () => { calls.signal += 1; },
      scaleRole: () => { calls.scale += 1; },
      portOccupied: () => false,
      ...extra,
      ...(extra.scaleRole
        ? { scaleRole: (...a) => { calls.scale += 1; return extra.scaleRole(...a); } }
        : {}),
    });
    return { result, calls };
  };
  return { root, file, base, owner, lock, drift, park };
}

test('R01 T02 verified writer: exact-prior bytes or nothing is written', () => {
  const fx = r01Fixture('cas');
  const prior = r01ReadState(fx.root, SLOT);
  assert.equal(typeof prior.rawText, 'string');
  const expectedPrior = { state: 'present', rawText: prior.rawText };
  fx.drift();
  const bytesB = r01ReadFile(fx.file, 'utf8');
  const refused = r01WriteVerified(fx.root, { ...fx.base, parkIncomplete: true }, { expectedPrior, slotLock: fx.lock });
  assert.deepEqual(refused, { ok: false, reason: 'prior-mismatch' });
  assert.equal(r01ReadFile(fx.file, 'utf8'), bytesB);
  const noLock = r01WriteVerified(fx.root, fx.base, { expectedPrior: { state: 'present', rawText: bytesB } });
  assert.equal(noLock.ok, false);
  const ok = r01WriteVerified(fx.root, { ...fx.base, parkIncomplete: true }, { expectedPrior: { state: 'present', rawText: bytesB }, slotLock: fx.lock });
  assert.equal(ok.ok, true);
  assert.equal(r01ReadState(fx.root, SLOT).session.parkIncomplete, true);
  const wrongMissing = r01WriteVerified(fx.root, fx.base, { expectedPrior: { state: 'missing' }, slotLock: fx.lock });
  assert.equal(wrongMissing.ok, false);
});

test('R01 T02 invalid UTF-8 session is corrupt, not missing', () => {
  const fx = r01Fixture('utf8');
  r01WriteFile(fx.file, Buffer.from([0x7b, 0xff, 0xfe, 0x7d]));
  assert.equal(r01ReadState(fx.root, SLOT).state, 'corrupt');
});

test('R01 T02 park: same-launch B before preflight leaves B untouched and effect-free', () => {
  const fx = r01Fixture('pre');
  const session = r01ReadState(fx.root, SLOT).session;
  fx.drift();
  const bytesB = r01ReadFile(fx.file, 'utf8');
  const { result, calls } = fx.park({ session });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'custody_session_changed');
  assert.deepEqual(calls, { signal: 0, scale: 0 });
  assert.equal(r01ReadFile(fx.file, 'utf8'), bytesB);
});

test('R01 T02 park: B appearing during scale stops further scale, no stale write', () => {
  const fx = r01Fixture('mid');
  let n = 0;
  const { result, calls } = fx.park({ scaleRole: () => { n += 1; if (n === 1) fx.drift(); } });
  const bytesB = JSON.stringify({ ...fx.base, forwardPid: 4242, forwardStartTicks: '9' });
  assert.equal(result.ok, false);
  assert.equal(result.released, false);
  assert.equal(calls.scale, 1);
  assert.equal(r01ReadFile(fx.file, 'utf8'), bytesB);
});

test('R01 T02 park: B between failed scale and failure write is not overwritten', () => {
  const fx = r01Fixture('fail');
  const { result } = fx.park({ scaleRole: () => { fx.drift(); throw new Error('scale boom'); } });
  const bytesB = JSON.stringify({ ...fx.base, forwardPid: 4242, forwardStartTicks: '9' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'scale_incomplete');
  assert.equal(r01ReadFile(fx.file, 'utf8'), bytesB);
});

test('R01 T02 park: positively owned scale failure persists incomplete under the lock', () => {
  const fx = r01Fixture('own');
  const { result } = fx.park({ scaleRole: () => { throw new Error('scale boom'); } });
  assert.equal(result.reason, 'scale_incomplete');
  const s = r01ReadState(fx.root, SLOT).session;
  assert.equal(s.parkIncomplete, true);
  assert.equal(s.released, false);
});

test('R01 T02 park: lost lock refuses before any effect', () => {
  const fx = r01Fixture('lock');
  const { result, calls } = fx.park({ slotLock: { slotId: SLOT, isHeld: () => false } });
  assert.equal(result.ok, false);
  assert.deepEqual(calls, { signal: 0, scale: 0 });
});

// ---- R01 T02: ordinary no-metadata launch/park with enabled or unknown inventory ----

test('R01 T02 ordinary launch, no metadata, enabled inventory: no patch, reconcile, spawn or scale', async () => {
  const e = env('noMeta-enabled');
  try {
    writeEnvironmentSession(e.sessionRoot, CLEAN_PARKED(e));
    const cluster = fakeCluster({ enabled: true });
    const scaled = [];
    const l = fullLaunch(e, cluster, {
      d08FixtureSelection: undefined,
      scaleRole: (...a) => scaled.push(a),
      exit: () => {},
    });
    await l.p.catch(() => {});
    assert.deepEqual(cluster.log.filter((x) => x.startsWith('patch:')), []);
    assert.equal(l.state.spawned, 0);
    assert.equal(l.state.reconciled, 0);
    assert.deepEqual(scaled, []);
  } finally {
    e.cleanup();
  }
});

test('R01 T02 ordinary launch, no metadata, unknown inventory: no reconcile, spawn or scale', async () => {
  const e = env('noMeta-unknown');
  try {
    writeEnvironmentSession(e.sessionRoot, CLEAN_PARKED(e));
    const scaled = [];
    const l = launch(e, {
      d08FixtureSelection: undefined,
      d08Run: () => ({ status: 1, stdout: '', stderr: 'no cluster' }),
      scaleRole: (...a) => scaled.push(a),
      exit: () => {},
    });
    await l.p.catch(() => {});
    assert.equal(l.state.spawned, 0);
    assert.equal(l.state.reconciled, 0);
    assert.deepEqual(scaled, []);
  } finally {
    e.cleanup();
  }
});

test('R01 T02 park preflight: ordinary no-metadata enabled inventory refuses before signal, scale or write', () => {
  const e = env('park-enabled');
  try {
    const session = sessionFor(e.worktree, { parked: false, released: false });
    writeEnvironmentSession(e.sessionRoot, session);
    const before = readFileSync(environmentSessionPath(e.sessionRoot, SLOT), 'utf8');
    const cluster = fakeCluster({ enabled: true });
    let scaled = 0;
    const result = parkSelectedEnvironment(
      parkInput(e, session, {
        scaleRole: () => {
          scaled += 1;
        },
        d08Preflight: ({ owner }) => {
          const lay = inspectD08Layout(owner, readD08Inventory(owner, { run: (a) => cluster.run(a) }), null);
          return lay.ok && (lay.state === 'absent' || lay.state === 'disabled')
            ? { ok: true }
            : { ok: false, reason: lay.ok ? `${lay.state}-without-metadata` : lay.reason };
        },
      }),
    );
    assert.equal(result.ok, false);
    assert.match(result.reason, /^d08_preflight:/);
    assert.equal(scaled, 0);
    assert.deepEqual(cluster.log.filter((x) => x.startsWith('patch:')), []);
    assert.equal(readFileSync(environmentSessionPath(e.sessionRoot, SLOT), 'utf8'), before);
  } finally {
    e.cleanup();
  }
});

test('R01 T02 rollback (production wiring): corrupt session and no-session enabled inventory never signal, scale or write', async () => {
  const { rollbackFailedOwnedStartup } = await import('../src/application/dev-lifecycle.mjs');
  const mk = (e, run) => ({
    worktree: e.worktree,
    owner: e.owner,
    registryRoot: e.registryRoot,
    reason: 'test',
    v2: true,
    workloadsTouched: true,
    signal: () => assert.fail('no signal'),
    pidAlive: () => false,
    readStartTicks: () => null,
    scaleRole: () => assert.fail('no scale'),
    readDesiredReplicas: () => Object.fromEntries(LAB_RESOURCES.map((r) => [r, 0])),
    portOccupied: () => false,
    log: () => {},
    slotLock: { slotId: SLOT, isHeld: () => true },
    d08Run: run,
  });
  const e = env('rb-neg');
  try {
    // corrupt session is not absence
    writeFileSync(environmentSessionPath(e.sessionRoot, SLOT), '{not json');
    const corrupt = rollbackFailedOwnedStartup(mk(e, () => ({ status: 0, stdout: '' })));
    assert.equal(corrupt.ok, false);
    assert.match(corrupt.reason, /session-corrupt/);
    // positive absent session + enabled residue refuses before scale
    rmSync(environmentSessionPath(e.sessionRoot, SLOT));
    const cluster = fakeCluster({ enabled: true });
    const r = rollbackFailedOwnedStartup(mk(e, (a) => cluster.run(a)));
    assert.equal(r.ok, false);
    assert.match(r.reason, /d08_preflight/);
    assert.deepEqual(cluster.log.filter((x) => x.startsWith('patch:')), []);
  } finally {
    e.cleanup();
  }
});

test('R01 T02 launch: namespace UID replaced between the first and cold re-read refuses before spawn', async () => {
  const e = env('uid-replaced');
  try {
    const cluster = fakeCluster();
    let nsReads = 0;
    const l = fullLaunch(e, cluster, {
      exit: () => {},
      d08Run: (a) => {
        if (a.includes('namespace') && !a.includes('patch')) {
          nsReads += 1;
          if (nsReads > 1) {
            const r = cluster.run(a);
            return { ...r, stdout: r.stdout.replace(NS_UID, '77777777-7777-4777-8777-777777777777') };
          }
        }
        return cluster.run(a);
      },
    });
    await l.p.catch(() => {});
    assert.ok(nsReads >= 2, `namespace reads ${nsReads}`);
    assert.equal(l.state.spawned, 0);
  } finally {
    e.cleanup();
  }
});

test('R01 T02 launch: same-launch B written between launch writes is never overwritten', async () => {
  const e = env('launch-B');
  try {
    const cluster = fakeCluster();
    const file = environmentSessionPath(e.sessionRoot, SLOT);
    let bBytes = null;
    const l = fullLaunch(e, cluster, {
      exit: () => {},
      // B lands after the pending intent write and before publication.
      spawnFn: () => {
        const cur = JSON.parse(readFileSync(file, 'utf8'));
        bBytes = JSON.stringify({ ...cur, startedAt: '2030-01-01T00:00:00.000Z' });
        writeFileSync(file, bBytes);
        return fakeChild();
      },
    });
    await l.p.catch(() => {});
    assert.ok(bBytes !== null, l.lines.join('|'));
    assert.equal(readFileSync(file, 'utf8'), bBytes);
  } finally {
    e.cleanup();
  }
});

test('R01 T02 park: B appearing after a controlled own transition is untouched, no release or unlink', () => {
  const e = env('park-after-own');
  try {
    const session = sessionFor(e.worktree, {
      parked: false,
      released: false,
      d08Fixture: fixture('disabled'),
    });
    writeEnvironmentSession(e.sessionRoot, session);
    const file = environmentSessionPath(e.sessionRoot, SLOT);
    let bBytes = null;
    let cleaned = 0;
    let cleared = 0;
    const result = parkSelectedEnvironment(
      parkInput(e, session, {
        slotLock: { slotId: SLOT, isHeld: () => true },
        processDeps: { pidAlive: () => false, readStartTicks: () => null },
        d08Barrier: () => ({ ok: true, state: 'disabled', roles: fixture('disabled').roles }),
        clearReservation: () => {
          cleared += 1;
          // The own disabled write already succeeded; now B lands.
          const own = JSON.parse(readFileSync(file, 'utf8'));
          assert.equal(own.d08Fixture.phase, 'disabled');
          bBytes = JSON.stringify({ ...own, startedAt: '2031-01-01T00:00:00.000Z' });
          writeFileSync(file, bBytes);
        },
        d08Cleanup: () => {
          cleaned += 1;
          return true;
        },
      }),
    );
    assert.equal(cleared, 1);
    assert.equal(result.ok, false);
    assert.equal(result.released, false);
    assert.equal(cleaned, 0);
    assert.equal(readFileSync(file, 'utf8'), bBytes);
  } finally {
    e.cleanup();
  }
});

test('R01 T02 rollback (production wiring): namespace UID replaced against the launch-bound UID never signals, scales or releases', async () => {
  const { rollbackFailedOwnedStartup } = await import('../src/application/dev-lifecycle.mjs');
  const e = env('rb-uid');
  try {
    const cluster = fakeCluster(); // namespace carries NS_UID
    const logs = [];
    const r = rollbackFailedOwnedStartup({
      worktree: e.worktree,
      owner: e.owner,
      registryRoot: e.registryRoot,
      reason: 'test',
      v2: true,
      workloadsTouched: true,
      boundNamespaceUid: '77777777-7777-4777-8777-777777777777',
      signal: () => assert.fail('no signal'),
      pidAlive: () => false,
      readStartTicks: () => null,
      scaleRole: () => assert.fail('no scale'),
      readDesiredReplicas: () => Object.fromEntries(LAB_RESOURCES.map((x) => [x, 0])),
      portOccupied: () => false,
      log: (l) => logs.push(l),
      slotLock: { slotId: SLOT, isHeld: () => true },
      d08Run: (a) => cluster.run(a),
    });
    assert.equal(r.ok, false);
    assert.equal(r.parked, false);
    assert.match(r.reason, /d08_preflight/);
    assert.deepEqual(cluster.log.filter((x) => x.startsWith('patch:')), []);
  } finally {
    e.cleanup();
  }
});
