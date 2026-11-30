import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  observeProcessIncarnation,
  probeProcessExists,
} from '../src/domain/dev-process-identity.mjs';
import {
  adoptLegacyEnvironmentSession,
  environmentSessionPath,
  observeV2SessionOwnership,
  ownedEnvironmentSessionPid,
  readEnvironmentSessionState,
  validatePendingSpawn,
  writeEnvironmentSessionVerified,
  environmentSessionRoot,
  parseDevCliArgs,
  readEnvironmentSession,
  parkSelectedEnvironment,
  resolveDevEnvironmentSelection,
  stopSelectedEnvironment,
  writeEnvironmentSession,
} from '../src/domain/dev-environment-session.mjs';
import {
  DEV_SESSION_JSON_FILE_MODE,
  devSessionJsonFileMode,
  writeDevSessionJsonAtomically,
} from '../src/domain/dev-session-json.mjs';
import { reserveUnattachedEnvironment } from '../src/domain/dev-worktree-allocator.mjs';
import {
  cutoverAuthorizedLiveRegistry,
  migrateRegistryV1ToV2,
  rollbackLiveRegistryCutover,
  writeRegistry,
} from '../src/domain/dev-worktree-registry.mjs';

const alive = {
  pidAlive: () => true,
  readStartTicks: () => '100',
};

function owner(slot, checkout) {
  const n = Number(slot.slice(4));
  return {
    slotId: slot,
    worktreePath: checkout,
    cluster: 'kind-offscreen-dev',
    namespace: `offscreen-${slot}`,
    ports: {
      game: 13000 + n,
      control: 13000 + n,
      tilt: 14000 + n,
      spare: 15000 + n,
    },
    processIdentity: null,
    resourceUids: { namespace: `uid-${slot}` },
    lease: null,
  };
}

function v1(root) {
  const a = '/canonical/a';
  const b = '/canonical/b';
  writeRegistry(root, {
    version: 1,
    nextSequence: 5,
    ownersByWorktree: {
      [a]: owner('dev-1', a),
      [b]: owner('dev-2', b),
      '/canonical/c': owner('dev-3', '/canonical/c'),
      '/canonical/d': owner('dev-4', '/canonical/d'),
    },
  });
}

test('legacy four-slot selection keeps the checkout default', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-fu02-'));
  v1(root);
  const selected = resolveDevEnvironmentSelection({
    command: 'status',
    instance: null,
    worktree: '/canonical/a',
    registryRoot: root,
  });
  assert.equal(selected.record.slotId, 'dev-1');
  assert.equal(
    resolveDevEnvironmentSelection({
      command: 'status',
      instance: 'dev-4',
      worktree: '/canonical/d',
      registryRoot: root,
    }).record.slotId,
    'dev-4',
  );
  rmSync(root, { recursive: true, force: true });
});

test('explicit unknown id and conflicting flags refuse', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-fu02-'));
  v1(root);
  assert.throws(
    () =>
      resolveDevEnvironmentSelection({
        command: 'status',
        instance: 'dev-9',
        worktree: '/canonical/a',
        registryRoot: root,
      }),
    (error) => error.id === 'unknown-environment',
  );
  assert.throws(
    () =>
      parseDevCliArgs(['node', 'dev-tilt.mjs', 'new', '--instance', 'dev-1']),
    (error) => error.id === 'conflicting-arguments',
  );
  assert.throws(
    () => parseDevCliArgs(['node', 'dev-tilt.mjs', '--instance']),
    (error) => error.id === 'invalid-arguments',
  );
  assert.throws(
    () =>
      parseDevCliArgs([
        'node',
        'dev-tilt.mjs',
        'reserve',
        '--instance',
        'dev-1',
      ]),
    (error) => error.id === 'conflicting-arguments',
  );
  assert.throws(
    () => parseDevCliArgs(['node', 'dev-tilt.mjs', 'attach']),
    (error) => error.id === 'invalid-arguments',
  );
  assert.deepEqual(parseDevCliArgs(['node', 'dev-tilt.mjs', 'reserve']), {
    command: 'reserve',
    instance: null,
  });
  assert.deepEqual(
    parseDevCliArgs(['node', 'dev-tilt.mjs', 'attach', '--instance', 'dev-2']),
    { command: 'attach', instance: 'dev-2' },
  );
  rmSync(root, { recursive: true, force: true });
});

test('two sessions share a checkout and stopping one leaves the other', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-fu02-'));
  const checkout = '/canonical/shared';
  writeRegistry(root, {
    version: 2,
    nextSequence: 3,
    environmentsById: {
      'dev-1': owner('dev-1', checkout),
      'dev-2': owner('dev-2', checkout),
    },
    defaultEnvironmentByCheckout: { [checkout]: 'dev-1' },
  });
  const sessions = environmentSessionRoot(root);
  const first = owner('dev-1', checkout);
  const second = owner('dev-2', checkout);
  writeEnvironmentSession(sessions, {
    ...first,
    checkoutPath: checkout,
    gamePort: first.ports.game,
    tiltPort: first.ports.tilt,
    pid: 11,
    processStartTicks: '100',
    forwardPid: 12,
    forwardStartTicks: '100',
  });
  writeEnvironmentSession(sessions, {
    ...second,
    checkoutPath: checkout,
    gamePort: second.ports.game,
    tiltPort: second.ports.tilt,
    pid: 21,
    processStartTicks: '100',
    forwardPid: 22,
    forwardStartTicks: '100',
  });
  /** @type {number[]} */
  const signalled = [];
  /** @type {string[]} */
  const scaled = [];
  const stopped = stopSelectedEnvironment({
    owner: owner('dev-2', checkout),
    sessionRoot: sessions,
    processDeps: alive,
    signal: (pid) => signalled.push(pid),
    scale: (namespace) => scaled.push(namespace),
  });
  assert.equal(stopped.ok, true);
  assert.deepEqual(signalled, [21, 22]);
  assert.deepEqual(scaled, ['offscreen-dev-2']);
  assert.equal(readEnvironmentSession(sessions, 'dev-1').pid, 11);
  assert.equal(readEnvironmentSession(sessions, 'dev-1').stopped, undefined);
  rmSync(root, { recursive: true, force: true });
});

test('stale pid, foreign namespace and corrupt legacy do not signal or scale', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-fu02-wt-'));
  const root = mkdtempSync(join(tmpdir(), 'offscreen-fu02-'));
  const record = owner('dev-3', checkout);
  const sessions = environmentSessionRoot(root);
  writeEnvironmentSession(sessions, {
    ...record,
    checkoutPath: checkout,
    gamePort: record.ports.game,
    tiltPort: record.ports.tilt,
    pid: 5,
    processStartTicks: '100',
  });
  /** @type {number[]} */
  const signalled = [];
  const stale = stopSelectedEnvironment({
    owner: record,
    sessionRoot: sessions,
    processDeps: { pidAlive: () => true, readStartTicks: () => '999' },
    signal: (pid) => signalled.push(pid),
    scale: () => signalled.push(-1),
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, 'start_time_mismatch');
  assert.deepEqual(signalled, []);
  const foreign = stopSelectedEnvironment({
    owner: record,
    sessionRoot: sessions,
    session: {
      ...record,
      slotId: 'dev-3',
      namespace: 'offscreen-dev-9',
      checkoutPath: checkout,
      gamePort: record.ports.game,
      tiltPort: record.ports.tilt,
      pid: 5,
      processStartTicks: '100',
    },
    processDeps: alive,
    signal: (pid) => signalled.push(pid),
    scale: () => signalled.push(-1),
  });
  assert.equal(foreign.reason, 'slot_or_namespace_mismatch');
  mkdirSync(join(checkout, '.offscreen'), { recursive: true });
  writeFileSync(join(checkout, '.offscreen', 'dev-session.json'), '{');
  assert.throws(
    () =>
      adoptLegacyEnvironmentSession({
        worktree: checkout,
        owner: record,
        sessionRoot: sessions,
        processDeps: alive,
      }),
    (error) => error.id === 'corrupt-session',
  );
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('verified legacy session is copied and the original file stays', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-fu02-legacy-'));
  const root = mkdtempSync(join(tmpdir(), 'offscreen-fu02-'));
  const record = owner('dev-1', checkout);
  mkdirSync(join(checkout, '.offscreen'), { recursive: true });
  const legacy = {
    pid: 7,
    processStartTicks: '100',
    forwardPid: 8,
    forwardStartTicks: '100',
    slotId: 'dev-1',
    namespace: record.namespace,
    gamePort: record.ports.game,
    tiltPort: record.ports.tilt,
  };
  writeFileSync(
    join(checkout, '.offscreen', 'dev-session.json'),
    JSON.stringify(legacy),
  );
  const adopted = adoptLegacyEnvironmentSession({
    worktree: checkout,
    owner: record,
    sessionRoot: environmentSessionRoot(root),
    processDeps: alive,
  });
  assert.equal(adopted.slotId, 'dev-1');
  assert.equal(
    readFileSync(
      join(checkout, '.offscreen', 'dev-session.json'),
      'utf8',
    ).includes('dev-1'),
    true,
  );
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('authorized cutover preserves ids and a later edit blocks rollback', () => {
  const previous = process.env.OFFSCREEN_DEV_WORKTREE_REGISTRY;
  const root = mkdtempSync(join(tmpdir(), 'offscreen-fu02-live-'));
  process.env.OFFSCREEN_DEV_WORKTREE_REGISTRY = root;
  try {
    v1(root);
    assert.throws(
      () =>
        cutoverAuthorizedLiveRegistry(
          root,
          { ok: true, sessionsVerified: true },
          {},
        ),
      (error) => error.id === 'migration-unauthorized',
    );
    assert.throws(
      () => migrateRegistryV1ToV2(root, { authorizeCutover: true }),
      (error) => error.id === 'live-migration-refused',
    );
    const v2 = cutoverAuthorizedLiveRegistry(
      root,
      { ok: true, sessionsVerified: true },
      { authorizeLiveCutover: true },
    );
    assert.equal(
      v2.environmentsById['dev-1'].resourceUids.namespace,
      'uid-dev-1',
    );
    assert.equal(v2.defaultEnvironmentByCheckout['/canonical/a'], 'dev-1');
    writeRegistry(root, v2);
    v2.nextSequence = 99;
    writeRegistry(root, v2);
    assert.throws(
      () => rollbackLiveRegistryCutover(root),
      (error) => error.id === 'rollback-refused',
    );
  } finally {
    if (previous === undefined)
      delete process.env.OFFSCREEN_DEV_WORKTREE_REGISTRY;
    else process.env.OFFSCREEN_DEV_WORKTREE_REGISTRY = previous;
    rmSync(root, { recursive: true, force: true });
  }
});

test('explicit instance on unattached reservation refuses', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-fu02-unattached-'));
  writeRegistry(root, {
    version: 2,
    nextSequence: 2,
    environmentsById: {},
    defaultEnvironmentByCheckout: {},
  });
  const reserved = reserveUnattachedEnvironment(root, {
    canonicalizePath: (path) => path,
    isPortAvailable: () => true,
  });
  assert.throws(
    () =>
      resolveDevEnvironmentSelection({
        command: 'status',
        instance: reserved.slotId,
        worktree: '/canonical/a',
        registryRoot: root,
      }),
    (error) => error.id === 'unattached-environment',
  );
  rmSync(root, { recursive: true, force: true });
});

test('explicit instance from a foreign checkout refuses without registry mutation', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-fu02-'));
  v1(root);
  const before = readFileSync(join(root, 'owners.json'), 'utf8');
  assert.throws(
    () =>
      resolveDevEnvironmentSelection({
        command: 'up',
        instance: 'dev-2',
        worktree: '/canonical/a',
        registryRoot: root,
      }),
    (error) => error.id === 'foreign-checkout',
  );
  assert.equal(readFileSync(join(root, 'owners.json'), 'utf8'), before);
  rmSync(root, { recursive: true, force: true });
});

function sessionFor(record, extra = {}) {
  return {
    slotId: record.slotId,
    namespace: record.namespace,
    checkoutPath: record.worktreePath,
    gamePort: record.ports.game,
    tiltPort: record.ports.tilt,
    pid: 40,
    processStartTicks: '100',
    forwardPid: 41,
    forwardStartTicks: '100',
    consumerId: 'cursor-a',
    ...extra,
  };
}

test('owned park scales six roles, clears the reservation, and repeats cleanly', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-park-'));
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-reg-'));
  const record = {
    ...owner('dev-3', checkout),
    lease: { pid: 40, startTimeJiffies: '100', acquiredAt: 't' },
  };
  const sessions = environmentSessionRoot(root);
  writeEnvironmentSession(sessions, sessionFor(record));
  const scaled = [];
  const desired = {
    'game-web': 1,
    'game-api': 1,
    'game-authority': 1,
    'game-control': 1,
    'game-executor': 1,
    'game-relay': 1,
  };
  let lease = record.lease;
  const running = new Set([40, 41]);
  const stopping = {
    pidAlive: (pid) => running.has(pid),
    readStartTicks: () => '100',
  };
  const first = parkSelectedEnvironment({ portOccupied: () => false,
    owner: record,
    sessionRoot: sessions,
    processDeps: stopping,
    signal: (pid) => running.delete(pid),
    scaleRole: (_namespace, role) => {
      scaled.push(role);
      desired[role] = 0;
    },
    readDesiredReplicas: () => desired,
    clearReservation: () => {
      lease = null;
      record.lease = null;
    },
  });
  assert.equal(first.released, true);
  assert.equal(scaled.length, 6);
  assert.equal(lease, null);
  assert.equal(first.tenantIdentity.resourceUids.namespace, 'uid-dev-3');
  const second = parkSelectedEnvironment({ portOccupied: () => false,
    owner: record,
    sessionRoot: sessions,
    processDeps: stopping,
    signal: () => {
      throw new Error('repeat must not signal');
    },
    scaleRole: () => {
      throw new Error('repeat must not scale');
    },
    readDesiredReplicas: () => desired,
  });
  assert.equal(second.reason, 'already_parked');
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('one failed deployment keeps the reservation and session for retry', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-park-fail-'));
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-reg-'));
  const record = {
    ...owner('dev-4', checkout),
    lease: { pid: 40, startTimeJiffies: '100' },
  };
  const sessions = environmentSessionRoot(root);
  writeEnvironmentSession(sessions, sessionFor(record));
  const running = new Set([40, 41]);
  const result = parkSelectedEnvironment({ portOccupied: () => false,
    owner: record,
    sessionRoot: sessions,
    processDeps: {
      pidAlive: (pid) => running.has(pid),
      readStartTicks: () => '100',
    },
    signal: (pid) => running.delete(pid),
    scaleRole: (_namespace, role) => {
      if (role === 'game-executor') throw new Error('scale executor failed');
    },
    clearReservation: () => {
      throw new Error('reservation cleared');
    },
  });
  assert.equal(result.released, false);
  assert.equal(result.reason, 'scale_incomplete');
  assert.equal(readEnvironmentSession(sessions, 'dev-4').released, false);
  assert.equal(record.lease.pid, 40);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('stale process, foreign lease and foreign consumer do not scale', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-park-refuse-'));
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-reg-'));
  const record = {
    ...owner('dev-2', checkout),
    lease: { pid: 99, startTimeJiffies: '100' },
  };
  const sessions = environmentSessionRoot(root);
  writeEnvironmentSession(sessions, sessionFor(record));
  const scaled = [];
  const stale = parkSelectedEnvironment({ portOccupied: () => false,
    owner: { ...record, lease: { pid: 40, startTimeJiffies: '100' } },
    sessionRoot: sessions,
    processDeps: { pidAlive: () => true, readStartTicks: () => '404' },
    scaleRole: () => scaled.push('scaled'),
  });
  assert.equal(stale.reason, 'start_time_mismatch');
  const foreign = parkSelectedEnvironment({ portOccupied: () => false,
    owner: record,
    sessionRoot: sessions,
    processDeps: alive,
    scaleRole: () => scaled.push('scaled'),
  });
  assert.equal(foreign.reason, 'foreign_lease');
  const consumer = parkSelectedEnvironment({ portOccupied: () => false,
    owner: { ...record, lease: { pid: 40, startTimeJiffies: '100' } },
    sessionRoot: sessions,
    processDeps: alive,
    activeConsumer: 'cursor-b',
    scaleRole: () => scaled.push('scaled'),
  });
  assert.equal(consumer.reason, 'foreign_consumer');
  assert.deepEqual(scaled, []);

  const noopCheckout = mkdtempSync(join(tmpdir(), 'offscreen-park-noop-'));
  const noopRoot = mkdtempSync(join(tmpdir(), 'offscreen-park-reg-'));
  const noopRecord = {
    ...owner('dev-5', noopCheckout),
    lease: { pid: 40, startTimeJiffies: '100' },
  };
  const noopSessions = environmentSessionRoot(noopRoot);
  writeEnvironmentSession(noopSessions, sessionFor(noopRecord));
  const noop = parkSelectedEnvironment({ portOccupied: () => false,
    owner: noopRecord,
    sessionRoot: noopSessions,
    processDeps: alive,
    signal: () => {},
    scaleRole: () => scaled.push('scaled'),
    clearReservation: () => {
      throw new Error('reservation cleared');
    },
  });
  assert.equal(noop.reason, 'process-stop-incomplete');
  assert.equal(noop.released, false);
  assert.equal(readEnvironmentSession(noopSessions, 'dev-5').parked, false);

  const order = [];
  const ordered = new Set([40, 41]);
  const orderedResult = parkSelectedEnvironment({ portOccupied: () => false,
    owner: { ...record, lease: { pid: 40, startTimeJiffies: '100' } },
    sessionRoot: sessions,
    processDeps: {
      pidAlive: (pid) => ordered.has(pid),
      readStartTicks: () => '100',
    },
    signal: (pid, sig) => {
      order.push(pid);
      if (sig === 'SIGTERM' && pid === 40) ordered.delete(40);
    },
    scaleRole: () => scaled.push('scaled'),
  });
  assert.deepEqual(order, [40, 41, 41]);
  assert.equal(orderedResult.reason, 'process-stop-incomplete');
  assert.equal(ordered.has(41), true);
  rmSync(noopRoot, { recursive: true, force: true });
  rmSync(noopCheckout, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('park kills a tilt process that ignores SIGTERM and then scales six roles', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-kill-'));
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-park-kill-src-'));
  const sessions = environmentSessionRoot(root);
  const record = {
    ...owner('dev-5', checkout),
    lease: { pid: 50, startTimeJiffies: '100' },
  };
  writeEnvironmentSession(sessions, {
    ...sessionFor(record),
    pid: 50,
  });
  const alive = new Set([50]);
  const signals = [];
  const scaled = [];
  const result = parkSelectedEnvironment({
    owner: record,
    sessionRoot: sessions,
    processDeps: {
      pidAlive: (pid) => alive.has(pid),
      readStartTicks: () => '100',
      sleep: () => {},
    },
    signal: (pid, sig) => {
      signals.push(sig);
      if (sig === 'SIGKILL') alive.delete(pid);
    },
    scaleRole: (_namespace, role) => scaled.push(role),
    readDesiredReplicas: () =>
      Object.fromEntries(scaled.map((role) => [role, 0])),
    portOccupied: () => false,
  });
  assert.equal(result.ok, true);
  assert.equal(result.released, true);
  assert.deepEqual(signals, ['SIGTERM', 'SIGKILL']);
  assert.equal(scaled.length, 6);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('park does not SIGKILL a reused PID after the polite wait', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-reuse-'));
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-park-reuse-src-'));
  const sessions = environmentSessionRoot(root);
  const record = {
    ...owner('dev-5', checkout),
    lease: { pid: 50, startTimeJiffies: '100' },
  };
  writeEnvironmentSession(sessions, {
    ...sessionFor(record),
    pid: 50,
    forwardPid: null,
    forwardStartTicks: null,
  });
  let reads = 0;
  const signals = [];
  const scaled = [];
  const result = parkSelectedEnvironment({
    owner: record,
    sessionRoot: sessions,
    processDeps: {
      pidAlive: () => true,
      readStartTicks: () => {
        reads += 1;
        // The polite wait still sees the owned start time. The next read is a reused PID.
        return reads > 43 ? '999' : '100';
      },
      sleep: () => {},
    },
    signal: (_pid, sig) => signals.push(sig),
    scaleRole: (_namespace, role) => scaled.push(role),
    readDesiredReplicas: () =>
      Object.fromEntries(scaled.map((role) => [role, 0])),
    portOccupied: () => false,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(signals, ['SIGTERM']);
  assert.equal(scaled.length, 6);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('park waits through a slow forwarder exit before scaling', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-slow-'));
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-park-slow-src-'));
  const sessions = environmentSessionRoot(root);
  const record = {
    ...owner('dev-5', checkout),
    lease: { pid: 50, startTimeJiffies: '100' },
  };
  writeEnvironmentSession(sessions, {
    ...sessionFor(record),
    pid: 50,
    forwardPid: 51,
  });
  const alive = new Set([50, 51]);
  let polls = 0;
  const scaled = [];
  const result = parkSelectedEnvironment({
    owner: record,
    sessionRoot: sessions,
    processDeps: {
      pidAlive: (pid) => alive.has(pid),
      readStartTicks: () => '100',
      sleep: () => {
        polls += 1;
        if (polls >= 3) alive.delete(51);
      },
    },
    signal: (pid) => {
      if (pid === 50) alive.delete(50);
    },
    scaleRole: (_namespace, role) => scaled.push(role),
    readDesiredReplicas: () =>
      Object.fromEntries(scaled.map((role) => [role, 0])),
    portOccupied: () => false,
  });
  assert.equal(result.ok, true);
  assert.equal(result.released, true);
  assert.equal(alive.has(51), false);
  assert.equal(scaled.length, 6);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('park releases only after both processes exit and a free port, and never signals the other environment', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-pair-'));
  const checkoutA = mkdtempSync(join(tmpdir(), 'offscreen-park-a-'));
  const checkoutB = mkdtempSync(join(tmpdir(), 'offscreen-park-b-'));
  const sessions = environmentSessionRoot(root);
  const recordA = {
    ...owner('dev-5', checkoutA),
    lease: { pid: 50, startTimeJiffies: '100' },
  };
  const recordB = {
    ...owner('dev-6', checkoutB),
    lease: { pid: 60, startTimeJiffies: '200' },
  };
  writeEnvironmentSession(sessions, {
    ...sessionFor(recordA),
    pid: 50,
    forwardPid: 51,
  });
  writeEnvironmentSession(sessions, {
    ...sessionFor(recordB),
    pid: 60,
    processStartTicks: '200',
    forwardPid: 61,
    forwardStartTicks: '200',
  });
  const alive = new Set([50, 51, 60, 61]);
  const signalled = [];
  const listening = { current: true };
  const desired = {
    'game-web': 1,
    'game-api': 1,
    'game-authority': 1,
    'game-control': 1,
    'game-executor': 1,
    'game-relay': 1,
  };
  const deps = {
    pidAlive: (pid) => alive.has(pid),
    readStartTicks: (pid) => (pid === 60 || pid === 61 ? '200' : '100'),
  };
  const held = parkSelectedEnvironment({
    owner: recordA,
    sessionRoot: sessions,
    processDeps: deps,
    signal: (pid) => {
      signalled.push(pid);
      alive.delete(pid);
    },
    portOccupied: () => listening.current,
    scaleRole: () => {
      throw new Error('scaled while listening');
    },
  });
  assert.deepEqual(signalled, [50, 51]);
  assert.equal(held.reason, 'conflicting_listener');
  assert.equal(held.released, false);
  listening.current = false;
  const released = parkSelectedEnvironment({
    owner: recordA,
    sessionRoot: sessions,
    processDeps: deps,
    signal: (pid) => signalled.push(pid),
    portOccupied: () => false,
    scaleRole: (_namespace, role) => {
      desired[role] = 0;
    },
    readDesiredReplicas: () => desired,
    clearReservation: () => {
      recordA.lease = null;
    },
  });
  assert.equal(released.reason, 'parked');
  assert.deepEqual(signalled, [50, 51]);
  assert.equal(alive.has(60) && alive.has(61), true);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkoutA, { recursive: true, force: true });
  rmSync(checkoutB, { recursive: true, force: true });
});

test('park records signal-failed when SIGTERM throws and retains reservation without scaling', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-sigterm-'));
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-park-sigterm-src-'));
  const sessions = environmentSessionRoot(root);
  const record = {
    ...owner('dev-5', checkout),
    lease: { pid: 50, startTimeJiffies: '100' },
  };
  writeEnvironmentSession(sessions, { ...sessionFor(record), pid: 50 });
  const processState = { alive: true, startTicks: '100' };
  const scaled = [];
  const result = parkSelectedEnvironment({ portOccupied: () => false,
    owner: record,
    sessionRoot: sessions,
    processDeps: {
      pidAlive: () => processState.alive,
      readStartTicks: () => processState.startTicks,
      sleep: () => {},
    },
    signal: (_pid, sig) => {
      if (sig === 'SIGTERM') throw new Error('injected signal failure');
    },
    scaleRole: () => scaled.push('scaled'),
    clearReservation: () => {
      throw new Error('reservation cleared');
    },
  });
  assert.equal(result.reason, 'signal-failed');
  assert.equal(result.released, false);
  assert.equal(result.scaled, false);
  assert.equal(result.signalled, false);
  assert.deepEqual(scaled, []);
  assert.equal(record.lease.pid, 50);
  const persisted = readEnvironmentSession(sessions, 'dev-5');
  assert.equal(persisted.parkIncomplete, true);
  assert.equal(persisted.processesStopped, false);
  assert.equal(persisted.parked, false);
  assert.equal(persisted.released, false);
  assert.equal(persisted.parkError, undefined);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('park records signal-failed when SIGKILL throws after the polite wait', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-sigkill-'));
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-park-sigkill-src-'));
  const sessions = environmentSessionRoot(root);
  const record = {
    ...owner('dev-5', checkout),
    lease: { pid: 50, startTimeJiffies: '100' },
  };
  writeEnvironmentSession(sessions, { ...sessionFor(record), pid: 50 });
  const processState = { alive: true, startTicks: '100' };
  const scaled = [];
  const signals = [];
  const result = parkSelectedEnvironment({ portOccupied: () => false,
    owner: record,
    sessionRoot: sessions,
    processDeps: {
      pidAlive: () => processState.alive,
      readStartTicks: () => processState.startTicks,
      sleep: () => {},
    },
    signal: (pid, sig) => {
      signals.push(sig);
      if (sig === 'SIGKILL') throw new Error('injected kill failure');
    },
    scaleRole: () => scaled.push('scaled'),
  });
  assert.equal(result.reason, 'signal-failed');
  assert.equal(result.released, false);
  assert.deepEqual(signals, ['SIGTERM', 'SIGKILL']);
  assert.equal(result.signalled, true);
  assert.deepEqual(scaled, []);
  assert.equal(readEnvironmentSession(sessions, 'dev-5').parkIncomplete, true);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('park records process-stop-incomplete when owned process survives SIGKILL', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-survive-'));
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-park-survive-src-'));
  const sessions = environmentSessionRoot(root);
  const record = {
    ...owner('dev-5', checkout),
    lease: { pid: 50, startTimeJiffies: '100' },
  };
  writeEnvironmentSession(sessions, { ...sessionFor(record), pid: 50 });
  const processState = { alive: true, startTicks: '100' };
  const scaled = [];
  const result = parkSelectedEnvironment({ portOccupied: () => false,
    owner: record,
    sessionRoot: sessions,
    processDeps: {
      pidAlive: () => processState.alive,
      readStartTicks: () => processState.startTicks,
      sleep: () => {},
    },
    signal: () => {},
    scaleRole: () => scaled.push('scaled'),
  });
  assert.equal(result.reason, 'process-stop-incomplete');
  assert.equal(result.released, false);
  assert.deepEqual(scaled, []);
  assert.equal(processState.alive, true);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('park does not signal a PID reused immediately before SIGTERM', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-pre-signal-reuse-'));
  const checkout = mkdtempSync(
    join(tmpdir(), 'offscreen-park-pre-signal-reuse-src-'),
  );
  const sessions = environmentSessionRoot(root);
  const record = {
    ...owner('dev-5', checkout),
    lease: { pid: 50, startTimeJiffies: '100' },
  };
  writeEnvironmentSession(sessions, {
    ...sessionFor(record),
    pid: 50,
    forwardPid: null,
    forwardStartTicks: null,
  });
  const processState = { alive: true, startTicks: '100', reused: false };
  let startReads = 0;
  const signals = [];
  const scaled = [];
  const result = parkSelectedEnvironment({
    owner: record,
    sessionRoot: sessions,
    processDeps: {
      pidAlive: () => processState.alive,
      readStartTicks: (pid) => {
        if (pid !== 50) return '100';
        startReads += 1;
        if (startReads === 3) processState.reused = true;
        return processState.reused ? '999' : processState.startTicks;
      },
      sleep: () => {},
    },
    signal: (pid, sig) => {
      signals.push({ pid, sig });
    },
    scaleRole: (_namespace, role) => scaled.push(role),
    readDesiredReplicas: () =>
      Object.fromEntries(scaled.map((role) => [role, 0])),
    portOccupied: () => false,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(signals, []);
  assert.equal(scaled.length, 6);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('park signal failure leaves a foreign peer process untouched', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-park-signal-foreign-'));
  const checkoutA = mkdtempSync(join(tmpdir(), 'offscreen-park-signal-a-'));
  const checkoutB = mkdtempSync(join(tmpdir(), 'offscreen-park-signal-b-'));
  const sessions = environmentSessionRoot(root);
  const recordA = {
    ...owner('dev-5', checkoutA),
    lease: { pid: 50, startTimeJiffies: '100' },
  };
  const recordB = {
    ...owner('dev-6', checkoutB),
    lease: { pid: 60, startTimeJiffies: '200' },
  };
  writeEnvironmentSession(sessions, { ...sessionFor(recordA), pid: 50 });
  writeEnvironmentSession(sessions, {
    ...sessionFor(recordB),
    pid: 60,
    processStartTicks: '200',
  });
  const processState = {
    alive: new Set([50, 60]),
    startTicks: (pid) => (pid === 60 ? '200' : '100'),
  };
  const foreignSignals = [];
  const scaled = [];
  const failed = parkSelectedEnvironment({ portOccupied: () => false,
    owner: recordA,
    sessionRoot: sessions,
    processDeps: {
      pidAlive: (pid) => processState.alive.has(pid),
      readStartTicks: (pid) => processState.startTicks(pid),
      sleep: () => {},
    },
    signal: (pid, sig) => {
      if (pid === 60) foreignSignals.push(sig);
      if (pid === 50 && sig === 'SIGTERM') throw new Error('injected');
    },
    scaleRole: () => scaled.push('scaled'),
  });
  assert.equal(failed.reason, 'signal-failed');
  assert.deepEqual(foreignSignals, []);
  assert.deepEqual(scaled, []);
  assert.equal(processState.alive.has(60), true);
  assert.equal(recordB.lease.pid, 60);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkoutA, { recursive: true, force: true });
  rmSync(checkoutB, { recursive: true, force: true });
});

test('atomic session write replaces an existing slot file with mode 0600', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-atomic-'));
  const sessions = environmentSessionRoot(root);
  const record = owner('dev-1', '/canonical/a');
  const first = { ...sessionFor(record), pid: 10, marker: 'first' };
  writeEnvironmentSession(sessions, first);
  assert.equal(readEnvironmentSession(sessions, 'dev-1').marker, 'first');
  assert.equal(
    devSessionJsonFileMode(environmentSessionPath(sessions, 'dev-1')),
    DEV_SESSION_JSON_FILE_MODE,
  );
  writeEnvironmentSession(sessions, { ...first, pid: 11, marker: 'second' });
  const updated = readEnvironmentSession(sessions, 'dev-1');
  assert.equal(updated.pid, 11);
  assert.equal(updated.marker, 'second');
  assert.equal(
    readFileSync(environmentSessionPath(sessions, 'dev-1'), 'utf8'),
    `${JSON.stringify(updated)}\n`,
  );
  const temps = readdirSync(sessions).filter((name) => name.includes('.tmp'));
  assert.deepEqual(temps, []);
  rmSync(root, { recursive: true, force: true });
});

test('injected session write or rename failure keeps the prior valid file', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-atomic-fail-'));
  const file = join(root, 'dev-2.json');
  const prior = { slotId: 'dev-2', pid: 20, namespace: 'offscreen-dev-2' };
  writeDevSessionJsonAtomically(file, prior);
  const before = readFileSync(file, 'utf8');
  assert.throws(
    () =>
      writeDevSessionJsonAtomically(
        file,
        { slotId: 'dev-2', pid: 99 },
        {
          writePayload: () => {
            throw new Error('injected write failure');
          },
        },
      ),
    /injected write failure/,
  );
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.deepEqual(
    readdirSync(root).filter((name) => name.includes('.tmp')),
    [],
  );
  assert.throws(
    () =>
      writeDevSessionJsonAtomically(
        file,
        { slotId: 'dev-2', pid: 99 },
        {
          finalize: () => {
            throw new Error('injected rename failure');
          },
        },
      ),
    /injected rename failure/,
  );
  assert.equal(readFileSync(file, 'utf8'), before);
  rmSync(root, { recursive: true, force: true });
});

test('concurrent readers see only complete session JSON during atomic replace', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-atomic-read-'));
  const sessions = environmentSessionRoot(root);
  const record = owner('dev-3', '/canonical/c');
  writeEnvironmentSession(sessions, { ...sessionFor(record), pid: 30 });
  const dest = environmentSessionPath(sessions, 'dev-3');
  let readsDuringReplace = 0;
  let corruptReads = 0;
  writeDevSessionJsonAtomically(
    dest,
    { ...sessionFor(record), pid: 31 },
    {
      finalize: (temp, target) => {
        for (let attempt = 0; attempt < 200; attempt += 1) {
          if (!existsSync(target)) continue;
          try {
            const parsed = JSON.parse(readFileSync(target, 'utf8'));
            if (
              parsed.slotId !== 'dev-3' ||
              (parsed.pid !== 30 && parsed.pid !== 31)
            ) {
              corruptReads += 1;
            }
            readsDuringReplace += 1;
          } catch {
            corruptReads += 1;
          }
        }
        renameSync(temp, target);
        chmodSync(target, DEV_SESSION_JSON_FILE_MODE);
      },
    },
  );
  assert.ok(readsDuringReplace > 0);
  assert.equal(corruptReads, 0);
  assert.equal(readEnvironmentSession(sessions, 'dev-3').pid, 31);
  rmSync(root, { recursive: true, force: true });
});

// ---- DER-E1-01 T01: shared process/session authority ----

test('observeProcessIncarnation table: absent, owned, gone, reused, unknown', () => {
  const obs = (record, deps) => observeProcessIncarnation(record, deps);
  const up = (ticks) => ({ pidAlive: () => true, readStartTicks: () => ticks });
  const rows = [
    [{}, up('1'), 'absent'],
    [{ pid: null, processStartTicks: null }, up('1'), 'absent'],
    [{ pid: 5, processStartTicks: '100' }, up('100'), 'owned'],
    [{ pid: 5, processStartTicks: '100' }, up('101'), 'reused'],
    [{ pid: 5, processStartTicks: '100' }, { pidAlive: () => false }, 'gone'],
    // unreadable ticks with the PID still present is unknown, never gone
    [{ pid: 5, processStartTicks: '100' }, up(null), 'unknown'],
    // denied probe is unknown
    [{ pid: 5, processStartTicks: '100' }, { pidAlive: () => null }, 'unknown'],
    [
      { pid: 5, processStartTicks: '100' },
      {
        pidAlive: () => {
          throw new Error('EPERM');
        },
      },
      'unknown',
    ],
    // malformed pairs: one half, non-canonical ticks, non-integer pid
    [{ pid: 5, processStartTicks: null }, up('100'), 'unknown'],
    [{ pid: null, processStartTicks: '100' }, up('100'), 'unknown'],
    [{ pid: 5, processStartTicks: '0100' }, up('100'), 'unknown'],
    [{ pid: 5, processStartTicks: 100 }, up('100'), 'unknown'],
    [{ pid: '5', processStartTicks: '100' }, up('100'), 'unknown'],
    [{ pid: -1, processStartTicks: '100' }, up('100'), 'unknown'],
  ];
  for (const [record, deps, state] of rows) {
    assert.equal(obs(record, deps).state, state, JSON.stringify(record));
  }
  // Ticks unavailable: only a confirmed second absence becomes gone.
  let probes = 0;
  const vanishing = obs(
    { pid: 5, processStartTicks: '100' },
    { pidAlive: () => (probes += 1) === 1, readStartTicks: () => null },
  );
  assert.equal(vanishing.state, 'gone');
  assert.equal(probes, 2);
  const shape = obs({ pid: 5, processStartTicks: '100' }, up('100'));
  assert.deepEqual(Object.keys(shape).sort(), [
    'pid',
    'processStartTicks',
    'reason',
    'state',
  ]);
});

test('probeProcessExists: ESRCH false, EPERM null, success true, invalid pid rejected', () => {
  const kill = (code) => () => {
    if (code) throw Object.assign(new Error(code), { code });
  };
  assert.equal(probeProcessExists(7, { kill: kill(null) }), true);
  assert.equal(probeProcessExists(7, { kill: kill('ESRCH') }), false);
  assert.equal(probeProcessExists(7, { kill: kill('EPERM') }), null);
  assert.equal(probeProcessExists(7, { kill: kill('EIO') }), null);
  for (const bad of [0, -3, 1.5, '7', null, undefined, NaN])
    assert.throws(() => probeProcessExists(bad, { kill: kill(null) }), RangeError);
});

function v2Owner(slot, checkout, extra = {}) {
  return { ...owner(slot, checkout), ...extra };
}

function activeSession(record, extra = {}) {
  return sessionFor(record, {
    startedAt: '2026-11-29T00:00:00.000Z',
    parked: false,
    released: false,
    ...extra,
  });
}

const procs = (map) => ({
  pidAlive: (pid) => map.has(pid),
  readStartTicks: (pid) => map.get(pid) ?? null,
});

test('observeV2SessionOwnership admits a null-lease active session with the exact incarnation', () => {
  const record = v2Owner('dev-3', '/canonical/a');
  const result = observeV2SessionOwnership({
    owner: record,
    session: activeSession(record),
    processDeps: procs(new Map([[40, '100'], [41, '100']])),
    checkout: '/canonical/a',
  });
  assert.equal(result.state, 'active');
  assert.equal(result.processesStopped, false);
  assert.deepEqual(result.incarnation, {
    slotId: 'dev-3',
    namespace: 'offscreen-dev-3',
    checkoutPath: '/canonical/a',
    gamePort: 13003,
    tiltPort: 14003,
    pid: 40,
    processStartTicks: '100',
    startedAt: '2026-11-29T00:00:00.000Z',
  });
  assert.deepEqual(Object.keys(result).sort(), [
    'forward',
    'incarnation',
    'processesStopped',
    'reason',
    'state',
    'tilt',
  ]);
  // Forwarder absent or positively gone is still active.
  const noForward = observeV2SessionOwnership({
    owner: record,
    session: activeSession(record, { forwardPid: null, forwardStartTicks: null }),
    processDeps: procs(new Map([[40, '100']])),
  });
  assert.equal(noForward.state, 'active');
  const goneForward = observeV2SessionOwnership({
    owner: record,
    session: activeSession(record),
    processDeps: procs(new Map([[40, '100']])),
  });
  assert.equal(goneForward.state, 'active');
});

test('observeV2SessionOwnership refuses conflicting identity, scope and flags', () => {
  const record = v2Owner('dev-3', '/canonical/a');
  const live = procs(new Map([[40, '100'], [41, '100']]));
  const observe = (overrides = {}, sessionExtra = {}, input = {}) =>
    observeV2SessionOwnership({
      owner: { ...record, ...overrides },
      session: activeSession(record, sessionExtra),
      processDeps: live,
      ...input,
    });
  const cases = {
    'lease-pid': observe({ lease: { pid: 99, startTimeJiffies: 100 } }),
    'lease-ticks': observe({ lease: { pid: 40, startTimeJiffies: 999 } }),
    'identity-pid': observe({
      processIdentity: { pid: 99, startTimeJiffies: 100 },
    }),
    'identity-ticks': observe({
      processIdentity: { pid: 40, startTimeJiffies: 7 },
    }),
    checkout: observe({}, {}, { checkout: '/canonical/other' }),
    'session-checkout': observe({}, { checkoutPath: '/canonical/other' }),
    namespace: observe({}, { namespace: 'offscreen-dev-9' }),
    'owner-namespace': observe({ namespace: 'offscreen-dev-9' }),
    slot: observe({}, { slotId: 'dev-4' }),
    'game-port': observe({}, { gamePort: 1 }),
    'tilt-port': observe({}, { tiltPort: '14003' }),
    cluster: observe({ cluster: 'kind-other' }),
    unattached: observe({ worktreePath: null }),
    parkedFlag: observe({}, { parked: true }),
    stoppedFlag: observe({}, { stopped: true }),
    badFlag: observe({}, { parked: 'no' }),
    parkIncomplete: observe({}, { parkIncomplete: true }),
    'bad-lease-shape': observe({ lease: { pid: 40 } }),
  };
  for (const [name, result] of Object.entries(cases)) {
    assert.notEqual(result.state, 'active', name);
    assert.equal(result.processesStopped, false, name);
  }
  for (const name of [
    'lease-pid',
    'lease-ticks',
    'identity-pid',
    'identity-ticks',
    'checkout',
    'session-checkout',
    'namespace',
    'owner-namespace',
    'slot',
    'game-port',
    'tilt-port',
    'cluster',
    'unattached',
    'badFlag',
    'bad-lease-shape',
  ])
    assert.equal(cases[name].state, 'conflict', name);
  // Matching non-null lease and processIdentity (numeric ticks) are admitted.
  assert.equal(
    observe({
      lease: { pid: 40, startTimeJiffies: 100, acquiredAt: 't' },
      processIdentity: { pid: 40, startTimeJiffies: 100 },
    }).state,
    'active',
  );
  // Reused forwarder or Tilt is never active.
  const reusedForward = observeV2SessionOwnership({
    owner: record,
    session: activeSession(record),
    processDeps: procs(new Map([[40, '100'], [41, '555']])),
  });
  assert.equal(reusedForward.state, 'conflict');
  const unknownForward = observeV2SessionOwnership({
    owner: record,
    session: activeSession(record),
    processDeps: {
      pidAlive: () => true,
      readStartTicks: (pid) => (pid === 40 ? '100' : null),
    },
  });
  assert.equal(unknownForward.state, 'unknown');
  const reusedTilt = observeV2SessionOwnership({
    owner: record,
    session: activeSession(record),
    processDeps: procs(new Map([[40, '9'], [41, '100']])),
  });
  assert.equal(reusedTilt.state, 'conflict');
});

test('observeV2SessionOwnership absent, inactive and parked states', () => {
  const record = v2Owner('dev-3', '/canonical/a');
  const none = observeV2SessionOwnership({
    owner: record,
    session: null,
    processDeps: procs(new Map()),
  });
  assert.equal(none.state, 'absent');
  assert.equal(none.processesStopped, false);
  const legacyOnly = observeV2SessionOwnership({
    owner: { ...record, lease: { pid: 40, startTimeJiffies: 100 } },
    session: null,
    processDeps: procs(new Map()),
  });
  assert.equal(legacyOnly.state, 'conflict');
  const inactive = observeV2SessionOwnership({
    owner: record,
    session: activeSession(record),
    processDeps: procs(new Map()),
  });
  assert.equal(inactive.state, 'inactive');
  assert.equal(inactive.processesStopped, true);
  const needsCleanup = observeV2SessionOwnership({
    owner: record,
    session: activeSession(record),
    processDeps: procs(new Map([[41, '100']])),
  });
  assert.equal(needsCleanup.state, 'inactive');
  assert.equal(needsCleanup.processesStopped, false);
  const parkedSession = activeSession(record, {
    stopped: true,
    parked: true,
    released: true,
    parkIncomplete: false,
  });
  const parked = observeV2SessionOwnership({
    owner: record,
    session: parkedSession,
    processDeps: procs(new Map()),
  });
  assert.equal(parked.state, 'parked');
  assert.equal(parked.processesStopped, true);
  // Historical PID reuse is only evidence the old incarnation is gone.
  const reusedParked = observeV2SessionOwnership({
    owner: record,
    session: parkedSession,
    processDeps: procs(new Map([[40, '999'], [41, '999']])),
  });
  assert.equal(reusedParked.state, 'parked');
  const liveParked = observeV2SessionOwnership({
    owner: record,
    session: parkedSession,
    processDeps: procs(new Map([[41, '100']])),
  });
  assert.equal(liveParked.state, 'conflict');
  assert.equal(liveParked.processesStopped, false);
  const unreadable = observeV2SessionOwnership({
    owner: record,
    session: parkedSession,
    processDeps: { pidAlive: () => true, readStartTicks: () => null },
  });
  assert.equal(unreadable.state, 'unknown');
  assert.equal(unreadable.processesStopped, false);
});

function pendingFor(record, session, overrides = {}) {
  return {
    format: 1,
    attemptId: randomUUID(),
    kind: 'tilt',
    scope: {
      slotId: record.slotId,
      namespace: record.namespace,
      cluster: 'kind-offscreen-dev',
      checkoutPath: record.worktreePath,
      gamePort: record.ports.game,
      tiltPort: record.ports.tilt,
    },
    startedAt: session.startedAt,
    prior: 'existing',
    child: null,
    ...overrides,
  };
}

function absentStub(record, startedAt) {
  return {
    slotId: record.slotId,
    namespace: record.namespace,
    checkoutPath: record.worktreePath,
    gamePort: record.ports.game,
    tiltPort: record.ports.tilt,
    pid: null,
    processStartTicks: null,
    forwardPid: null,
    forwardStartTicks: null,
    startedAt,
    parked: false,
    released: false,
    parkIncomplete: true,
  };
}

test('observeV2SessionOwnership never admits a pending spawn and flags malformed metadata', () => {
  const record = v2Owner('dev-3', '/canonical/a');
  const deps = procs(new Map([[40, '100'], [41, '100']]));
  const base = activeSession(record);
  const parkedBase = activeSession(record, {
    stopped: true,
    parked: true,
    released: true,
  });
  const stub = absentStub(record, '2026-11-29T01:00:00.000Z');
  const fixtures = {
    'active base': { ...base, pendingSpawn: pendingFor(record, base) },
    'parked base': {
      ...parkedBase,
      pendingSpawn: pendingFor(record, parkedBase, { child: { pid: 77, processStartTicks: '5' } }),
    },
    'forward on active base': {
      ...base,
      pendingSpawn: pendingFor(record, base, { kind: 'forward' }),
    },
    'absent stub': {
      ...stub,
      pendingSpawn: pendingFor(record, stub, { prior: 'absent' }),
    },
  };
  for (const [name, session] of Object.entries(fixtures)) {
    const result = observeV2SessionOwnership({ owner: record, session, processDeps: deps });
    assert.equal(result.state, 'unknown', name);
    assert.equal(result.reason, 'pending-spawn', name);
    assert.equal(result.processesStopped, false, name);
    assert.doesNotThrow(() => validatePendingSpawn(session, record), name);
  }
  const good = pendingFor(record, base);
  const malformed = {
    null: null,
    string: 'x',
    array: [],
    'extra key': { ...good, extra: 1 },
    'missing key': (({ child: _c, ...rest }) => rest)(good),
    format: { ...good, format: 2 },
    attempt: { ...good, attemptId: 'not-a-uuid' },
    kind: { ...good, kind: 'both' },
    prior: { ...good, prior: 'maybe' },
    startedAt: { ...good, startedAt: 'yesterday' },
    child: { ...good, child: { pid: 5 } },
    'child ticks': { ...good, child: { pid: 5, processStartTicks: '05' } },
    'scope foreign': { ...good, scope: { ...good.scope, slotId: 'dev-9' } },
    'scope port': { ...good, scope: { ...good.scope, gamePort: 1 } },
    'scope cluster': { ...good, scope: { ...good.scope, cluster: 'kind-x' } },
    'scope extra': { ...good, scope: { ...good.scope, extra: 1 } },
    'absent + forward': { ...good, prior: 'absent', kind: 'forward' },
    'absent over real base': { ...good, prior: 'absent' },
    'forward startedAt differs': {
      ...good,
      kind: 'forward',
      startedAt: '2026-01-01T00:00:00.000Z',
    },
  };
  for (const [name, pendingSpawn] of Object.entries(malformed)) {
    const result = observeV2SessionOwnership({
      owner: record,
      session: { ...base, pendingSpawn },
      processDeps: deps,
    });
    assert.equal(result.state, 'unknown', name);
    assert.equal(result.reason, 'corrupt-pending-spawn', name);
    assert.throws(
      () => validatePendingSpawn({ ...base, pendingSpawn }),
      (e) => e.id === 'corrupt-session' || e.code === 'corrupt-session' || /pendingSpawn/.test(e.message),
      name,
    );
  }
  // forward requires an exact Tilt base
  const noTilt = { ...base, pid: null, processStartTicks: null };
  assert.throws(() =>
    validatePendingSpawn({
      ...noTilt,
      pendingSpawn: pendingFor(record, noTilt, { kind: 'forward' }),
    }),
  );
  // Pending scope that does not match the attached owner is unknown/corrupt.
  const other = v2Owner('dev-3', '/canonical/b');
  assert.equal(
    observeV2SessionOwnership({
      owner: other,
      session: fixtures['active base'],
      processDeps: deps,
    }).reason,
    'corrupt-pending-spawn',
  );
});

function pendingRig(prefix, kind) {
  const checkout = mkdtempSync(join(tmpdir(), `${prefix}-src-`));
  const root = mkdtempSync(join(tmpdir(), `${prefix}-reg-`));
  const record = { ...owner('dev-3', checkout), lease: null };
  const sessions = environmentSessionRoot(root);
  const base = activeSession(record);
  const parkedBase = activeSession(record, {
    stopped: true,
    parked: true,
    released: true,
  });
  const chosen = {
    active: base,
    parked: parkedBase,
    absent: absentStub(record, '2026-11-29T01:00:00.000Z'),
  }[kind];
  const session = {
    ...chosen,
    pendingSpawn: pendingFor(record, chosen, {
      prior: kind === 'absent' ? 'absent' : 'existing',
    }),
  };
  writeEnvironmentSession(sessions, session);
  const file = environmentSessionPath(sessions, 'dev-3');
  return {
    record,
    sessions,
    session,
    file,
    bytes: readFileSync(file, 'utf8'),
    cleanup: () => {
      rmSync(root, { recursive: true, force: true });
      rmSync(checkout, { recursive: true, force: true });
    },
  };
}

test('park, stop and adoption refuse a pending spawn without signal, scale or write', () => {
  for (const kind of ['active', 'parked', 'absent']) {
    const rig = pendingRig(`offscreen-pending-${kind}`, kind);
    const events = [];
    const trap = {
      signal: () => events.push('signal'),
      scale: () => events.push('scale'),
      scaleRole: () => events.push('scale'),
      clearReservation: () => events.push('clear'),
      parkAgentWorker: () => {
        events.push('agent');
        return { ok: true };
      },
    };
    const live = procs(new Map([[40, '100'], [41, '100']]));
    const parkRead = parkSelectedEnvironment({ portOccupied: () => false,
      owner: rig.record,
      sessionRoot: rig.sessions,
      processDeps: live,
      readDesiredReplicas: () => {
        events.push('read');
        return Object.fromEntries(PARKED.map((r) => [r, 0]));
      },
      ...trap,
    });
    assert.equal(parkRead.ok, false, kind);
    assert.equal(parkRead.reason, 'pending_spawn', kind);
    assert.equal(parkRead.released, false);
    const parkInjected = parkSelectedEnvironment({ portOccupied: () => false,
      owner: rig.record,
      sessionRoot: rig.sessions,
      session: rig.session,
      processDeps: { pidAlive: () => false, readStartTicks: () => null },
      ...trap,
    });
    assert.equal(parkInjected.reason, 'pending_spawn', kind);
    const stop = stopSelectedEnvironment({
      owner: rig.record,
      sessionRoot: rig.sessions,
      processDeps: live,
      ...trap,
    });
    assert.equal(stop.ok, false, kind);
    assert.equal(stop.reason, 'pending_spawn', kind);
    assert.equal(stop.signalled, false);
    assert.equal(stop.scaled, false);
    assert.deepEqual(events, [], kind);
    assert.equal(readFileSync(rig.file, 'utf8'), rig.bytes, kind);
    rig.cleanup();
  }
});

const PARKED = [
  'game-web',
  'game-api',
  'game-authority',
  'game-control',
  'game-executor',
  'game-relay',
];

test('legacy adoption refuses to replace a pending record or an unverifiable session', () => {
  for (const kind of ['active', 'parked', 'absent']) {
    const rig = pendingRig(`offscreen-adopt-pending-${kind}`, kind);
    mkdirSync(join(rig.record.worktreePath, '.offscreen'), { recursive: true });
    writeFileSync(
      join(rig.record.worktreePath, '.offscreen', 'dev-session.json'),
      JSON.stringify(sessionFor(rig.record)),
    );
    assert.throws(
      () =>
        adoptLegacyEnvironmentSession({
          worktree: rig.record.worktreePath,
          owner: rig.record,
          sessionRoot: rig.sessions,
          processDeps: alive,
        }),
      (error) => error.id === 'pending-spawn' || /pending spawn/.test(error.message),
      kind,
    );
    assert.equal(readFileSync(rig.file, 'utf8'), rig.bytes, kind);
    // Corrupt existing file cannot be proven non-pending either.
    writeFileSync(rig.file, '{not json');
    assert.throws(() =>
      adoptLegacyEnvironmentSession({
        worktree: rig.record.worktreePath,
        owner: rig.record,
        sessionRoot: rig.sessions,
        processDeps: alive,
      }),
    );
    assert.equal(readFileSync(rig.file, 'utf8'), '{not json');
    rig.cleanup();
  }
});

test('session state distinguishes ENOENT missing from unreadable and corrupt', () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-state-'));
  assert.deepEqual(readEnvironmentSessionState(root, 'dev-3'), { state: 'missing' });
  assert.equal(readEnvironmentSession(root, 'dev-3'), null);
  // A directory at the session path is an I/O error, not absence.
  mkdirSync(environmentSessionPath(root, 'dev-3'), { recursive: true });
  assert.equal(readEnvironmentSessionState(root, 'dev-3').state, 'unreadable');
  assert.throws(() => readEnvironmentSession(root, 'dev-3'));
  rmSync(environmentSessionPath(root, 'dev-3'), { recursive: true });
  writeFileSync(environmentSessionPath(root, 'dev-3'), '{broken');
  assert.equal(readEnvironmentSessionState(root, 'dev-3').state, 'corrupt');
  writeFileSync(environmentSessionPath(root, 'dev-3'), '{"slotId":"dev-9"}');
  assert.equal(readEnvironmentSessionState(root, 'dev-3').state, 'corrupt');
  rmSync(root, { recursive: true, force: true });
});

test('verified session write refuses unowned pending, reads back, and accepts the owning attempt', () => {
  const rig = pendingRig('offscreen-verified', 'active');
  const next = { ...sessionFor(rig.record), startedAt: 'x' };
  assert.deepEqual(writeEnvironmentSessionVerified(rig.sessions, next), {
    ok: false,
    reason: 'pending-spawn',
  });
  assert.deepEqual(
    writeEnvironmentSessionVerified(rig.sessions, next, {
      replacePendingAttemptId: randomUUID(),
    }),
    { ok: false, reason: 'pending-spawn' },
  );
  assert.equal(readFileSync(rig.file, 'utf8'), rig.bytes);
  assert.deepEqual(
    writeEnvironmentSessionVerified(rig.sessions, next, {
      replacePendingAttemptId: rig.session.pendingSpawn.attemptId,
    }),
    { ok: true },
  );
  assert.equal(readEnvironmentSession(rig.sessions, 'dev-3').pendingSpawn, undefined);
  // Corrupt existing file: no overwrite.
  writeFileSync(rig.file, '{broken');
  assert.equal(writeEnvironmentSessionVerified(rig.sessions, next).ok, false);
  assert.equal(readFileSync(rig.file, 'utf8'), '{broken');
  rig.cleanup();
});

test('ownedEnvironmentSessionPid is null for a pending spawn and a gated v2 mismatch', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-owned-pid-src-'));
  const root = mkdtempSync(join(tmpdir(), 'offscreen-owned-pid-reg-'));
  const record = v2Owner('dev-1', checkout);
  writeRegistry(root, {
    version: 2,
    nextSequence: 2,
    environmentsById: { 'dev-1': record },
    defaultEnvironmentByCheckout: { [checkout]: 'dev-1' },
  });
  const sessions = environmentSessionRoot(root);
  const deps = procs(new Map([[40, '100'], [41, '100']]));
  const base = activeSession(record, { slotId: 'dev-1' });
  writeEnvironmentSession(sessions, base);
  assert.equal(ownedEnvironmentSessionPid(root, record, deps), 40);
  writeEnvironmentSession(sessions, {
    ...base,
    pendingSpawn: pendingFor(record, base),
  });
  assert.equal(ownedEnvironmentSessionPid(root, record, deps), null);
  writeEnvironmentSession(sessions, { ...base, namespace: 'offscreen-dev-9' });
  assert.equal(ownedEnvironmentSessionPid(root, record, deps), null);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

function parkRig(prefix, sessionExtra = {}, ownerExtra = {}) {
  const checkout = mkdtempSync(join(tmpdir(), `${prefix}-src-`));
  const root = mkdtempSync(join(tmpdir(), `${prefix}-reg-`));
  const record = { ...owner('dev-5', checkout), ...ownerExtra };
  const sessions = environmentSessionRoot(root);
  writeEnvironmentSession(sessions, sessionFor(record, sessionExtra));
  const file = environmentSessionPath(sessions, 'dev-5');
  return {
    record,
    sessions,
    file,
    bytes: () => readFileSync(file, 'utf8'),
    cleanup: () => {
      rmSync(root, { recursive: true, force: true });
      rmSync(checkout, { recursive: true, force: true });
    },
  };
}

test('park verifies the forwarder before the already-parked idempotent return', () => {
  const parkedExtra = { stopped: true, parked: true, released: true };
  const rig = parkRig('offscreen-idem-forward', parkedExtra);
  const signals = [];
  const scaled = [];
  const common = {
    owner: rig.record,
    sessionRoot: rig.sessions,
    signal: (pid, sig) => signals.push([pid, sig]),
    scaleRole: (_n, role) => scaled.push(role),
    readDesiredReplicas: () => Object.fromEntries(PARKED.map((r) => [r, 0])),
    portOccupied: () => false,
  };
  // Tilt gone, forwarder still live and owned: must run verified stop, not succeed idempotently.
  const live = new Map([[41, '100']]);
  const first = parkSelectedEnvironment({ portOccupied: () => false,
    ...common,
    processDeps: {
      pidAlive: (pid) => live.has(pid),
      readStartTicks: (pid) => live.get(pid) ?? null,
      sleep: () => {},
    },
    signal: (pid, sig) => {
      signals.push([pid, sig]);
      live.delete(pid);
    },
  });
  assert.notEqual(first.reason, 'already_parked');
  assert.deepEqual(signals, [[41, 'SIGTERM']]);
  // Unreadable forwarder identity: refuse, never idempotent, no signal/scale.
  const rig2 = parkRig('offscreen-idem-unknown', parkedExtra);
  const before = rig2.bytes();
  scaled.length = 0;
  const unknown = parkSelectedEnvironment({ portOccupied: () => false,
    owner: rig2.record,
    sessionRoot: rig2.sessions,
    processDeps: {
      pidAlive: (pid) => pid === 41,
      readStartTicks: () => null,
    },
    signal: () => signals.push('foreign'),
    scaleRole: () => scaled.push('foreign'),
    readDesiredReplicas: () => Object.fromEntries(PARKED.map((r) => [r, 0])),
  });
  assert.equal(unknown.ok, false);
  assert.notEqual(unknown.reason, 'already_parked');
  assert.equal(rig2.bytes(), before);
  assert.deepEqual(scaled, []);
  assert.equal(signals.includes('foreign'), false);
  // Both gone: idempotent.
  const rig3 = parkRig('offscreen-idem-gone', parkedExtra);
  const gone = parkSelectedEnvironment({ portOccupied: () => false,
    owner: rig3.record,
    sessionRoot: rig3.sessions,
    processDeps: { pidAlive: () => false, readStartTicks: () => null },
    readDesiredReplicas: () => Object.fromEntries(PARKED.map((r) => [r, 0])),
  });
  assert.equal(gone.reason, 'already_parked');
  // Historical reused PIDs in a parked record are not authority to signal.
  const rig4 = parkRig('offscreen-idem-reused', parkedExtra);
  const reused = parkSelectedEnvironment({ portOccupied: () => false,
    owner: rig4.record,
    sessionRoot: rig4.sessions,
    processDeps: procs(new Map([[40, '999'], [41, '999']])),
    signal: () => signals.push('foreign'),
    readDesiredReplicas: () => Object.fromEntries(PARKED.map((r) => [r, 0])),
  });
  assert.equal(reused.reason, 'already_parked');
  assert.equal(signals.includes('foreign'), false);
  for (const r of [rig, rig2, rig3, rig4]) r.cleanup();
});

test('park never treats unreadable or missing /proc ticks as gone and never signals', () => {
  for (const [name, deps] of [
    ['ticks unreadable', { pidAlive: () => true, readStartTicks: () => null }],
    ['probe denied', { pidAlive: () => null, readStartTicks: () => '100' }],
    [
      'probe throws',
      {
        pidAlive: () => {
          throw new Error('EPERM');
        },
        readStartTicks: () => '100',
      },
    ],
  ]) {
    const rig = parkRig('offscreen-unknown-proc');
    const before = rig.bytes();
    const events = [];
    const result = parkSelectedEnvironment({ portOccupied: () => false,
      owner: rig.record,
      sessionRoot: rig.sessions,
      processDeps: deps,
      signal: () => events.push('signal'),
      scaleRole: () => events.push('scale'),
      clearReservation: () => events.push('clear'),
    });
    assert.equal(result.ok, false, name);
    assert.equal(result.released, false, name);
    assert.deepEqual(events, [], name);
    assert.equal(rig.bytes(), before, name);
    rig.cleanup();
  }
  // Unknown appearing after the first signal keeps an incomplete record, no scale.
  const rig = parkRig('offscreen-unknown-mid', {
    forwardPid: null,
    forwardStartTicks: null,
  });
  let phase = 'ok';
  const events = [];
  const result = parkSelectedEnvironment({ portOccupied: () => false,
    owner: rig.record,
    sessionRoot: rig.sessions,
    processDeps: {
      pidAlive: () => true,
      readStartTicks: () => (phase === 'ok' ? '100' : null),
      sleep: () => {},
    },
    signal: () => {
      events.push('signal');
      phase = 'blind';
    },
    scaleRole: () => events.push('scale'),
  });
  assert.equal(result.ok, false);
  assert.deepEqual(events, ['signal']);
  const kept = readEnvironmentSession(rig.sessions, 'dev-5');
  assert.equal(kept.parkIncomplete, true);
  assert.equal(kept.parked, false);
  rig.cleanup();
});

test('park never signals a reused PID before TERM or KILL, and counts changed ticks as exited', () => {
  const rig = parkRig('offscreen-reuse-guard', { forwardPid: null, forwardStartTicks: null });
  const signals = [];
  const scaled = [];
  // Initial nonparked reused PID: fail closed, nothing signalled or scaled.
  const refused = parkSelectedEnvironment({ portOccupied: () => false,
    owner: rig.record,
    sessionRoot: rig.sessions,
    processDeps: procs(new Map([[40, '999']])),
    signal: (pid, sig) => signals.push([pid, sig]),
    scaleRole: (_n, role) => scaled.push(role),
  });
  assert.equal(refused.reason, 'start_time_mismatch');
  assert.deepEqual(signals, []);
  assert.deepEqual(scaled, []);
  // Ticks change right after TERM: exited, no KILL.
  let termSent = false;
  const ok = parkSelectedEnvironment({
    owner: rig.record,
    sessionRoot: rig.sessions,
    processDeps: {
      pidAlive: () => true,
      readStartTicks: () => (termSent ? '999' : '100'),
      sleep: () => {},
    },
    signal: (pid, sig) => {
      signals.push([pid, sig]);
      termSent = true;
    },
    scaleRole: (_n, role) => scaled.push(role),
    readDesiredReplicas: () => Object.fromEntries(scaled.map((r) => [r, 0])),
    portOccupied: () => false,
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(signals, [[40, 'SIGTERM']]);
  rig.cleanup();
});

// T02 port proof: only a strict `false` from the injected probe is a positive
// free-port observation; every other value refuses release (no scale).
const PORT_CASES = [
  ['missing probe', undefined, 'port_unverified'],
  ['unknown', () => 'unknown', 'port_unverified'],
  ['probe throws', () => { throw new Error('probe'); }, 'port_unverified'],
  ['non-boolean', () => 0, 'port_unverified'],
  ['occupied', () => true, 'conflicting_listener'],
];

for (const parked of [false, true]) {
  for (const [label, probe, reason] of PORT_CASES) {
    test(`T02 ${parked ? 'already-parked' : 'active'} park refuses release when ports are ${label}`, () => {
      const root = mkdtempSync(join(tmpdir(), 'offscreen-park-port-'));
      const checkout = mkdtempSync(join(tmpdir(), 'offscreen-park-port-src-'));
      const sessions = environmentSessionRoot(root);
      const record = {
        ...owner('dev-6', checkout),
        lease: parked ? null : { pid: 40, startTimeJiffies: '100' },
      };
      writeEnvironmentSession(
        sessions,
        sessionFor(record, parked ? { parked: true, released: true } : {}),
      );
      const alive = new Set(parked ? [] : [40, 41]);
      const scaled = [];
      const input = {
        owner: record,
        sessionRoot: sessions,
        processDeps: {
          pidAlive: (pid) => alive.has(pid),
          readStartTicks: () => '100',
          sleep: () => {},
        },
        signal: (pid) => alive.delete(pid),
        scaleRole: (_namespace, role) => scaled.push(role),
        readDesiredReplicas: () =>
          Object.fromEntries(
            [
              'game-web',
              'game-api',
              'game-authority',
              'game-control',
              'game-executor',
              'game-relay',
            ].map((role) => [role, parked || scaled.includes(role) ? 0 : 1]),
          ),
        ...(probe ? { portOccupied: probe } : {}),
      };
      const before = readEnvironmentSession(sessions, 'dev-6');
      const result = parkSelectedEnvironment(input);
      assert.equal(result.ok, false);
      assert.equal(result.released, false);
      assert.equal(result.reason, reason);
      assert.deepEqual(scaled, []);
      const after = readEnvironmentSession(sessions, 'dev-6');
      if (parked) {
        assert.deepEqual(after, before, 'already-parked refusal mutates nothing');
      } else {
        assert.notEqual(
          after.released,
          true,
          'a failed observation never leaves a released record',
        );
        assert.equal(after.parkIncomplete, true);
      }
      // Positive free observation releases, from the same fixture.
      const freed = parkSelectedEnvironment({
        ...input,
        portOccupied: () => false,
      });
      assert.equal(freed.ok, true);
      assert.equal(freed.released, true);
      assert.equal(freed.reason, parked ? 'already_parked' : 'parked');
      rmSync(root, { recursive: true, force: true });
      rmSync(checkout, { recursive: true, force: true });
    });
  }
}

// ---------------------------------------------------------------------------
// API-E1-10 T04: apiFoundation flags, session selection and retained record
// (appended; pre-existing fixtures above are untouched).
// ---------------------------------------------------------------------------
import {
  assertSessionApiFoundationMatchesRecord,
  retainedApiFoundationSelection,
  validateSessionApiFoundation,
} from '../src/domain/dev-environment-session.mjs';

const T04_NS = '11111111-1111-4111-8111-111111111111';
const T04_TEMPORAL = '22222222-2222-4222-8222-222222222222';
const T04_DEP = '33333333-3333-4333-8333-333333333333';
const T04_WORKER = '55555555-5555-4555-8555-555555555555';
const T04_ATTEMPT = '44444444-4444-4444-8444-444444444444';
const T04_NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];

function t04Binding() {
  const digest = `sha256:${'b'.repeat(64)}`;
  const nodes = {};
  for (const n of T04_NODES) {
    nodes[n] = { configId: `sha256:${'c'.repeat(64)}`, manifestDigest: `sha256:${'d'.repeat(64)}`, targetDigest: digest };
  }
  return { ref: `offscreen-dev-workspace:api-foundation-${'a'.repeat(64)}`, fingerprint: 'a'.repeat(64), digest, nodes };
}
const t04WorkerBinding = () => ({
  deploymentUid: T04_WORKER,
  ref: `offscreen-dev-workspace:agent-${'e'.repeat(64)}`,
  digest: `sha256:${'f'.repeat(64)}`,
  bundleSha256: '9'.repeat(64),
  temporalNamespaceId: T04_TEMPORAL,
});
function t04Record(phase = 'active', extra = {}) {
  return {
    version: 1, phase, namespaceUid: T04_NS, temporalNamespaceId: T04_TEMPORAL, deploymentUid: T04_DEP,
    createAttemptId: T04_ATTEMPT, desiredReplicas: 1, binding: t04Binding(), workerBinding: t04WorkerBinding(),
    manifestSha256: '8'.repeat(64),
    journal: { device: '64769', inode: '1234', records: 1, bytes: 200, sha256: 'a'.repeat(64) },
    ...extra,
  };
}
const t04Selection = (extra = {}) => ({
  binding: t04Binding(), deploymentUid: T04_DEP, desiredReplicas: 1, generation: 1, workerBinding: t04WorkerBinding(), ...extra,
});
const t04Argv = (...rest) => ['node', 'dev-tilt.mjs', ...rest];
const t04Id = (id) => (e) => { assert.equal(e?.id, id, `${id} vs ${e?.id}: ${e?.message}`); return true; };

test('T04 flags: accepted forms and exact selection value', () => {
  assert.equal(parseDevCliArgs(t04Argv('--agent-worker')).apiFoundation, undefined, 'no default API selection');
  const one = parseDevCliArgs(t04Argv('--agent-worker', '--api-foundation'));
  assert.deepEqual({ ...one.apiFoundation }, { enabled: true, replicas: 1, replicasExplicit: false });
  assert.ok(Object.isFrozen(one.apiFoundation));
  const three = parseDevCliArgs(t04Argv('--agent-worker', '--api-foundation', '--api-foundation-replicas', '3'));
  assert.deepEqual({ ...three.apiFoundation }, { enabled: true, replicas: 3, replicasExplicit: true });
  // Implicit `up` command and flag order do not matter.
  assert.equal(parseDevCliArgs(t04Argv('--api-foundation-replicas', '3', '--api-foundation', '--agent-worker')).apiFoundation.replicas, 3);
  assert.equal(parseDevCliArgs(t04Argv('--api-foundation', '--agent-worker', '--instance', 'dev-2')).apiFoundation.enabled, true);
});

test('T04 flags: refusals (table)', () => {
  /** @type {Array<[string, string[], string]>} */
  const cases = [
    ['duplicate --api-foundation', ['--agent-worker', '--api-foundation', '--api-foundation'], 'conflicting-arguments'],
    ['duplicate replicas flag', ['--agent-worker', '--api-foundation', '--api-foundation-replicas', '3', '--api-foundation-replicas', '3'], 'conflicting-arguments'],
    ['replicas without opt-in', ['--agent-worker', '--api-foundation-replicas', '3'], 'invalid-arguments'],
    ['replicas without any opt-in', ['--api-foundation-replicas', '3'], 'invalid-arguments'],
    ['replicas value 1 (default is not explicit)', ['--agent-worker', '--api-foundation', '--api-foundation-replicas', '1'], 'invalid-arguments'],
    ['replicas value 2', ['--agent-worker', '--api-foundation', '--api-foundation-replicas', '2'], 'invalid-arguments'],
    ['replicas value 03', ['--agent-worker', '--api-foundation', '--api-foundation-replicas', '03'], 'invalid-arguments'],
    ['replicas value 3.0', ['--agent-worker', '--api-foundation', '--api-foundation-replicas', '3.0'], 'invalid-arguments'],
    ['replicas value text', ['--agent-worker', '--api-foundation', '--api-foundation-replicas', 'three'], 'invalid-arguments'],
    ['replicas missing value', ['--agent-worker', '--api-foundation', '--api-foundation-replicas'], 'invalid-arguments'],
    ['replicas value looks like flag', ['--agent-worker', '--api-foundation', '--api-foundation-replicas', '--agent-worker'], 'invalid-arguments'],
    ['without --agent-worker', ['--api-foundation'], 'invalid-arguments'],
    ['Worker replicas 2', ['--agent-worker', '--agent-worker-replicas', '2', '--api-foundation'], 'invalid-arguments'],
    ['status', ['status', '--agent-worker', '--api-foundation'], 'invalid-arguments'],
    ['stop', ['stop', '--agent-worker', '--api-foundation'], 'invalid-arguments'],
    ['new', ['new', '--agent-worker', '--api-foundation'], 'invalid-arguments'],
    ['reserve', ['reserve', '--api-foundation'], 'invalid-arguments'],
    ['attach', ['attach', '--instance', 'dev-1', '--agent-worker', '--api-foundation'], 'invalid-arguments'],
    ['unknown flavour', ['--agent-worker', '--api-foundation=1'], 'invalid-arguments'],
    ['near-miss flag name', ['--agent-worker', '--api-foundation-replica', '3'], 'invalid-arguments'],
  ];
  for (const [name, argv, id] of cases) {
    assert.throws(() => parseDevCliArgs(t04Argv(...argv)), t04Id(id), name);
  }
});

function t04WithRegistry(fn, { v2 = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-t04-session-'));
  try {
    if (v2) {
      writeRegistry(root, {
        version: 2, nextSequence: 3,
        environmentsById: { 'dev-1': owner('dev-1', '/canonical/a'), 'dev-2': owner('dev-2', '/canonical/b') },
        defaultEnvironmentByCheckout: { '/canonical/a': 'dev-1', '/canonical/b': 'dev-2' },
      });
    } else {
      v1(root);
    }
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('T04 selection: attached v2 up resolves; v1, new, unattached, status, missing Worker and foreign checkout refuse', () => {
  const sel = { enabled: true, replicas: 1 };
  const worker = { enabled: true, replicas: 1, memoryProfile: 'lean' };
  t04WithRegistry((root) => {
    const out = resolveDevEnvironmentSelection({ command: 'up', instance: 'dev-1', worktree: '/canonical/a', registryRoot: root, agentWorker: worker, apiFoundation: sel });
    assert.equal(out.record.slotId, 'dev-1');
    assert.deepEqual(out.apiFoundation, sel);
    assert.deepEqual(out.agentWorker, worker);
    // Without --agent-worker; with two Worker replicas.
    assert.throws(() => resolveDevEnvironmentSelection({ command: 'up', instance: 'dev-1', worktree: '/canonical/a', registryRoot: root, apiFoundation: sel }), t04Id('api-foundation-worker'));
    assert.throws(() => resolveDevEnvironmentSelection({ command: 'up', instance: 'dev-1', worktree: '/canonical/a', registryRoot: root, agentWorker: { ...worker, replicas: 2 }, apiFoundation: sel }), t04Id('api-foundation-worker'));
    // New never allocates for the API role.
    const before = readFileSync(join(root, 'owners.json'), 'utf8');
    assert.throws(() => resolveDevEnvironmentSelection({ command: 'new', instance: null, worktree: '/canonical/n', registryRoot: root, agentWorker: worker, apiFoundation: sel }), t04Id('api-foundation-command'));
    // status/stop with the API flag.
    for (const command of ['status', 'stop']) {
      assert.throws(() => resolveDevEnvironmentSelection({ command, instance: 'dev-1', worktree: '/canonical/a', registryRoot: root, agentWorker: worker, apiFoundation: sel }), (e) => ['agent-worker-command', 'api-foundation-command'].includes(e?.id), command);
    }
    // Foreign checkout refuses.
    assert.throws(() => resolveDevEnvironmentSelection({ command: 'up', instance: 'dev-2', worktree: '/canonical/a', registryRoot: root, agentWorker: worker, apiFoundation: sel }), t04Id('foreign-checkout'));
    assert.equal(readFileSync(join(root, 'owners.json'), 'utf8'), before, 'refusals mutate no registry byte');
  });
  // v1 registry: not migrated and not mutated.
  t04WithRegistry((root) => {
    const before = readFileSync(join(root, 'owners.json'), 'utf8');
    assert.throws(() => resolveDevEnvironmentSelection({ command: 'up', instance: 'dev-1', worktree: '/canonical/a', registryRoot: root, agentWorker: worker, apiFoundation: sel }), t04Id('agent-worker-registry-version'));
    assert.throws(() => resolveDevEnvironmentSelection({ command: 'up', instance: 'dev-1', worktree: '/canonical/a', registryRoot: root, apiFoundation: sel }), t04Id('api-foundation-registry-version'));
    assert.equal(readFileSync(join(root, 'owners.json'), 'utf8'), before);
  }, { v2: false });
  // Unattached reservation.
  t04WithRegistry((root) => {
    const reserved = reserveUnattachedEnvironment(root, { isPortAvailable: () => true });
    assert.throws(() => resolveDevEnvironmentSelection({ command: 'up', instance: reserved.slotId, worktree: '/canonical/a', registryRoot: root, agentWorker: worker, apiFoundation: sel }), t04Id('unattached-environment'));
  });
});

test('T04 session shape: absent is valid; every malformed shape is corrupt-session (table)', () => {
  assert.equal(validateSessionApiFoundation(undefined, 'dev-1'), null);
  assert.deepEqual(validateSessionApiFoundation(t04Selection(), 'dev-1').generation, 1);
  assert.equal(validateSessionApiFoundation(t04Selection({ desiredReplicas: 3 }), 'dev-1').desiredReplicas, 3);
  const dropped = (key) => { const s = t04Selection(); delete s[key]; return s; };
  /** @type {Array<[string, unknown]>} */
  const cases = [
    ['null (not absent)', null],
    ['array', []],
    ['string', 'x'],
    ['extra key', { ...t04Selection(), extra: 1 }],
    ['missing binding', dropped('binding')],
    ['missing workerBinding', dropped('workerBinding')],
    ['missing generation', dropped('generation')],
    ['missing deploymentUid', dropped('deploymentUid')],
    ['missing desiredReplicas', dropped('desiredReplicas')],
    ['null deploymentUid', t04Selection({ deploymentUid: null })],
    ['non-uuid deploymentUid', t04Selection({ deploymentUid: 'x' })],
    ['generation 0', t04Selection({ generation: 0 })],
    ['generation negative', t04Selection({ generation: -1 })],
    ['generation float', t04Selection({ generation: 1.5 })],
    ['generation string', t04Selection({ generation: '1' })],
    ['desiredReplicas 0', t04Selection({ desiredReplicas: 0 })],
    ['desiredReplicas 2', t04Selection({ desiredReplicas: 2 })],
    ['binding null', t04Selection({ binding: null })],
    ['binding with bad node id', t04Selection({ binding: { ...t04Binding(), nodes: { [T04_NODES[0]]: { configId: 'x', manifestDigest: 'x', targetDigest: 'x' } } } })],
    ['binding node targetDigest differs', t04Selection({ binding: { ...t04Binding(), digest: `sha256:${'1'.repeat(64)}` } })],
    ['workerBinding null', t04Selection({ workerBinding: null })],
    ['workerBinding bad ref', t04Selection({ workerBinding: { ...t04WorkerBinding(), ref: 'x' } })],
  ];
  for (const [name, value] of cases) {
    assert.throws(() => validateSessionApiFoundation(value, 'dev-1'), t04Id('corrupt-session'), name);
  }
  // The same shape rules gate session persistence and read-back.
  const sessions = mkdtempSync(join(tmpdir(), 'offscreen-t04-sessions-'));
  try {
    assert.throws(() => writeEnvironmentSession(sessions, { slotId: 'dev-1', apiFoundation: t04Selection({ generation: 0 }) }), t04Id('corrupt-session'));
    assert.equal(readEnvironmentSession(sessions, 'dev-1'), null, 'refused write leaves no session');
    writeEnvironmentSession(sessions, { slotId: 'dev-1', apiFoundation: t04Selection() });
    assert.deepEqual(readEnvironmentSession(sessions, 'dev-1').apiFoundation, t04Selection());
  } finally { rmSync(sessions, { recursive: true, force: true }); }
});

test('T04 session/record match: only activation-pending|active with exact UID, replicas, binding and Worker', () => {
  const sel = t04Selection();
  const session = { slotId: 'dev-1', apiFoundation: sel };
  const own = (record) => ({ slotId: 'dev-1', ...(record === undefined ? {} : { apiFoundation: record }) });
  assert.equal(assertSessionApiFoundationMatchesRecord(null, own(t04Record())), null);
  assert.equal(assertSessionApiFoundationMatchesRecord({ slotId: 'dev-1' }, own(t04Record())), null, 'no session selection is valid for any record');
  for (const phase of ['active', 'activation-pending']) {
    assert.deepEqual(assertSessionApiFoundationMatchesRecord(session, own(t04Record(phase))), sel, phase);
  }
  const reordered = { ...t04Record('active'), binding: { nodes: Object.fromEntries(Object.entries(t04Binding().nodes).reverse()), digest: t04Binding().digest, fingerprint: t04Binding().fingerprint, ref: t04Binding().ref } };
  assert.deepEqual(assertSessionApiFoundationMatchesRecord(session, own(reordered)), sel, 'key order is irrelevant');
  /** @type {Array<[string, any, any]>} */
  const mismatches = [
    ['record absent (undefined)', session, own(undefined)],
    ['record explicitly null', session, own(null)],
    ['record prepare-pending', session, own(t04Record('prepare-pending'))],
    ['record parked', session, own(t04Record('parked', { desiredReplicas: 0 }))],
    ['record park-incomplete', session, own(t04Record('park-incomplete'))],
    ['record invalid', session, own({ ...t04Record(), extra: 1 })],
    ['UID differs', session, own(t04Record('active', { deploymentUid: '77777777-7777-4777-8777-777777777777' }))],
    ['replicas differ', session, own(t04Record('active', { desiredReplicas: 3 }))],
    ['binding differs', { slotId: 'dev-1', apiFoundation: t04Selection({ binding: { ...t04Binding(), nodes: { ...t04Binding().nodes, 'extra-node': t04Binding().nodes[T04_NODES[0]] } } }) }, own(t04Record())],
    ['workerBinding differs', { slotId: 'dev-1', apiFoundation: t04Selection({ workerBinding: { ...t04WorkerBinding(), deploymentUid: '77777777-7777-4777-8777-777777777777' } }) }, own(t04Record())],
  ];
  for (const [name, s, o] of mismatches) {
    assert.throws(() => assertSessionApiFoundationMatchesRecord(s, o), t04Id('api-foundation-session-mismatch'), name);
  }
  assert.throws(() => assertSessionApiFoundationMatchesRecord({ slotId: 'dev-9', apiFoundation: sel }, own(t04Record())), t04Id('api-foundation-session-slot'), 'foreign slot session');
  assert.throws(() => assertSessionApiFoundationMatchesRecord(session, null), t04Id('api-foundation-session-slot'), 'no owner');
  assert.throws(() => assertSessionApiFoundationMatchesRecord({ slotId: 'dev-1', apiFoundation: { ...sel, generation: 0 } }, own(t04Record())), t04Id('corrupt-session'));
});

test('T04 retained record: present-but-unselected stays explicit, absent is null, invalid refuses', () => {
  assert.equal(retainedApiFoundationSelection(null), null);
  assert.equal(retainedApiFoundationSelection({ slotId: 'dev-1' }), null, 'field missing = absent');
  assert.equal(retainedApiFoundationSelection({ slotId: 'dev-1', apiFoundation: null }), null, 'explicit null = absent');
  for (const phase of ['prepare-pending', 'parked', 'park-incomplete', 'active', 'activation-pending']) {
    const record = t04Record(phase, phase === 'parked' ? { desiredReplicas: 0 } : {});
    const unselected = retainedApiFoundationSelection({ slotId: 'dev-1', apiFoundation: record }, null);
    assert.equal(unselected?.selected, false, `${phase} retained, not selected`);
    assert.equal(unselected.record.phase, phase, `${phase} is explicit, never silently absent`);
    assert.equal(retainedApiFoundationSelection({ slotId: 'dev-1', apiFoundation: record }, { slotId: 'dev-1' })?.selected, false);
  }
  const record = t04Record('active');
  assert.equal(retainedApiFoundationSelection({ slotId: 'dev-1', apiFoundation: record }, { apiFoundation: t04Selection() }).selected, true);
  assert.equal(retainedApiFoundationSelection({ slotId: 'dev-1', apiFoundation: record }, { apiFoundation: t04Selection({ deploymentUid: '77777777-7777-4777-8777-777777777777' }) }).selected, false);
  // Unresolved create (UID null) is never "selected", even against a UID-less session.
  const unresolved = t04Record('create-pending', { deploymentUid: null, manifestSha256: null });
  assert.equal(retainedApiFoundationSelection({ slotId: 'dev-1', apiFoundation: unresolved }, { apiFoundation: { deploymentUid: undefined } }).selected, false);
  assert.throws(() => retainedApiFoundationSelection({ slotId: 'dev-1', apiFoundation: { ...record, journal: undefined } }), (e) => e?.id === 'api-foundation-invalid');
  assert.throws(() => retainedApiFoundationSelection({ slotId: 'dev-1', apiFoundation: 'x' }), (e) => e?.id === 'api-foundation-invalid');
});

// ================================================================ API-E1-14 T04 part 2: API-before-Worker park
{
  const A_NS_UID = '11111111-1111-4111-8111-111111111111';
  const A_TEMPORAL = '22222222-2222-4222-8222-222222222222';
  const A_DEP = '33333333-3333-4333-8333-333333333333';
  const A_ATTEMPT = '44444444-4444-4444-8444-444444444444';
  const A_WORKER = '55555555-5555-4555-8555-555555555555';
  const A_FP = 'a'.repeat(64);
  const A_DIGEST = `sha256:${'b'.repeat(64)}`;
  const A_NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];
  const apiRec = (over = {}) => ({
    version: 1,
    phase: 'active',
    namespaceUid: A_NS_UID,
    temporalNamespaceId: A_TEMPORAL,
    deploymentUid: A_DEP,
    createAttemptId: A_ATTEMPT,
    desiredReplicas: 1,
    binding: {
      ref: `offscreen-dev-workspace:api-foundation-${A_FP}`,
      fingerprint: A_FP,
      digest: A_DIGEST,
      nodes: Object.fromEntries(
        A_NODES.map((n) => [n, { configId: `sha256:${'c'.repeat(64)}`, manifestDigest: `sha256:${'d'.repeat(64)}`, targetDigest: A_DIGEST }]),
      ),
    },
    workerBinding: {
      deploymentUid: A_WORKER,
      ref: `offscreen-dev-workspace:agent-${'e'.repeat(64)}`,
      digest: A_DIGEST,
      bundleSha256: '9'.repeat(64),
      temporalNamespaceId: A_TEMPORAL,
    },
    manifestSha256: '8'.repeat(64),
    journal: { device: '1', inode: '2', records: 1, bytes: 10, sha256: '0'.repeat(64) },
    ...over,
  });
  const workerRec = () => ({
    version: 1,
    namespaceUid: A_NS_UID,
    temporalNamespaceId: A_TEMPORAL,
    deploymentUid: A_WORKER,
    createAttemptId: A_ATTEMPT,
    phase: 'active',
    binding: {
      ref: `offscreen-dev-workspace:agent-${'e'.repeat(64)}`,
      fingerprint: 'e'.repeat(64),
      digest: A_DIGEST,
      bundleSha256: '9'.repeat(64),
      nodes: Object.fromEntries(
        A_NODES.map((n) => [n, { configId: `sha256:${'c'.repeat(64)}`, manifestDigest: `sha256:${'d'.repeat(64)}`, targetDigest: A_DIGEST }]),
      ),
    },
    desiredReplicas: 1,
    memoryProfile: 'lean',
    manifestSha256: 'f'.repeat(64),
  });
  const zeroDesired = () => Object.fromEntries([...PARKED, 'agent-worker', 'api-foundation'].map((r) => [r, 0]));
  const activeExtra = { startedAt: '2026-11-29T00:00:00.000Z', parked: false, released: false };
  const apiParkRun = (rig, over = {}, events = []) => {
    const live = new Map([[40, '100'], [41, '100']]);
    const result = parkSelectedEnvironment({
      portOccupied: () => false,
      owner: rig.record,
      sessionRoot: rig.sessions,
      apiFoundationRecord: apiRec(),
      observeOwnership: (i) => observeV2SessionOwnership(i),
      processDeps: { pidAlive: (p) => live.has(p), readStartTicks: (p) => live.get(p) ?? null, sleep: () => {} },
      signal: (pid, sig) => { events.push(`signal:${pid}:${sig}`); live.delete(pid); },
      scaleRole: (_n, role) => events.push(`scale:${role}`),
      readDesiredReplicas: zeroDesired,
      parkApiFoundation: () => { events.push('api'); return { ok: true }; },
      parkAgentWorker: () => { events.push('agent'); return { ok: true }; },
      clearReservation: () => events.push('clear'),
      ...over,
    });
    return { result, events, live };
  };

  test('API park runs after Tilt/forwarder stop and scale, before the Worker park, and only then releases', () => {
    const rig = parkRig('offscreen-api-order', activeExtra);
    const { result, events } = apiParkRun(rig, { agentWorkerRecord: workerRec() });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.reason, 'parked');
    const iApi = events.indexOf('api');
    const iAgent = events.indexOf('agent');
    assert.ok(iApi > events.findIndex((e) => e.startsWith('signal:')), 'API after process stop');
    assert.ok(iApi > events.lastIndexOf('scale:game-relay'), 'API after the six scales');
    assert.ok(iAgent > iApi, 'Worker park after API park');
    assert.ok(events.indexOf('clear') > iAgent, 'reservation cleared last');
    assert.equal(result.apiFoundation.laneReleased, false);
    assert.equal(JSON.parse(rig.bytes()).parked, true);
    assert.equal(JSON.parse(rig.bytes()).apiFoundation, undefined);
    rig.cleanup();
  });

  test('failed signal keeps the session parkIncomplete and parks neither API nor Worker', () => {
    const rig = parkRig('offscreen-api-signalfail', activeExtra);
    const { result, events } = apiParkRun(rig, {
      agentWorkerRecord: workerRec(),
      signal: () => { throw new Error('EPERM'); },
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'signal-failed');
    assert.equal(JSON.parse(rig.bytes()).parkIncomplete, true);
    assert.equal(JSON.parse(rig.bytes()).parked, false);
    assert.deepEqual(events, [], 'no scale, API park, Worker park or clear');
    rig.cleanup();
  });

  test('a child that survives SIGTERM and SIGKILL keeps parkIncomplete and parks nothing', () => {
    const rig = parkRig('offscreen-api-childclose', activeExtra);
    const { result, events } = apiParkRun(rig, {
      agentWorkerRecord: workerRec(),
      signal: () => {},
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'process-stop-incomplete');
    assert.equal(JSON.parse(rig.bytes()).parkIncomplete, true);
    assert.equal(events.includes('api'), false);
    assert.equal(events.includes('agent'), false);
    assert.equal(events.some((e) => e.startsWith('scale:')), false);
    rig.cleanup();
  });

  test('API park failure still runs the Worker park and reports secondaryFailure; session stays parkIncomplete', () => {
    const rig = parkRig('offscreen-api-secondary', activeExtra);
    const events = [];
    const { result } = apiParkRun(rig, {
      agentWorkerRecord: workerRec(),
      parkApiFoundation: () => { events.push('api'); return { ok: false, reason: 'api_foundation_not_quiescent', laneFrozen: true }; },
      parkAgentWorker: () => { events.push('agent'); return { ok: false, reason: 'agent_worker_scale_failed' }; },
    }, events);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'api_foundation_not_quiescent');
    assert.equal(result.secondaryFailure, 'agent_worker_scale_failed');
    assert.equal(result.apiFoundation.laneFrozen, true);
    assert.equal(result.apiFoundation.laneReleased, false);
    assert.ok(events.indexOf('agent') > events.indexOf('api'));
    assert.equal(events.includes('clear'), false);
    const written = JSON.parse(rig.bytes());
    assert.equal(written.parkIncomplete, true);
    assert.equal(written.parked, false);
    assert.equal(written.released, false);
    rig.cleanup();
  });

  test('API park failure with a healthy Worker park still refuses release and runs the Worker', () => {
    const rig = parkRig('offscreen-api-only-fail', activeExtra);
    const events = [];
    const { result } = apiParkRun(rig, {
      agentWorkerRecord: workerRec(),
      parkApiFoundation: () => { events.push('api'); return { ok: false, reason: 'api_foundation_scale_failed' }; },
    }, events);
    assert.equal(result.reason, 'api_foundation_scale_failed');
    assert.equal(result.secondaryFailure, undefined);
    assert.ok(events.includes('agent'));
    assert.equal(events.includes('clear'), false);
    assert.equal(JSON.parse(rig.bytes()).parkIncomplete, true);
    rig.cleanup();
  });

  test('pendingSpawn, unknown or conflicting API session ownership refuses before any signal or scale', () => {
    // pendingSpawn
    const pend = pendingRig('offscreen-api-pending', 'active');
    const trap = [];
    const hooks = {
      signal: () => trap.push('signal'),
      scaleRole: () => trap.push('scale'),
      parkApiFoundation: () => { trap.push('api'); return { ok: true }; },
      parkAgentWorker: () => { trap.push('agent'); return { ok: true }; },
      clearReservation: () => trap.push('clear'),
    };
    const refused = parkSelectedEnvironment({
      portOccupied: () => false,
      owner: pend.record,
      sessionRoot: pend.sessions,
      apiFoundationRecord: apiRec(),
      processDeps: procs(new Map([[40, '100'], [41, '100']])),
      readDesiredReplicas: zeroDesired,
      ...hooks,
    });
    assert.equal(refused.reason, 'pending_spawn');
    assert.equal(readFileSync(pend.file, 'utf8'), pend.bytes);
    pend.cleanup();
    // unknown / conflict through the injected ownership observation
    for (const state of ['unknown', 'conflict']) {
      const rig = parkRig(`offscreen-api-own-${state}`, activeExtra);
      const before = rig.bytes();
      const r = parkSelectedEnvironment({
        portOccupied: () => false,
        owner: rig.record,
        sessionRoot: rig.sessions,
        apiFoundationRecord: apiRec(),
        observeOwnership: () => ({ state, reason: 'x' }),
        processDeps: procs(new Map([[40, '100'], [41, '100']])),
        readDesiredReplicas: zeroDesired,
        ...hooks,
      });
      assert.equal(r.ok, false, state);
      assert.equal(r.reason, `api_foundation_session_${state}`);
      assert.equal(rig.bytes(), before, 'no write');
      rig.cleanup();
    }
    // real conflicting observation: a live foreign process incarnation
    const rig = parkRig('offscreen-api-own-real', activeExtra);
    const r = parkSelectedEnvironment({
      portOccupied: () => false,
      owner: rig.record,
      sessionRoot: rig.sessions,
      apiFoundationRecord: apiRec(),
      observeOwnership: (i) => observeV2SessionOwnership(i),
      processDeps: { pidAlive: () => true, readStartTicks: () => null },
      readDesiredReplicas: zeroDesired,
      ...hooks,
    });
    assert.equal(r.ok, false);
    assert.deepEqual(trap, [], 'no signal, scale, API park, Worker park or clear in any refusal');
    rig.cleanup();
  });

  test('an unreadable or invalid API record refuses before any signal or scale', () => {
    for (const over of [{ apiFoundationReadError: 'EIO' }, { apiFoundationRecord: { version: 1, phase: 'bogus' } }]) {
      const rig = parkRig('offscreen-api-badrec', activeExtra);
      const { result, events } = apiParkRun(rig, over);
      assert.equal(result.ok, false);
      assert.match(result.reason, /^api_foundation_record_(unreadable|invalid)$/);
      assert.deepEqual(events, []);
      rig.cleanup();
    }
  });
}
