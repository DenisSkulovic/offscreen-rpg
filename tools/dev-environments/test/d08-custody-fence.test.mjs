/**
 * D08-SA-H01: physical namespace identity and Deployment-fenced scale before
 * park/rollback effects. Injected `d08Run` cluster only; no real kubectl.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LAB_RESOURCES } from '../src/application/dev-status.mjs';
import { rollbackFailedOwnedStartup } from '../src/application/dev-lifecycle.mjs';
import {
  observeD08NamespaceIdentity,
  planOwnedDeploymentScale,
  readD08Inventory,
} from '../src/application/d08-zero-barrier.mjs';
import {
  environmentSessionPath,
  environmentSessionRoot,
  writeEnvironmentSession,
} from '../src/domain/dev-environment-session.mjs';
import { writeRegistry } from '../src/domain/dev-worktree-registry.mjs';
import { d08HandoffPath } from '../src/domain/d08-fixture.mjs';

const SLOT = 'dev-2';
const NS = 'offscreen-dev-2';
const NS_UID = '22222222-2222-4222-8222-222222222222';
const NS_UID_B = '99999999-9999-4999-8999-999999999999';
const LAUNCH = '11111111-1111-4111-8111-111111111111';
const ROLES = [
  'game-web',
  'game-api',
  'game-worker',
  'game-authority',
  'game-control',
  'game-executor',
  'game-relay',
];
const uidOf = (i) => `00000000-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`;
const NEW_DEP_UID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const lbl = (app) => ({
  app,
  'offscreen.dev/slot': SLOT,
  'offscreen.dev/owner': 'offscreen-dev',
  'offscreen.rpg/profile': 'dev-slot',
});

function dep(app, i, replicas) {
  return {
    kind: 'Deployment',
    metadata: {
      name: app,
      namespace: NS,
      labels: lbl(app),
      uid: uidOf(i),
      generation: 3,
      resourceVersion: '100',
    },
    spec: {
      replicas,
      selector: { matchLabels: { app, 'offscreen.dev/slot': SLOT } },
      template: {
        metadata: { annotations: { other: 'keep' } },
        spec: {
          containers: [{ name: app === 'game-api' ? 'api' : app === 'game-web' ? 'web' : app, image: 'img', env: [] }],
        },
      },
    },
    status: { observedGeneration: 3 },
  };
}
const svc = (app, uid) => ({
  kind: 'Service',
  metadata: { name: app, namespace: NS, labels: lbl(app), uid },
  spec: { selector: { app, 'offscreen.dev/slot': SLOT } },
});
const slice = (app, uid) => ({
  kind: 'EndpointSlice',
  metadata: {
    name: `${app}-x`,
    namespace: NS,
    labels: { 'kubernetes.io/service-name': app },
    ownerReferences: [{ kind: 'Service', name: app, uid, controller: true }],
  },
  endpoints: [],
});

/** Fake cluster with real JSON-patch `test` semantics for Deployments. */
function cluster({ nsUid = NS_UID, others = 1 } = {}) {
  const c = {
    nsUid,
    nsReads: 0,
    log: [],
    onNsRead: null,
    beforePatch: null,
    items: [
      dep('game-api', 1, 0),
      dep('game-web', 2, 0),
      dep('game-worker', 7, others),
      dep('game-authority', 3, others),
      dep('game-control', 4, others),
      dep('game-executor', 5, others),
      dep('game-relay', 6, others),
      svc('game-api', 'a0000000-0000-4000-8000-0000000000a2'),
      svc('game-web', 'b0000000-0000-4000-8000-0000000000b2'),
      slice('game-api', 'a0000000-0000-4000-8000-0000000000a2'),
      slice('game-web', 'b0000000-0000-4000-8000-0000000000b2'),
    ],
    byName: (n) => c.items.find((o) => o.kind === 'Deployment' && o.metadata.name === n),
    patches: () => c.log.filter((x) => x.startsWith('patch:')),
    run(args) {
      if (args.includes('patch')) {
        const name = args[args.indexOf('deployment') + 1];
        c.beforePatch?.(name, c);
        c.log.push(`patch:${name}`);
        const ops = JSON.parse(args[args.indexOf('-p') + 1]);
        const cur = c.byName(name);
        if (!cur) return { status: 1, stdout: '', stderr: 'NotFound' };
        const next = structuredClone(cur);
        for (const op of ops) {
          if (op.op === 'test') {
            const got = op.path
              .split('/')
              .slice(1)
              .reduce((o, k) => (o === undefined ? undefined : o[k]), next);
            if (JSON.stringify(got) !== JSON.stringify(op.value))
              return { status: 1, stdout: '', stderr: `test failed at ${op.path}` };
          } else if (op.op === 'replace' && op.path === '/spec/replicas') {
            next.spec.replicas = op.value;
          } else {
            return { status: 1, stdout: '', stderr: `unsupported ${op.op}` };
          }
        }
        next.metadata.generation += 1;
        next.metadata.resourceVersion = String(Number(next.metadata.resourceVersion) + 1);
        next.status.observedGeneration = next.metadata.generation;
        Object.assign(cur, next);
        return { status: 0, stdout: JSON.stringify(next) };
      }
      if (args.includes('namespace')) {
        c.nsReads += 1;
        c.log.push('get-ns');
        c.onNsRead?.(c.nsReads, c);
        return {
          status: 0,
          stdout: JSON.stringify({
            kind: 'Namespace',
            metadata: { name: NS, uid: c.nsUid, labels: { 'offscreen.dev/slot': SLOT } },
          }),
        };
      }
      c.log.push('get-list');
      return { status: 0, stdout: JSON.stringify({ kind: 'List', items: structuredClone(c.items) }) };
    },
  };
  return c;
}

function env(label, { registryUid = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), `d08-fence-${label}-`));
  const worktree = join(root, 'wt');
  const registryRoot = join(root, 'registry');
  mkdirSync(worktree, { recursive: true });
  mkdirSync(registryRoot, { recursive: true });
  const sessionRoot = environmentSessionRoot(registryRoot);
  mkdirSync(sessionRoot, { recursive: true });
  const owner = {
    slotId: SLOT,
    worktreePath: worktree,
    cluster: 'kind-offscreen-dev',
    namespace: NS,
    ports: { game: 13110, control: 13111, tilt: 13111, spare: 13112 },
    processIdentity: null,
    resourceUids: registryUid ? { namespace: registryUid } : {},
    lease: null,
  };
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
    registryFile: join(registryRoot, readdirRegistry(registryRoot)),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
import { readdirSync } from 'node:fs';
function readdirRegistry(root) {
  return readdirSync(root).find((f) => f !== 'environments' && !f.startsWith('.') && f.endsWith('.json')) ?? '';
}

const staleSession = (e) => ({
  pid: 99,
  processStartTicks: '5',
  forwardPid: null,
  forwardStartTicks: null,
  slotId: SLOT,
  namespace: NS,
  gamePort: 13110,
  tiltPort: 13111,
  startedAt: '2026-01-01T00:00:00.000Z',
  checkoutPath: e.worktree,
  parked: false,
  released: false,
});

function rollbackInput(e, c, extra = {}) {
  return {
    worktree: e.worktree,
    owner: e.owner,
    registryRoot: e.registryRoot,
    reason: 'test',
    v2: true,
    workloadsTouched: true,
    signal: () => assert.fail('no signal'),
    // Recorded process is positively gone.
    pidAlive: () => false,
    readStartTicks: () => null,
    readDesiredReplicas: () => {
      const out = {};
      for (const r of ROLES) {
        const dep = c.byName(r);
        if (dep) out[r] = dep.spec.replicas;
      }
      return out;
    },
    portOccupied: () => false,
    log: () => {},
    slotLock: { slotId: SLOT, isHeld: () => true },
    d08Run: (a) => c.run(a),
    d08Clock: () => 0,
    d08Wait: () => {},
    ...extra,
  };
}

const bytes = (f) => readFileSync(f, 'utf8');

// ---- pure planner ----------------------------------------------------------

test('plan: exact owned Deployment yields uid/resourceVersion/replica preconditions', () => {
  const c = cluster();
  const e = env('plan');
  try {
    const inv = readD08Inventory(e.owner, { run: (a) => c.run(a) });
    const p = planOwnedDeploymentScale(e.owner, inv, 'game-relay', NS_UID);
    assert.equal(p.ok, true);
    assert.deepEqual(
      p.patch.map((o) => [o.op, o.path]),
      [
        ['test', '/metadata/uid'],
        ['test', '/metadata/resourceVersion'],
        ['test', '/spec/replicas'],
        ['replace', '/spec/replicas'],
      ],
    );
    assert.equal(p.uid, uidOf(6));
  } finally {
    e.cleanup();
  }
});

test('plan: missing, duplicate, foreign, deleting, unknown role and replaced namespace refuse', () => {
  const c = cluster();
  const e = env('plan2');
  try {
    const base = () => readD08Inventory(e.owner, { run: (a) => c.run(a) });
    const reason = (inv, role = 'game-relay', uid = NS_UID) =>
      planOwnedDeploymentScale(e.owner, inv, role, uid).reason;
    const missing = base();
    missing.items = missing.items.filter((o) => o.metadata.name !== 'game-relay');
    const absent = planOwnedDeploymentScale(e.owner, missing, 'game-relay', NS_UID);
    assert.equal(absent.ok, true);
    assert.equal(absent.absent, true);
    assert.equal(absent.noop, true);
    const dup = base();
    dup.items.push(structuredClone(dup.items.find((o) => o.metadata.name === 'game-relay')));
    assert.equal(reason(dup), 'deployment-ambiguous');
    const foreign = base();
    foreign.items.find((o) => o.metadata.name === 'game-relay').metadata.labels['offscreen.dev/slot'] = 'dev-9';
    assert.equal(reason(foreign), 'deployment-foreign');
    const deleting = base();
    deleting.items.find((o) => o.metadata.name === 'game-relay').metadata.deletionTimestamp = 'x';
    assert.equal(reason(deleting), 'deployment-deleting');
    assert.equal(reason(base(), 'agent-worker'), 'role-unknown');
    assert.equal(reason(base(), 'game-relay', NS_UID_B), 'namespace-uid-drift');
    const unknown = { kind: 'unknown', reason: 'run-failed' };
    assert.equal(reason(unknown), 'inventory-unknown');
    const done = planOwnedDeploymentScale(e.owner, (() => { const i = base(); i.items.find((o) => o.metadata.name === 'game-relay').spec.replicas = 0; return i; })(), 'game-relay', NS_UID);
    assert.equal(done.ok && done.noop && done.patch.length === 0, true);
  } finally {
    e.cleanup();
  }
});

test('observe: namespace identity read refuses unknown/foreign, never infers absence', () => {
  const e = env('obs');
  try {
    const ok = (stdout) => ({ run: () => ({ status: 0, stdout }) });
    assert.deepEqual(observeD08NamespaceIdentity(e.owner, ok('')), { ok: true, state: 'absent' });
    assert.equal(observeD08NamespaceIdentity(e.owner, { run: () => ({ status: 1, stdout: '' }) }).ok, false);
    const foreign = JSON.stringify({ kind: 'Namespace', metadata: { name: NS, uid: NS_UID, labels: { 'offscreen.dev/slot': 'dev-9' } } });
    assert.equal(observeD08NamespaceIdentity(e.owner, ok(foreign)).reason, 'namespace-foreign');
  } finally {
    e.cleanup();
  }
});

// ---- positive routes --------------------------------------------------------

test('positive: same-owner session rollback parks through the fenced scale (production default)', () => {
  const e = env('pos-session', { registryUid: NS_UID });
  try {
    const c = cluster();
    writeEnvironmentSession(e.sessionRoot, staleSession(e));
    const r = rollbackFailedOwnedStartup(rollbackInput(e, c));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.parked, true);
    assert.deepEqual(c.patches().sort(), ['patch:game-authority', 'patch:game-control', 'patch:game-executor', 'patch:game-relay', 'patch:game-worker']);
    for (const n of ['game-authority', 'game-control', 'game-executor', 'game-relay', 'game-worker']) assert.equal(c.byName(n).spec.replicas, 0);
  } finally {
    e.cleanup();
  }
});

test('positive: no-session startup rollback scales only fenced and parks', () => {
  const e = env('pos-nosession', { registryUid: NS_UID });
  try {
    const c = cluster();
    const r = rollbackFailedOwnedStartup(rollbackInput(e, c));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(c.patches().length, 5);
    for (const n of ['game-authority', 'game-control', 'game-executor', 'game-relay', 'game-worker']) assert.equal(c.byName(n).spec.replicas, 0);
  } finally {
    e.cleanup();
  }
});

// ---- namespace replacement --------------------------------------------------

test('session park: namespace replaced between preflight and scale refuses before any mutation; session, registry, handoff unchanged', () => {
  const e = env('ns-replaced', { registryUid: NS_UID });
  try {
    const c = cluster();
    writeEnvironmentSession(e.sessionRoot, staleSession(e));
    const handoff = d08HandoffPath(e.sessionRoot, SLOT, LAUNCH);
    mkdirSync(join(handoff, '..'), { recursive: true });
    writeFileSync(handoff, 'handoff-bytes');
    const sessionFile = environmentSessionPath(e.sessionRoot, SLOT);
    const before = { s: bytes(sessionFile), r: bytes(e.registryFile), h: bytes(handoff) };
    // Replace after the preflight inventory read (2nd namespace read).
    c.onNsRead = (n) => {
      if (n === 2) c.nsUid = NS_UID_B;
    };
    const r = rollbackFailedOwnedStartup(rollbackInput(e, c));
    assert.equal(r.ok, false);
    assert.equal(r.parked, false);
    assert.match(String(r.reason), /custody_namespace:namespace-uid-changed/);
    assert.ok(c.nsReads >= 3, `refused only after preflight (ns reads ${c.nsReads})`);
    assert.deepEqual(c.patches(), []);
    assert.deepEqual({ s: bytes(sessionFile), r: bytes(e.registryFile), h: bytes(handoff) }, before);
  } finally {
    e.cleanup();
  }
});

test('registry namespace UID absent: first physical UID is bound; later replacement refuses without mutation', () => {
  const e = env('bound-no-registry');
  try {
    assert.deepEqual(e.owner.resourceUids, {});
    const c = cluster();
    writeEnvironmentSession(e.sessionRoot, staleSession(e));
    c.onNsRead = (n) => {
      if (n === 2) c.nsUid = NS_UID_B; // preflight bound NS_UID, then replaced
    };
    const r = rollbackFailedOwnedStartup(rollbackInput(e, c));
    assert.equal(r.ok, false);
    assert.match(String(r.reason), /custody_namespace:namespace-uid-changed/);
    assert.deepEqual(c.patches(), []);
  } finally {
    e.cleanup();
  }
});

test('no-session rollback: namespace replaced after preflight refuses before any scale', () => {
  const e = env('nosession-replaced');
  try {
    const c = cluster();
    // Namespace reads: preflight inventory (1) binds NS_UID; the namespace is
    // replaced right after it returns, before the pre-scale identity check (2).
    c.onNsRead = (n) => {
      if (n === 1) queueMicrotask(() => {});
    };
    const orig = c.run;
    let seen = 0;
    c.run = (args) => {
      const res = orig(args);
      if (args.includes('namespace')) {
        seen += 1;
        if (seen === 1) c.nsUid = NS_UID_B;
      }
      return res;
    };
    const lines = [];
    const r = rollbackFailedOwnedStartup(rollbackInput(e, c, { log: (l) => lines.push(l) }));
    assert.equal(r.ok, false);
    assert.equal(r.parked, false);
    assert.match(lines.join('|'), /custody_namespace:namespace-uid-changed/);
    assert.deepEqual(c.patches(), []);
  } finally {
    e.cleanup();
  }
});

test('no-session rollback: registry UID conflicting with the physical namespace refuses', () => {
  const e = env('nosession-registry-conflict', { registryUid: NS_UID_B });
  try {
    const c = cluster({ nsUid: NS_UID });
    const r = rollbackFailedOwnedStartup(rollbackInput(e, c));
    assert.equal(r.ok, false);
    assert.deepEqual(c.patches(), []);
  } finally {
    e.cleanup();
  }
});

// ---- Deployment replacement / atomic precondition -----------------------------

test('session park: Deployment replaced between observation and patch fails the atomic precondition', () => {
  const e = env('dep-replaced', { registryUid: NS_UID });
  try {
    const c = cluster();
    writeEnvironmentSession(e.sessionRoot, staleSession(e));
    c.beforePatch = (name, cl) => {
      if (name === 'game-authority') {
        const d = cl.byName(name);
        d.metadata.uid = NEW_DEP_UID; // same name, replaced object
      }
    };
    const r = rollbackFailedOwnedStartup(rollbackInput(e, c));
    assert.equal(r.ok, false);
    assert.equal(r.parked, false);
    // The replacement was offered the patch and the server refused (test op).
    assert.equal(c.byName('game-authority').spec.replicas, 1, 'replacement untouched');
    assert.equal(c.byName('game-authority').metadata.uid, NEW_DEP_UID);
    assert.ok(!c.patches().includes('patch:game-control'), 'no later role scaled after failure');
    const s = JSON.parse(bytes(environmentSessionPath(e.sessionRoot, SLOT)));
    assert.notEqual(s.released, true);
  } finally {
    e.cleanup();
  }
});

test('no-session rollback: concurrent resourceVersion change fails the precondition; nothing is force-scaled', () => {
  const e = env('rv-changed', { registryUid: NS_UID });
  try {
    const c = cluster();
    c.beforePatch = (name, cl) => {
      if (name === 'game-authority') cl.byName(name).metadata.resourceVersion = '777';
    };
    const lines = [];
    const r = rollbackFailedOwnedStartup(rollbackInput(e, c, { log: (l) => lines.push(l) }));
    assert.equal(r.ok, false);
    // The server was offered the fenced patch and rejected the precondition.
    assert.match(lines.join('|'), /scale-refused:game-authority:patch-failed/);
    assert.deepEqual(c.patches(), ['patch:game-worker', 'patch:game-authority']);
    assert.equal(c.byName('game-authority').spec.replicas, 1);
  } finally {
    e.cleanup();
  }
});

test('absent ordinary Deployment is a park noop; duplicate or foreign refuses without any patch', () => {
  {
    const e = env('dep-absent', { registryUid: NS_UID });
    try {
      const c = cluster();
      c.items = c.items.filter((o) => o.metadata.name !== 'game-authority');
      const r = rollbackFailedOwnedStartup(rollbackInput(e, c));
      assert.equal(r.ok, true);
      assert.equal(r.parked, true);
      assert.ok(c.patches().includes('patch:game-worker'));
      assert.ok(!c.patches().includes('patch:game-authority'));
    } finally {
      e.cleanup();
    }
  }
  for (const mutate of [
    (c) => { c.items.push(structuredClone(c.byName('game-worker'))); },
    (c) => { c.byName('game-worker').metadata.labels['offscreen.dev/owner'] = 'someone-else'; },
  ]) {
    const e = env('dep-bad', { registryUid: NS_UID });
    try {
      const c = cluster();
      mutate(c);
      const r = rollbackFailedOwnedStartup(rollbackInput(e, c));
      assert.equal(r.ok, false);
      assert.equal(c.patches().length, 0, `patches: ${c.patches()}`);
    } finally {
      e.cleanup();
    }
  }
});

// ---- authority loss ---------------------------------------------------------

test('authority loss mid-park (lock lost) stops effects and leaves session and registry bytes unchanged', () => {
  const e = env('lock-lost', { registryUid: NS_UID });
  try {
    const c = cluster();
    writeEnvironmentSession(e.sessionRoot, staleSession(e));
    const sessionFile = environmentSessionPath(e.sessionRoot, SLOT);
    const before = { s: bytes(sessionFile), r: bytes(e.registryFile) };
    let held = true;
    const origRun = c.run;
    c.run = (args) => {
      if (args.includes('patch')) held = false;
      return origRun(args);
    };
    const r = rollbackFailedOwnedStartup(
      rollbackInput(e, c, { slotLock: { slotId: SLOT, isHeld: () => held } }),
    );
    assert.equal(r.ok, false);
    // At most the first patch was already in flight; none after the loss.
    assert.ok(c.patches().length <= 1, c.patches().join());
    assert.equal(bytes(e.registryFile), before.r);
    assert.ok(existsSync(sessionFile));
    const after = JSON.parse(bytes(sessionFile));
    assert.notEqual(after.released, true);
    assert.notEqual(after.parked, true);
  } finally {
    e.cleanup();
  }
});

// ---- residual: namespace replaced between inventory namespace read and list ----

test('mixed inventory: namespace and Deployments replaced between namespace read and list read send no patch', () => {
  const e = env('mixed-inventory', { registryUid: NS_UID });
  try {
    const c = cluster();
    const before = bytes(e.registryFile);
    const orig = c.run;
    let nsReads = 0;
    c.run = (args) => {
      const isNs = args.includes('namespace');
      const res = orig(args);
      if (isNs) {
        nsReads += 1;
        // Reads: preflight (1), pre-scale check (2), fenced inventory (3).
        // Replace right after the 3rd namespace response, before its list read.
        if (nsReads === 3) {
          c.nsUid = NS_UID_B;
          c.items.forEach((o, i) => {
            if (o.kind === 'Deployment') o.metadata.uid = `bbbbbbbb-bbbb-4bbb-8bbb-0000000000${String(i).padStart(2, '0')}`;
          });
        }
      }
      return res;
    };
    const lines = [];
    const r = rollbackFailedOwnedStartup(rollbackInput(e, c, { log: (l) => lines.push(l) }));
    assert.equal(r.ok, false);
    assert.equal(r.parked, false);
    assert.ok(nsReads >= 4, `post-plan confirmation read happened (ns reads ${nsReads})`);
    assert.match(lines.join('|'), /scale-refused:game-web:namespace-uid-changed/);
    assert.deepEqual(c.patches(), []);
    assert.equal(bytes(e.registryFile), before);
  } finally {
    e.cleanup();
  }
});
