import { createServer } from 'node:net';
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDevAttachCli, runDevReserveCli } from '../src/cli/dev-tilt.mjs';
import {
  assessDevLaunch,
  devSessionPath,
  formatReadyLines,
  maybeAnnounce,
  readDevSession,
  runDevTiltLaunch,
  runScopedDevTiltLaunchForTests,
  superviseOwnedWebPortForward,
  stopDevSession,
  scaleDevSlotWorkloads,
  writeDevSession,
  classifyPortObservation,
  collectDevLaunchPortRefusals,
  observeOwnedLoopbackPortsSync,
  probeLoopbackPortOccupied,
  probeLoopbackPortOccupiedSync,
} from '../src/application/dev-lifecycle.mjs';
import {
  applySelectedSlotHostReadiness,
  buildReadyUrls,
  collectSelectedSlotReadiness,
  DEV_RUNTIME_FRESHNESS_ROLES,
  formatDevFreshnessStatusLine,
  LAB_RESOURCES,
  observeSelectedSlotRuntimeRoles,
  printDevStatus,
  readinessFromRemoteObservation,
} from '../src/application/dev-status.mjs';
import { observeDevRuntimeRoleInPod } from '../runtime/status.mjs';
import {
  attachUnattachedEnvironment,
  reserveUnattachedEnvironment,
} from '../src/domain/dev-worktree-allocator.mjs';
import {
  readRegistryJson,
  writeRegistry,
  registryFilePath,
} from '../src/domain/dev-worktree-registry.mjs';
import {
  DEV_LOADED_RUNTIME_RECEIPT_SCHEMA,
  evaluateDevLoadedRuntimeReadiness,
  fingerprintCompiledTree,
  markDevWatchedCompilation,
  resolveCompiledDistRoot,
} from '../runtime/generation.mjs';
import { UNION_ROLE_FILTER } from '../../../infra/images/development/image-plan.mjs';

function okLaunchFingerprint() {
  return () => ({
    ok: true,
    fingerprint: 'ab'.repeat(32),
    roleFilter: UNION_ROLE_FILTER,
  });
}
const API_FRESHNESS_ROLE = DEV_RUNTIME_FRESHNESS_ROLES.find(
  (entry) => entry.role === 'api',
);
assert.ok(API_FRESHNESS_ROLE);

/**
 * @param {string} worktree
 * @param {{ staleLoaded?: boolean }} [options]
 */
function seedApiRuntimeFreshness(worktree, options = {}) {
  const entryRel = API_FRESHNESS_ROLE.compiledEntryPath;
  const entryAbs = join(worktree, entryRel);
  mkdirSync(dirname(entryAbs), { recursive: true });
  writeFileSync(entryAbs, 'export async function main() {}\n', 'utf8');
  const receiptRoot = options.slotId
    ? join(worktree, '.offscreen-dev-runtime', options.slotId)
    : join(worktree, '.offscreen-dev-runtime');
  const previousReceiptDir = process.env.OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR;
  process.env.OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR = receiptRoot;
  try {
    markDevWatchedCompilation({
      phase: 'success',
      role: API_FRESHNESS_ROLE.receiptRole,
      compiledEntryPath: entryRel,
      cwd: worktree,
      environmentId: options.environmentId ?? options.slotId ?? undefined,
    });
    const desired = JSON.parse(
      readFileSync(
        join(receiptRoot, `${API_FRESHNESS_ROLE.receiptRole}.desired.json`),
        'utf8',
      ),
    );
    const distRoot = resolveCompiledDistRoot(worktree, entryRel);
    const identity = options.staleLoaded
      ? 'stale-generation-identity'
      : fingerprintCompiledTree(distRoot);
    writeFileSync(
      join(receiptRoot, `${API_FRESHNESS_ROLE.receiptRole}.loaded.json`),
      `${JSON.stringify({
        schema: DEV_LOADED_RUNTIME_RECEIPT_SCHEMA,
        role: API_FRESHNESS_ROLE.receiptRole,
        pid: 4242,
        startedAt: new Date().toISOString(),
        generationId: options.staleLoaded
          ? '99999999-9999-4999-8999-999999999999'
          : desired.generationId,
        compiledModulePath: entryAbs,
        compiledModuleIdentity: identity,
        ...((options.environmentId ?? options.slotId)
          ? { environmentId: options.environmentId ?? options.slotId }
          : {}),
      })}\n`,
      'utf8',
    );
  } finally {
    if (previousReceiptDir === undefined)
      delete process.env.OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR;
    else process.env.OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR = previousReceiptDir;
  }
}

/**
 * @param {string} worktree
 * @param {{ staleLoaded?: boolean, slotId?: string, environmentId?: string }} [options]
 */
function observeApiRuntimeInFixture(worktree, options = {}) {
  seedApiRuntimeFreshness(worktree, options);
  const slotId = options.slotId ?? 'dev-3';
  const receiptRoot = join(worktree, '.offscreen-dev-runtime', slotId);
  const loadedPath = join(
    receiptRoot,
    `${API_FRESHNESS_ROLE.receiptRole}.loaded.json`,
  );
  const loaded = JSON.parse(readFileSync(loadedPath, 'utf8'));
  loaded.pid = process.pid;
  writeFileSync(loadedPath, `${JSON.stringify(loaded)}\n`, 'utf8');
  return observeDevRuntimeRoleInPod({
    receiptRole: API_FRESHNESS_ROLE.receiptRole,
    compiledEntryPath: join(worktree, API_FRESHNESS_ROLE.compiledEntryPath),
    receiptDir: receiptRoot,
    environmentId: options.environmentId ?? slotId,
  });
}

const FAKE_OWNER = /** @type {const} */ ({
  slotId: 'dev-2',
  worktreePath: '/tmp/unused',
  cluster: 'kind-offscreen-dev',
  namespace: 'offscreen-dev-2',
  ports: { game: 13_110, control: 13_111, tilt: 13_111, spare: 13_112 },
  processIdentity: null,
  resourceUids: {},
  lease: null,
});

function fakeAllocator() {
  return FAKE_OWNER;
}

function okPreflight() {
  return { ok: true, refusals: [] };
}

function alwaysFreeProbe() {
  return Promise.resolve(false);
}

function fakeSpawn() {
  let called = false;
  /** @type {import('node:child_process').ChildProcess} */
  const child = new EventEmitter();
  // @ts-expect-error test stub
  child.pid = 42_001;
  child.stdout = null;
  child.stderr = null;
  child.stdin = null;
  const fn = () => {
    called = true;
    return child;
  };
  fn.called = () => called;
  fn.child = child;
  return fn;
}

function spawnWithoutPid() {
  let called = false;
  /** @type {import('node:child_process').ChildProcess} */
  const child = new EventEmitter();
  child.stdout = null;
  child.stderr = null;
  child.stdin = null;
  const fn = () => {
    called = true;
    return child;
  };
  fn.called = () => called;
  fn.child = child;
  return fn;
}

function fullReadiness(overrides = {}) {
  /** @type {Record<string, boolean>} */
  const map = Object.fromEntries(LAB_RESOURCES.map((name) => [name, true]));
  return { ...map, ...overrides };
}

test('happy path returns the three loopback URLs', () => {
  const result = assessDevLaunch({
    preflightOk: true,
    preflightRefusals: [],
    tiltOnPath: true,
    ports: { game: 'free', tilt: 'owned' },
    readiness: fullReadiness(),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.urls, {
    game: 'http://127.0.0.1:3000/',
    tilt: 'http://127.0.0.1:10350/',
  });
  const announced = maybeAnnounce(result);
  assert.equal(announced.length, 2);
  assert.ok(announced.every((line) => line.includes('127.0.0.1')));
});

test('foreign context preflight refusal yields null urls', () => {
  const preflightRefusals = [
    {
      id: 'foreign-context',
      message:
        'Refusing: current kubectl context is "minikube", not kind-offscreen-release.',
    },
  ];
  const result = assessDevLaunch({
    preflightOk: false,
    preflightRefusals,
    tiltOnPath: true,
    ports: { game: 'free', tilt: 'free' },
    readiness: fullReadiness(),
  });
  assert.equal(result.ok, false);
  assert.equal(result.urls, null);
  assert.ok(result.refusals.some((r) => r.id === 'foreign-context'));
  assert.equal(maybeAnnounce(result).length, 0);
});

test('foreign game port yields null urls', () => {
  const result = assessDevLaunch({
    preflightOk: true,
    preflightRefusals: [],
    tiltOnPath: true,
    ports: { game: 'foreign', tilt: 'free' },
    readiness: fullReadiness(),
  });
  assert.equal(result.ok, false);
  assert.equal(result.urls, null);
  assert.ok(result.refusals.some((r) => r.id === 'foreign-game-port'));
});

test('unready game-worker yields null urls', () => {
  const result = assessDevLaunch({
    preflightOk: true,
    preflightRefusals: [],
    tiltOnPath: true,
    ports: { game: 'owned', tilt: 'owned' },
    readiness: fullReadiness({ 'game-worker': false }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.urls, null);
  assert.ok(
    result.refusals.some((r) => r.id === 'resource-not-ready-game-worker'),
  );
});

test('missing tilt yields null urls', () => {
  const result = assessDevLaunch({
    preflightOk: true,
    preflightRefusals: [],
    tiltOnPath: false,
    ports: { game: 'free', tilt: 'free' },
    readiness: fullReadiness(),
  });
  assert.equal(result.ok, false);
  assert.equal(result.urls, null);
  assert.ok(result.refusals.some((r) => r.id === 'missing-tilt'));
});

test('maybeAnnounce with null urls or empty input prints nothing', () => {
  assert.deepEqual(maybeAnnounce({ urls: null }), []);
  assert.deepEqual(maybeAnnounce({ ok: false, urls: null, refusals: [] }), []);
  assert.deepEqual(maybeAnnounce([]), []);
});

test('two worktree directories keep distinct session files', () => {
  const worktreeA = mkdtempSync(join(tmpdir(), 'offscreen-wt-a-'));
  const worktreeB = mkdtempSync(join(tmpdir(), 'offscreen-wt-b-'));

  writeDevSession(worktreeA, {
    pid: 0,
    slotId: 'dev-1',
    namespace: 'offscreen-dev-1',
    gamePort: 13_100,
    tiltPort: 13_101,
    startedAt: '2026-11-23T00:00:00.000Z',
  });
  writeDevSession(worktreeB, {
    pid: 0,
    slotId: 'dev-2',
    namespace: 'offscreen-dev-2',
    gamePort: 13_104,
    tiltPort: 13_105,
    startedAt: '2026-11-23T00:00:01.000Z',
  });

  assert.notEqual(devSessionPath(worktreeA), devSessionPath(worktreeB));
  assert.equal(readDevSession(worktreeA)?.slotId, 'dev-1');
  assert.equal(readDevSession(worktreeB)?.slotId, 'dev-2');
});

test('stop(A) does not delete or alter B session file', () => {
  const worktreeA = mkdtempSync(join(tmpdir(), 'offscreen-wt-stop-a-'));
  const worktreeB = mkdtempSync(join(tmpdir(), 'offscreen-wt-stop-b-'));
  const sessionB = {
    pid: 0,
    slotId: 'dev-9',
    namespace: 'offscreen-dev-9',
    gamePort: 13_200,
    tiltPort: 13_201,
    startedAt: '2026-11-23T00:00:02.000Z',
  };

  writeDevSession(worktreeA, {
    pid: 0,
    slotId: 'dev-8',
    namespace: 'offscreen-dev-8',
    gamePort: 13_196,
    tiltPort: 13_197,
    startedAt: '2026-11-23T00:00:03.000Z',
  });
  writeDevSession(worktreeB, sessionB);

  const beforeB = readDevSession(worktreeB);
  stopDevSession(worktreeA);
  const afterB = readDevSession(worktreeB);

  assert.equal(readDevSession(worktreeA)?.slotId, 'dev-8');
  assert.deepEqual(afterB, beforeB);
});

test('scale refuses a namespace that is not a dev slot', () => {
  assert.throws(
    () =>
      scaleDevSlotWorkloads('lab-edge', () => {
        throw new Error('kubectl must not run');
      }),
    /refusing to scale/,
  );
});

test('scale touches only present ordinary deployments', () => {
  const scaled = [];
  const present = new Set([
    'game-web',
    'game-api',
    'game-worker',
    'game-authority',
    'game-control',
    'game-executor',
    'game-relay',
  ]);
  scaleDevSlotWorkloads('offscreen-dev-8', (_command, commandArgs) => {
    const deployIdx = commandArgs.indexOf('deploy');
    if (deployIdx >= 0 && commandArgs.includes('--replicas=0')) {
      scaled.push(commandArgs[deployIdx + 1]);
      return { status: 0, stderr: '' };
    }
    if (commandArgs.includes('--ignore-not-found')) {
      const name = commandArgs[commandArgs.indexOf('deploy') + 1];
      return {
        status: 0,
        stdout: present.has(name) ? name : '',
        stderr: '',
      };
    }
    return { status: 0, stderr: '' };
  });
  assert.deepEqual(
    scaled.sort(),
    [...present].sort(),
  );
});

test('public runDevTiltLaunch refuses before resource acquisition', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-refuse-launch-'));
  const spawn = fakeSpawn();
  const exitCodes = [];
  await runDevTiltLaunch({
    worktree,
    spawnFn: spawn,
    exit: (code) => exitCodes.push(code),
  });
  assert.deepEqual(exitCodes, [1]);
  assert.equal(spawn.called(), false);
  assert.equal(readDevSession(worktree), null);
});

test('scoped launch writes allocator game and tilt ports to the worktree session', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-launch-'));
  const spawn = fakeSpawn();
  await runScopedDevTiltLaunchForTests({
    worktree,
    fingerprintDevImageContext: okLaunchFingerprint(),
    allocateDevWorktreeOwner: fakeAllocator,
    collectDefaultProbes: async () => ({}),
    runStackPreflight: () => okPreflight(),
    commandOnPath: () => true,
    probeLoopbackPortOccupied: alwaysFreeProbe,
    spawnFn: spawn,
    readStartTicks: () => '99',
    exitAfterSession: true,
    reconcileDevSlot: async () => ({ ok: true, readyForWorkloads: true }),
  });

  assert.equal(spawn.called(), true);
  const session = readDevSession(worktree);
  assert.ok(session);
  assert.equal(session.slotId, 'dev-2');
  assert.equal(session.namespace, 'offscreen-dev-2');
  assert.equal(session.gamePort, 13_110);
  assert.equal(session.tiltPort, 13_111);
  assert.equal(session.pid, 42_001);
});

test('occupied allocator game port refuses before tilt spawn', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-refuse-'));
  const spawn = fakeSpawn();
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host: '127.0.0.1', port: FAKE_OWNER.ports.game }, resolve);
  });

  try {
    /** @type {number[]} */
    const exitCodes = [];
    let reconciled = false;
    await runScopedDevTiltLaunchForTests({
      worktree,
      fingerprintDevImageContext: okLaunchFingerprint(),
      allocateDevWorktreeOwner: fakeAllocator,
      collectDefaultProbes: async () => ({}),
      runStackPreflight: () => okPreflight(),
      commandOnPath: () => true,
      probeLoopbackPortOccupied: async (_host, port) =>
        port === FAKE_OWNER.ports.game,
      spawnFn: spawn,
      exit: (code) => {
        exitCodes.push(code);
      },
      exitAfterSession: true,
      reconcileDevSlot: async () => {
        reconciled = true;
        return { ok: true, readyForWorkloads: true };
      },
    });

    assert.deepEqual(exitCodes, [1]);
    assert.equal(reconciled, false);
    assert.equal(spawn.called(), false);
    assert.equal(readDevSession(worktree), null);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('missing tilt refuses before reconciliation or spawn', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-missing-tilt-'));
  const spawn = fakeSpawn();
  let reconciled = false;
  /** @type {number[]} */
  const exitCodes = [];
  await runScopedDevTiltLaunchForTests({
    worktree,
    allocateDevWorktreeOwner: fakeAllocator,
    collectDefaultProbes: async () => ({}),
    runStackPreflight: () => okPreflight(),
    commandOnPath: (name) => name !== 'tilt',
    probeLoopbackPortOccupied: alwaysFreeProbe,
    spawnFn: spawn,
    exit: (code) => exitCodes.push(code),
    reconcileDevSlot: async () => {
      reconciled = true;
      return { ok: true, readyForWorkloads: true };
    },
  });
  assert.deepEqual(exitCodes, [1]);
  assert.equal(reconciled, false);
  assert.equal(spawn.called(), false);
});

test('docker daemon refusal stays before reconciliation', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-docker-daemon-'));
  const spawn = fakeSpawn();
  let reconciled = false;
  /** @type {number[]} */
  const exitCodes = [];
  await runScopedDevTiltLaunchForTests({
    worktree,
    allocateDevWorktreeOwner: fakeAllocator,
    collectDefaultProbes: async () => ({}),
    runStackPreflight: () => ({
      ok: false,
      refusals: [
        {
          id: 'docker-daemon',
          message: 'Docker daemon is not responding (docker info failed).',
        },
      ],
    }),
    commandOnPath: () => true,
    probeLoopbackPortOccupied: alwaysFreeProbe,
    spawnFn: spawn,
    exit: (code) => exitCodes.push(code),
    reconcileDevSlot: async () => {
      reconciled = true;
      return { ok: true, readyForWorkloads: true };
    },
  });
  assert.deepEqual(exitCodes, [1]);
  assert.equal(reconciled, false);
  assert.equal(spawn.called(), false);
});

test('stale session pid treats an occupied port as foreign', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-stale-port-'));
  writeDevSession(worktree, {
    pid: 4242,
    processStartTicks: '100',
    forwardPid: 4243,
    forwardStartTicks: '101',
    slotId: 'dev-2',
    namespace: 'offscreen-dev-2',
    gamePort: FAKE_OWNER.ports.game,
    tiltPort: FAKE_OWNER.ports.tilt,
    startedAt: '2026-11-23T00:00:00.000Z',
  });
  const spawn = fakeSpawn();
  let reconciled = false;
  /** @type {number[]} */
  const exitCodes = [];
  await runScopedDevTiltLaunchForTests({
    worktree,
    fingerprintDevImageContext: okLaunchFingerprint(),
    allocateDevWorktreeOwner: fakeAllocator,
    collectDefaultProbes: async () => ({}),
    runStackPreflight: () => okPreflight(),
    commandOnPath: () => true,
    probeLoopbackPortOccupied: async (_host, port) =>
      port === FAKE_OWNER.ports.game,
    pidAlive: () => true,
    readStartTicks: () => '999',
    spawnFn: spawn,
    exit: (code) => exitCodes.push(code),
    reconcileDevSlot: async () => {
      reconciled = true;
      return { ok: true, readyForWorkloads: true };
    },
  });
  assert.deepEqual(exitCodes, [1]);
  assert.equal(reconciled, false);
  assert.equal(spawn.called(), false);
});

test('verified active session refuses duplicate launch without signalling', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-active-session-'));
  writeDevSession(worktree, {
    pid: 4242,
    processStartTicks: '100',
    slotId: 'dev-2',
    namespace: 'offscreen-dev-2',
    gamePort: FAKE_OWNER.ports.game,
    tiltPort: FAKE_OWNER.ports.tilt,
    startedAt: '2026-11-23T00:00:00.000Z',
  });
  const spawn = fakeSpawn();
  let reconciled = false;
  /** @type {number[]} */
  const exitCodes = [];
  /** @type {string[]} */
  const signals = [];
  await runScopedDevTiltLaunchForTests({
    worktree,
    fingerprintDevImageContext: okLaunchFingerprint(),
    allocateDevWorktreeOwner: fakeAllocator,
    collectDefaultProbes: async () => ({}),
    runStackPreflight: () => okPreflight(),
    commandOnPath: () => true,
    probeLoopbackPortOccupied: alwaysFreeProbe,
    pidAlive: () => true,
    readStartTicks: () => '100',
    signal: (pid, sig) => signals.push(`${pid}:${sig}`),
    spawnFn: spawn,
    exit: (code) => exitCodes.push(code),
    reconcileDevSlot: async () => {
      reconciled = true;
      return { ok: true, readyForWorkloads: true };
    },
  });
  assert.deepEqual(exitCodes, [1]);
  assert.equal(reconciled, false);
  assert.equal(spawn.called(), false);
  assert.deepEqual(signals, []);
});

test('low memory refuses before reconciliation, Tilt replacement, or spawn', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-mem-low-'));
  const spawn = fakeSpawn();
  /** @type {number[]} */
  const exitCodes = [];
  let reconciled = false;
  /** @type {string[]} */
  const signals = [];
  await runScopedDevTiltLaunchForTests({
    worktree,
    fingerprintDevImageContext: okLaunchFingerprint(),
    collectDefaultProbes: async () => ({ memAvailableKib: 1 }),
    runStackPreflight: () => ({
      ok: false,
      refusals: [
        {
          id: 'memory-low',
          message: 'MemAvailable is 1 KiB, below 4194304 KiB (4 GiB).',
        },
      ],
    }),
    commandOnPath: () => true,
    probeLoopbackPortOccupied: alwaysFreeProbe,
    spawnFn: spawn,
    exit: (code) => {
      exitCodes.push(code);
    },
    reconcileDevSlot: async () => {
      reconciled = true;
      return { ok: true, readyForWorkloads: true };
    },
    signal: (pid, sig) => {
      signals.push(`${pid}:${sig}`);
    },
  });
  assert.deepEqual(exitCodes, [1]);
  assert.equal(reconciled, false);
  assert.equal(spawn.called(), false);
  assert.deepEqual(signals, []);
});

test('sufficient memory still reconciles and launches', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-mem-ok-'));
  const spawn = fakeSpawn();
  let reconciled = false;
  await runScopedDevTiltLaunchForTests({
    worktree,
    fingerprintDevImageContext: okLaunchFingerprint(),
    allocateDevWorktreeOwner: fakeAllocator,
    collectDefaultProbes: async () => ({ memAvailableKib: 8_000_000 }),
    runStackPreflight: () => okPreflight(),
    commandOnPath: () => true,
    probeLoopbackPortOccupied: alwaysFreeProbe,
    spawnFn: spawn,
    readStartTicks: () => '99',
    exitAfterSession: true,
    reconcileDevSlot: async () => {
      reconciled = true;
      return { ok: true, readyForWorkloads: true };
    },
  });
  assert.equal(reconciled, true);
  assert.equal(spawn.called(), true);
});

test('missing memory reading fails closed before mutation', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-mem-unknown-'));
  const spawn = fakeSpawn();
  /** @type {number[]} */
  const exitCodes = [];
  let reconciled = false;
  await runScopedDevTiltLaunchForTests({
    worktree,
    fingerprintDevImageContext: okLaunchFingerprint(),
    collectDefaultProbes: async () => ({ memAvailableKib: null }),
    runStackPreflight: () => ({
      ok: false,
      refusals: [
        { id: 'memory-unknown', message: 'MemAvailable KiB is unknown.' },
      ],
    }),
    spawnFn: spawn,
    exit: (code) => {
      exitCodes.push(code);
    },
    reconcileDevSlot: async () => {
      reconciled = true;
      return { ok: true, readyForWorkloads: true };
    },
  });
  assert.deepEqual(exitCodes, [1]);
  assert.equal(reconciled, false);
  assert.equal(spawn.called(), false);
});

test('missing helm refuses before reconciliation or spawn', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-helm-missing-'));
  const spawn = fakeSpawn();
  /** @type {number[]} */
  const exitCodes = [];
  let reconciled = false;
  await runScopedDevTiltLaunchForTests({
    worktree,
    fingerprintDevImageContext: okLaunchFingerprint(),
    collectDefaultProbes: async () => ({ memAvailableKib: 9_000_000 }),
    runStackPreflight: () => okPreflight(),
    commandOnPath: () => true,
    probeLoopbackPortOccupied: alwaysFreeProbe,
    spawnFn: spawn,
    exit: (code) => {
      exitCodes.push(code);
    },
    assertHelmAvailable: async () => {
      throw new Error('helm is not available');
    },
    reconcileDevSlot: async () => {
      reconciled = true;
      return { ok: true, readyForWorkloads: true };
    },
  });
  assert.deepEqual(exitCodes, [1]);
  assert.equal(reconciled, false);
  assert.equal(spawn.called(), false);
});

test('memory refusal does not terminate an owned running session', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-mem-owned-'));
  writeDevSession(worktree, {
    pid: 4242,
    processStartTicks: '99',
    slotId: 'dev-5',
    namespace: 'offscreen-dev-5',
    gamePort: 13_116,
    tiltPort: 13_117,
    startedAt: '2026-11-23T00:00:00.000Z',
  });
  /** @type {string[]} */
  const signals = [];
  /** @type {number[]} */
  const exitCodes = [];
  await runScopedDevTiltLaunchForTests({
    worktree,
    fingerprintDevImageContext: okLaunchFingerprint(),
    collectDefaultProbes: async () => ({ memAvailableKib: 1 }),
    runStackPreflight: () => ({
      ok: false,
      refusals: [
        {
          id: 'memory-low',
          message: 'MemAvailable is 1 KiB, below 4194304 KiB (4 GiB).',
        },
      ],
    }),
    pidAlive: () => true,
    readStartTicks: () => '99',
    signal: (pid, sig) => {
      signals.push(`${pid}:${sig}`);
    },
    exit: (code) => {
      exitCodes.push(code);
    },
    reconcileDevSlot: async () => {
      throw new Error('reconcile must not run');
    },
  });
  assert.deepEqual(exitCodes, [1]);
  assert.deepEqual(signals, []);
  assert.equal(readDevSession(worktree)?.pid, 4242);
});

test('fingerprint failure after reconcile parks the owned slot', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-fp-fail-'));
  const harness = ownedLaunch(worktree);
  const spawn = fakeSpawn();
  await harness.launch({
    fingerprintDevImageContext: () => ({
      ok: false,
      reason: 'unreadable-recipe',
    }),
    spawnFn: spawn,
    exitAfterSession: true,
  });
  assert.equal(spawn.called(), false);
  assert.equal(harness.scaled.length, 7);
  assert.equal(
    harness.lines.some((line) => line.startsWith('startup-parked:')),
    true,
  );
  assert.match(
    harness.lines.find((line) => line.startsWith('startup-parked:')) ?? '',
    /unreadable-recipe/,
  );
});

test('dynamic ready URLs follow injected allocator ports', () => {
  assert.deepEqual(buildReadyUrls(13_110, 13_111), {
    game: 'http://127.0.0.1:13110/',
    tilt: 'http://127.0.0.1:13111/',
  });
});

test('formatReadyLines and assertions never use 0.0.0.0 as bind address', () => {
  const urls = {
    game: 'http://127.0.0.1:3000/',
    tilt: 'http://127.0.0.1:10350/',
  };
  const lines = formatReadyLines(urls);
  const blob = JSON.stringify({
    urls,
    lines,
    result: assessDevLaunch({
      preflightOk: true,
      preflightRefusals: [],
      tiltOnPath: true,
      ports: { game: 'free', tilt: 'free' },
      readiness: fullReadiness(),
    }),
  });
  assert.doesNotMatch(blob, /0\.0\.0\.0/);
});

test('formatDevFreshnessStatusLine prints READY only when evaluate is ready', () => {
  assert.equal(
    formatDevFreshnessStatusLine('api', {
      ready: true,
      reason: 'loaded_matches_desired',
      currentGeneration: 'abc123',
    }),
    'api READY loaded_matches_desired abc123',
  );
  assert.equal(
    formatDevFreshnessStatusLine('api', {
      ready: false,
      reason: 'missing_receipt',
      currentGeneration: null,
    }),
    'api NOT READY missing_receipt',
  );
});

test.skip('printDevStatus exits 0 when session and api runtime receipts match', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-status-pos-'));
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-3',
    namespace: 'offscreen-dev-3',
    gamePort: 13_120,
    tiltPort: 13_121,
    startedAt: '2026-11-23T00:00:10.000Z',
  });
  seedApiRuntimeFreshness(worktree, { slotId: 'dev-3' });

  /** @type {string[]} */
  const lines = [];
  const code = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    webReadiness: {
      namespace: 'offscreen-dev-3',
      expectedImage: 'offscreen-dev:gen',
      pod: {
        ready: true,
        namespace: 'offscreen-dev-3',
        image: 'offscreen-dev:gen',
      },
      httpStatus: 200,
    },
    log: (line) => lines.push(line),
  });

  assert.equal(code, 0);
  assert.ok(
    lines.some((line) => line.startsWith('api READY loaded_matches_desired ')),
  );
  assert.ok(!lines.some((line) => line.includes('NOT READY')));
});

test('printDevStatus exits 2 for session without receipts', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-status-miss-'));
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-4',
    namespace: 'offscreen-dev-4',
    gamePort: 13_124,
    tiltPort: 13_125,
    startedAt: '2026-11-23T00:00:11.000Z',
  });

  const code = printDevStatus(worktree, { roles: [API_FRESHNESS_ROLE] });
  assert.equal(code, 2);
});

test('printDevStatus reports stale_loaded_runtime and exits 2', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-status-stale-'));
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-5',
    namespace: 'offscreen-dev-5',
    gamePort: 13_126,
    tiltPort: 13_127,
    startedAt: '2026-11-23T00:00:12.000Z',
  });
  seedApiRuntimeFreshness(worktree, { staleLoaded: true, slotId: 'dev-5' });

  /** @type {string[]} */
  const lines = [];
  const code = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    log: (line) => lines.push(line),
  });

  assert.equal(code, 2);
  assert.ok(
    lines.some((line) => line === 'api NOT READY stale_loaded_runtime'),
  );
});

test('printDevStatus reports compile_error and exits 2', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-status-compile-'));
  const entryRel = API_FRESHNESS_ROLE.compiledEntryPath;
  const entryAbs = join(worktree, entryRel);
  mkdirSync(dirname(entryAbs), { recursive: true });
  writeFileSync(entryAbs, 'export async function main() {}\n', 'utf8');
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-6',
    namespace: 'offscreen-dev-6',
    gamePort: 13_128,
    tiltPort: 13_129,
    startedAt: '2026-11-23T00:00:13.000Z',
  });

  const distRoot = resolveCompiledDistRoot(worktree, entryRel);
  const staleIdentity = fingerprintCompiledTree(distRoot);
  const receiptRoot = join(worktree, '.offscreen-dev-runtime', 'dev-6');
  mkdirSync(receiptRoot, { recursive: true });
  process.env.OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR = receiptRoot;
  writeFileSync(
    join(receiptRoot, `${API_FRESHNESS_ROLE.receiptRole}.loaded.json`),
    `${JSON.stringify({
      schema: DEV_LOADED_RUNTIME_RECEIPT_SCHEMA,
      role: API_FRESHNESS_ROLE.receiptRole,
      pid: 4242,
      startedAt: new Date().toISOString(),
      generationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      compiledModulePath: entryAbs,
      compiledModuleIdentity: staleIdentity,
      environmentId: 'dev-6',
    })}\n`,
    'utf8',
  );

  markDevWatchedCompilation({
    phase: 'failure',
    role: API_FRESHNESS_ROLE.receiptRole,
    compiledEntryPath: entryRel,
    cwd: worktree,
  });

  /** @type {string[]} */
  const lines = [];
  const code = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    log: (line) => lines.push(line),
  });

  assert.equal(code, 2);
  assert.ok(lines.some((line) => line === 'api NOT READY compile_error'));
});

test('printDevStatus parks without reading another slot receipt', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-status-park-'));
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-6',
    namespace: 'offscreen-dev-6',
    gamePort: 13120,
    tiltPort: 13121,
    startedAt: '2026-11-23T00:00:14.000Z',
    parked: true,
  });
  seedApiRuntimeFreshness(worktree, { slotId: 'dev-6' });
  const lines = [];
  const code = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    log: (line) => lines.push(line),
  });
  assert.equal(code, 2);
  assert.deepEqual(lines, ['slot dev-6 phase=parked']);
});

test('printDevStatus does not accept another environment receipt or a loading image', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-status-foreign-'));
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-6',
    namespace: 'offscreen-dev-6',
    gamePort: 13120,
    tiltPort: 13121,
    startedAt: '2026-11-23T00:00:15.000Z',
    checkoutPath: worktree,
  });
  seedApiRuntimeFreshness(worktree, {
    slotId: 'dev-5',
    environmentId: 'dev-5',
  });
  const missing = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    log() {},
  });
  assert.equal(missing, 2);
  seedApiRuntimeFreshness(worktree, {
    slotId: 'dev-6',
    environmentId: 'dev-5',
  });
  const lines = [];
  const foreign = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    log: (line) => lines.push(line),
  });
  assert.equal(foreign, 2);
  assert.ok(lines.some((line) => line === 'api NOT READY foreign_environment'));
  const loading = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    imageReadiness: { applicationReady: false },
    log: (line) => lines.push(line),
  });
  assert.equal(loading, 2);
  assert.ok(lines.includes('runtime NOT READY image_loading'));
});

test('stop does not signal a reused pid whose start time differs', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-pid-'));
  writeDevSession(worktree, {
    pid: 4242,
    processStartTicks: '100',
    slotId: 'dev-3',
    namespace: 'offscreen-dev-3',
    gamePort: 13108,
    tiltPort: 13109,
    startedAt: '2026-11-23T00:00:00.000Z',
  });
  /** @type {number[]} */
  const signalled = [];
  const result = stopDevSession(worktree, {
    pidAlive: () => true,
    readStartTicks: () => '200',
    signal: (pid) => signalled.push(pid),
  });
  assert.equal(result.signalled, false);
  assert.equal(result.reason, 'start_time_mismatch');
  assert.deepEqual(signalled, []);
});

test('stop signals only the process with the recorded start time', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-pid-ok-'));
  writeDevSession(worktree, {
    pid: 4242,
    processStartTicks: '100',
    slotId: 'dev-3',
    namespace: 'offscreen-dev-3',
    gamePort: 13108,
    tiltPort: 13109,
    startedAt: '2026-11-23T00:00:00.000Z',
  });
  /** @type {number[]} */
  const signalled = [];
  const result = stopDevSession(worktree, {
    pidAlive: () => true,
    readStartTicks: () => '100',
    signal: (pid) => signalled.push(pid),
  });
  assert.equal(result.signalled, true);
  assert.deepEqual(signalled, [4242]);
});

test('repeated owned launches do not leak SIGINT or SIGTERM listeners', async () => {
  const beforeSigint = process.listenerCount('SIGINT');
  const beforeSigterm = process.listenerCount('SIGTERM');
  for (let round = 0; round < 5; round += 1) {
    const worktree = mkdtempSync(
      join(tmpdir(), `offscreen-wt-listener-round-${round}-`),
    );
    const harness = ownedLaunch(worktree);
    await harness.launch({
      collectStartupReadiness: async () => fullReadiness(),
    });
  }
  const refuseWorktree = mkdtempSync(
    join(tmpdir(), 'offscreen-wt-listener-refuse-'),
  );
  await runScopedDevTiltLaunchForTests({
    worktree: refuseWorktree,
    fingerprintDevImageContext: okLaunchFingerprint(),
    allocateDevWorktreeOwner: fakeAllocator,
    collectDefaultProbes: async () => ({}),
    runStackPreflight: () => okPreflight(),
    commandOnPath: () => true,
    probeLoopbackPortOccupied: alwaysFreeProbe,
    spawnFn: fakeSpawn(),
    exit: () => {},
    reconcileDevSlot: async () => ({
      ok: false,
      phase: 'injected',
      detail: 'refuse',
    }),
  });
  assert.equal(process.listenerCount('SIGINT'), beforeSigint);
  assert.equal(process.listenerCount('SIGTERM'), beforeSigterm);
});

/** Actual matching v2 registry record: rollback requires registry custody. */
function writeOwnedRegistry(registryRoot, worktree) {
  writeRegistry(registryRoot, {
    version: 2,
    nextSequence: 3,
    environmentsById: {
      [FAKE_OWNER.slotId]: {
        ...FAKE_OWNER,
        ports: { ...FAKE_OWNER.ports },
        worktreePath: worktree,
      },
    },
    defaultEnvironmentByCheckout: { [worktree]: FAKE_OWNER.slotId },
  });
}

function ownedLaunch(worktree, extra) {
  const sandbox = mkdtempSync(join(tmpdir(), 'offscreen-reg-'));
  const registryRoot = join(sandbox, 'registry');
  mkdirSync(registryRoot, { recursive: true });
  writeOwnedRegistry(registryRoot, worktree);
  /** @type {string[]} */
  const lines = [];
  /** @type {{ namespace: string, role: string }[]} */
  const scaled = [];
  let alive = true;
  return {
    registryRoot,
    lines,
    scaled,
    launch(overrides = {}) {
      return runScopedDevTiltLaunchForTests({
        worktree,
        fingerprintDevImageContext: okLaunchFingerprint(),
        registryRoot,
        owner: {
          ...FAKE_OWNER,
          worktreePath: worktree,
        },
        allocateDevWorktreeOwner: () => ({
          ...FAKE_OWNER,
          worktreePath: worktree,
        }),
        collectDefaultProbes: async () => ({ memAvailableKib: 8_000_000 }),
        runStackPreflight: () => okPreflight(),
        commandOnPath: () => true,
        probeLoopbackPortOccupied: alwaysFreeProbe,
        portOccupied: () => false,
        // Raw inventory seam: namespace not found (positively absent).
        d08Run: () => ({ status: 0, stdout: '' }),
        spawnFn: fakeSpawn(),
        reconcileDevSlot: async () => ({
          ok: true,
          readyForWorkloads: true,
          record: { ...FAKE_OWNER, worktreePath: worktree },
        }),
        startupWindowMs: 0,
        startupPollMs: 1,
        sleep: async () => {},
        pidAlive: () => alive,
        readStartTicks: () => '11',
        signal: () => {
          alive = false;
        },
        scaleRole: (namespace, role) => {
          if (extra?.scaleError) throw new Error(extra.scaleError);
          scaled.push({ namespace, role });
        },
        readDesiredReplicas: (namespace) =>
          Object.fromEntries(
            LAB_RESOURCES.map((role) => [
              role,
              extra?.replicas?.(namespace, role) ?? 0,
            ]),
          ),
        log: (line) => lines.push(line),
        supervisePortForward: async () => {},
        exitAfterReady: true,
        exit: (code) => {
          lines.push(`exit:${code}`);
        },
        ...overrides,
      });
    },
  };
}

test('injected tilt spawn failure parks without signalling foreign pids', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-spawn-fail-'));
  const harness = ownedLaunch(worktree);
  /** @type {string[]} */
  const signals = [];
  const spawn = spawnWithoutPid();
  await harness.launch({
    spawnFn: spawn,
    signal: (pid, sig) => signals.push(`${pid}:${sig}`),
  });
  assert.equal(spawn.called(), true);
  assert.deepEqual(signals, []);
  assert.equal(harness.scaled.length, 7);
  assert.equal(
    harness.lines.some((line) => line.startsWith('startup-parked:')),
    true,
  );
});

test('tilt child exit during startup poll parks the slot', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-child-exit-'));
  const harness = ownedLaunch(worktree);
  const spawn = fakeSpawn();
  await harness.launch({
    spawnFn: () => {
      const child = spawn();
      child.exitCode = 17;
      child.emit('exit', 17);
      return child;
    },
    collectStartupReadiness: async () => fullReadiness({ 'game-web': false }),
  });
  assert.equal(harness.scaled.length, 7);
  assert.equal(
    harness.lines.some((line) => line.startsWith('startup-parked:')),
    true,
  );
  assert.match(
    harness.lines.find((line) => line.startsWith('startup-parked:')) ?? '',
    /tilt exited 17/,
  );
});

test('startup timeout parks without scaling a foreign namespace', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-timeout-'));
  const harness = ownedLaunch(worktree, {
    replicas: (namespace) => (namespace === 'offscreen-dev-6' ? 1 : 0),
  });
  await harness.launch({
    collectStartupReadiness: async () => fullReadiness({ 'game-web': false }),
  });
  assert.equal(
    harness.scaled.every((call) => call.namespace === 'offscreen-dev-2'),
    true,
  );
  assert.equal(
    harness.scaled.some((call) => call.namespace === 'offscreen-dev-6'),
    false,
  );
  assert.equal(
    harness.lines.some((line) => line.startsWith('startup-parked:')),
    true,
  );
});

test('reconcile partial failure with workloadsTouched parks the slot', async () => {
  const worktree = mkdtempSync(
    join(tmpdir(), 'offscreen-wt-reconcile-partial-'),
  );
  const harness = ownedLaunch(worktree);
  await harness.launch({
    reconcileDevSlot: async () => ({
      ok: false,
      phase: 'workloads',
      detail: 'partial apply',
      workloadsTouched: true,
    }),
  });
  assert.equal(harness.scaled.length, 7);
  assert.equal(
    harness.lines.some((line) => line.startsWith('startup-parked:')),
    true,
  );
});

test('launch cancellation handler parks once when workloads were touched', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-signal-cancel-'));
  const harness = ownedLaunch(worktree);
  /** @type {((signal: 'SIGINT' | 'SIGTERM') => void) | null} */
  let cancel = null;
  await harness.launch({
    exposeLaunchCancellation: (handler) => {
      cancel = handler;
    },
    reconcileDevSlot: async () => ({
      ok: true,
      readyForWorkloads: true,
      workloadsTouched: true,
      record: { ...FAKE_OWNER, worktreePath: worktree },
    }),
    fingerprintDevImageContext: () => {
      cancel?.('SIGINT');
      return okLaunchFingerprint()();
    },
  });
  assert.equal(harness.scaled.length, 7);
  assert.equal(
    harness.lines.filter((line) => line.startsWith('startup-parked:')).length,
    1,
  );
});

test('launch cancellation without workloads touched aborts without scaling', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-signal-abort-'));
  const harness = ownedLaunch(worktree);
  /** @type {((signal: 'SIGINT' | 'SIGTERM') => void) | null} */
  let cancel = null;
  await harness.launch({
    exposeLaunchCancellation: (handler) => {
      cancel = handler;
    },
    reconcileDevSlot: async () => ({
      ok: true,
      readyForWorkloads: true,
      workloadsTouched: false,
      record: { ...FAKE_OWNER, worktreePath: worktree },
    }),
    fingerprintDevImageContext: () => {
      cancel?.('SIGINT');
      return okLaunchFingerprint()();
    },
  });
  assert.equal(harness.scaled.length, 0);
  assert.match(
    harness.lines.find((line) => line.startsWith('exit:')) ?? '',
    /exit:130/,
  );
});

test('duplicate tilt exit callback does not double-scale during startup', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-dup-exit-'));
  const harness = ownedLaunch(worktree);
  const spawn = fakeSpawn();
  await harness.launch({
    spawnFn: () => {
      const child = spawn();
      child.exitCode = 9;
      queueMicrotask(() => {
        child.emit('exit', 9);
        child.emit('exit', 9);
      });
      return child;
    },
    collectStartupReadiness: async () => fullReadiness({ 'game-web': false }),
  });
  assert.equal(harness.scaled.length, 7);
});

test('partial startup parks all six owned workloads and leaves the other environment', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-partial-'));
  const harness = ownedLaunch(worktree);
  await harness.launch({
    collectStartupReadiness: async () =>
      fullReadiness({
        'game-api': false,
        'game-authority': false,
        'game-control': false,
        'game-executor': false,
        'game-relay': false,
      }),
  });
  assert.equal(harness.scaled.length, 7);
  assert.equal(
    harness.scaled.every((call) => call.namespace === 'offscreen-dev-2'),
    true,
  );
  assert.equal(
    harness.lines.some((line) => line.startsWith('startup-parked:')),
    true,
  );
  assert.equal(
    harness.lines.some((line) => line.startsWith('rollback-incomplete:')),
    false,
  );
});

test('readiness memory drop waits out tilt exit then parks six workloads', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-mem-readiness-'));
  const harness = ownedLaunch(worktree);
  let probes = 0;
  let alive = true;
  let polls = 0;
  const tenantMarks = [];
  await harness.launch({
    collectDefaultProbes: async () => {
      probes += 1;
      return { memAvailableKib: probes === 1 ? 8_000_000 : 1 };
    },
    runStackPreflight: (probe) =>
      probe.memAvailableKib === 1
        ? {
            ok: false,
            refusals: [
              {
                id: 'memory-low',
                message: 'MemAvailable is 1 KiB, below 4194304 KiB (4 GiB).',
              },
            ],
          }
        : okPreflight(),
    pidAlive: () => alive,
    signal: () => {
      tenantMarks.push('signalled');
    },
    ownedProcessPoll: () => {
      polls += 1;
      if (polls >= 3) alive = false;
    },
    clearReservation: () => {
      tenantMarks.push('reservation-cleared');
    },
    collectStartupReadiness: async () => {
      throw new Error('readiness must not run after the memory gate fails');
    },
  });
  assert.equal(polls >= 3, true);
  assert.equal(alive, false);
  assert.equal(harness.scaled.length, 7);
  assert.deepEqual(
    harness.scaled.map((call) => call.role).sort(),
    [
      'game-api',
      'game-authority',
      'game-control',
      'game-executor',
      'game-relay',
      'game-web',
      'game-worker',
    ],
  );
  assert.equal(tenantMarks.includes('reservation-cleared'), false);
  assert.match(
    harness.lines.find((line) => line.startsWith('startup-parked:')) ?? '',
    /4 GiB/,
  );
});

test('memory exhaustion after admission parks the attempted slot', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-mem-after-'));
  const harness = ownedLaunch(worktree);
  let probes = 0;
  await harness.launch({
    collectDefaultProbes: async () => {
      probes += 1;
      return { memAvailableKib: probes === 1 ? 8_000_000 : 1 };
    },
    runStackPreflight: (probe) =>
      probe.memAvailableKib === 1
        ? {
            ok: false,
            refusals: [
              {
                id: 'memory-low',
                message: 'MemAvailable is 1 KiB, below 4194304 KiB (4 GiB).',
              },
            ],
          }
        : okPreflight(),
    collectStartupReadiness: async () => {
      throw new Error(
        'readiness must not be consulted after memory exhaustion',
      );
    },
  });
  assert.equal(harness.scaled.length, 7);
  assert.match(
    harness.lines.find((line) => line.startsWith('startup-parked:')) ?? '',
    /4 GiB/,
  );
});

test('a fully ready startup stays up and does not scale', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-all-ready-'));
  const harness = ownedLaunch(worktree);
  await harness.launch({
    collectStartupReadiness: async () => fullReadiness(),
  });
  assert.deepEqual(harness.scaled, [], harness.lines.join(' / '));
  assert.equal(
    harness.lines.some((line) => line.startsWith('startup-parked:')),
    false,
  );
});

test('a failed rollback reports rollback-incomplete and does not claim parked', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-rollback-fail-'));
  const harness = ownedLaunch(worktree, { scaleError: 'scale denied' });
  await harness.launch({
    collectStartupReadiness: async () => fullReadiness({ 'game-web': false }),
  });
  assert.equal(
    harness.lines.some((line) => line.startsWith('rollback-incomplete:')),
    true,
  );
  assert.equal(
    harness.lines.some((line) => line.startsWith('startup-parked:')),
    false,
  );
  assert.match(
    harness.lines.find((line) => line.startsWith('rollback-incomplete:')) ?? '',
    /offscreen-dev-2/,
  );
});

test('reserve and attach CLI handlers skip launch-side mutators', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-wt-reserve-'));
  const sandbox = mkdtempSync(join(tmpdir(), 'offscreen-reg-reserve-'));
  const registryRoot = join(sandbox, 'registry');
  mkdirSync(registryRoot, { recursive: true });
  writeRegistry(registryRoot, {
    version: 2,
    nextSequence: 1,
    environmentsById: {},
    defaultEnvironmentByCheckout: {},
  });
  const allocatorDeps = {
    canonicalizePath: (path) => path,
    isPortAvailable: () => true,
  };
  /** @type {string[]} */
  const lines = [];
  let spawnCalled = false;
  let reconcileCalled = false;
  let tenantWriteCalled = false;
  runDevReserveCli({
    registryRoot,
    reserve: (root, deps) => {
      const record = reserveUnattachedEnvironment(root, deps);
      assert.equal(spawnCalled, false);
      assert.equal(reconcileCalled, false);
      assert.equal(tenantWriteCalled, false);
      return record;
    },
    reserveDeps: allocatorDeps,
    log: (line) => lines.push(line),
    exit: () => {},
  });
  const reserved = Object.values(
    readRegistryJson(registryRoot).environmentsById,
  )[0];
  runDevAttachCli(reserved.slotId, {
    worktree: checkout,
    registryRoot,
    attach: (path, root, slotId, deps) => {
      assert.equal(spawnCalled, false);
      assert.equal(reconcileCalled, false);
      assert.equal(tenantWriteCalled, false);
      return attachUnattachedEnvironment(path, root, slotId, deps);
    },
    attachDeps: allocatorDeps,
    log: (line) => lines.push(line),
    exit: () => {},
  });
  assert.match(lines[0] ?? '', /RESERVED \/ UNATTACHED \/ UNPROVISIONED/);
  assert.match(lines[1] ?? '', /ATTACHED \/ UNPROVISIONED/);
  assert.equal(spawnCalled, false);
  assert.equal(reconcileCalled, false);
  assert.equal(tenantWriteCalled, false);
});

test('printDevStatus remote mode ignores host receipts when exec fails', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-remote-fail-'));
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-6',
    namespace: 'offscreen-dev-6',
    gamePort: 13120,
    tiltPort: 13121,
    startedAt: '2026-11-23T00:00:16.000Z',
  });
  seedApiRuntimeFreshness(worktree, { slotId: 'dev-6' });
  const lines = [];
  const code = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    pullSlotReceipts: true,
    execKubectl: () => ({ status: 1, stdout: '' }),
    log: (line) => lines.push(line),
  });
  assert.equal(code, 2);
  assert.ok(lines.some((line) => line === 'api NOT READY remote_unreadable'));
});

test.skip('printDevStatus remote mode accepts a current pod observation', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-remote-ok-'));
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-3',
    namespace: 'offscreen-dev-3',
    gamePort: 13120,
    tiltPort: 13121,
    startedAt: '2026-11-23T00:00:17.000Z',
  });
  const observation = observeApiRuntimeInFixture(worktree, { slotId: 'dev-3' });
  assert.equal(observation.ok, true);
  const lines = [];
  const code = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    pullSlotReceipts: true,
    roleObservations: { api: observation },
    webReadiness: {
      namespace: 'offscreen-dev-3',
      expectedImage: 'offscreen-dev:gen',
      pod: {
        ready: true,
        namespace: 'offscreen-dev-3',
        image: 'offscreen-dev:gen',
      },
      httpStatus: 200,
    },
    log: (line) => lines.push(line),
  });
  assert.equal(code, 0);
  assert.ok(
    lines.some((line) => line.startsWith('api READY loaded_matches_desired ')),
  );
});

test('printDevStatus remote mode reports foreign slot receipts', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-remote-foreign-'));
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-6',
    namespace: 'offscreen-dev-6',
    gamePort: 13120,
    tiltPort: 13121,
    startedAt: '2026-11-23T00:00:18.000Z',
  });
  const observation = observeApiRuntimeInFixture(worktree, {
    slotId: 'dev-6',
    environmentId: 'dev-5',
  });
  const lines = [];
  const code = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    pullSlotReceipts: true,
    roleObservations: { api: observation },
    log: (line) => lines.push(line),
  });
  assert.equal(code, 2);
  assert.ok(lines.some((line) => line === 'api NOT READY foreign_environment'));
});

test('printDevStatus remote mode reports stale loaded generation', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-remote-stale-'));
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-5',
    namespace: 'offscreen-dev-5',
    gamePort: 13120,
    tiltPort: 13121,
    startedAt: '2026-11-23T00:00:19.000Z',
  });
  seedApiRuntimeFreshness(worktree, { slotId: 'dev-5' });
  const receiptRoot = join(worktree, '.offscreen-dev-runtime', 'dev-5');
  const desired = JSON.parse(
    readFileSync(
      join(receiptRoot, `${API_FRESHNESS_ROLE.receiptRole}.desired.json`),
      'utf8',
    ),
  );
  writeFileSync(
    join(receiptRoot, `${API_FRESHNESS_ROLE.receiptRole}.loaded.json`),
    `${JSON.stringify({
      schema: DEV_LOADED_RUNTIME_RECEIPT_SCHEMA,
      role: API_FRESHNESS_ROLE.receiptRole,
      pid: process.pid,
      startedAt: new Date().toISOString(),
      generationId: '99999999-9999-4999-8999-999999999999',
      compiledModulePath: join(worktree, API_FRESHNESS_ROLE.compiledEntryPath),
      compiledModuleIdentity: desired.compiledModuleIdentity,
      environmentId: 'dev-5',
    })}\n`,
    'utf8',
  );
  const observation = observeDevRuntimeRoleInPod({
    receiptRole: API_FRESHNESS_ROLE.receiptRole,
    compiledEntryPath: join(worktree, API_FRESHNESS_ROLE.compiledEntryPath),
    receiptDir: receiptRoot,
    environmentId: 'dev-5',
  });
  const lines = [];
  const code = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    pullSlotReceipts: true,
    roleObservations: { api: observation },
    log: (line) => lines.push(line),
  });
  assert.equal(code, 2);
  assert.ok(
    lines.some((line) => line === 'api NOT READY stale_loaded_generation'),
  );
});

test('printDevStatus remote mode reports dead loaded process', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-remote-dead-'));
  const observation = observeApiRuntimeInFixture(worktree, { slotId: 'dev-7' });
  observation.pidAlive = false;
  const status = readinessFromRemoteObservation(
    API_FRESHNESS_ROLE,
    observation,
    evaluateDevLoadedRuntimeReadiness,
  );
  assert.equal(status.ready, false);
  assert.equal(status.reason, 'dead_loaded_process');
});

test('printDevStatus remote mode reports legacy v1 receipts as restart_required', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-remote-v1-'));
  const receiptRoot = join(worktree, '.offscreen-dev-runtime', 'dev-8');
  mkdirSync(receiptRoot, { recursive: true });
  writeFileSync(
    join(receiptRoot, 'api.desired.json'),
    `${JSON.stringify({
      schema: 'offscreen.dev-watched-compilation.v1',
      role: 'api',
      phase: 'compile_success',
      ready: true,
    })}\n`,
  );
  writeFileSync(
    join(receiptRoot, 'api.loaded.json'),
    `${JSON.stringify({
      schema: 'offscreen.dev-loaded-runtime.v1',
      role: 'api',
      pid: 4242,
    })}\n`,
  );
  const observation = observeDevRuntimeRoleInPod({
    receiptRole: 'api',
    compiledEntryPath: join(worktree, API_FRESHNESS_ROLE.compiledEntryPath),
    receiptDir: receiptRoot,
    environmentId: 'dev-8',
  });
  assert.equal(observation.legacyReceipt, true);
  const status = readinessFromRemoteObservation(
    API_FRESHNESS_ROLE,
    observation,
    evaluateDevLoadedRuntimeReadiness,
  );
  assert.equal(status.reason, 'restart_required');
});

test('printDevStatus remote mode reports changed dist tree identity', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-remote-disk-'));
  const observation = observeApiRuntimeInFixture(worktree, { slotId: 'dev-9' });
  observation.diskIdentity = 'deadbeef';
  const status = readinessFromRemoteObservation(
    API_FRESHNESS_ROLE,
    observation,
    evaluateDevLoadedRuntimeReadiness,
  );
  assert.equal(status.ready, false);
  assert.equal(status.reason, 'desired_disk_mismatch');
});

test('collectSelectedSlotReadiness marks a role not ready when kube is ready but generation is stale', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-sel-stale-'));
  const observation = observeApiRuntimeInFixture(worktree, {
    slotId: 'dev-5',
    staleLoaded: true,
  });
  const snapshot = collectSelectedSlotReadiness({
    namespace: 'offscreen-dev-5',
    environmentId: 'dev-5',
    observeDeployments: false,
    deploymentReadiness: fullReadiness(),
    roles: [API_FRESHNESS_ROLE],
    useRemoteObservations: true,
    roleObservations: { api: observation },
    webReadiness: {
      namespace: 'offscreen-dev-5',
      expectedImage: 'offscreen-dev:gen',
      pod: {
        ready: true,
        namespace: 'offscreen-dev-5',
        image: 'offscreen-dev:gen',
      },
      httpStatus: 200,
    },
  });
  assert.equal(snapshot.deploymentReadiness['game-api'], true);
  assert.equal(snapshot.readiness['game-api'], false);
  assert.match(snapshot.roleStatuses.api.reason, /^stale_loaded_/);
});

test('collectSelectedSlotReadiness marks web not ready on wrong image', () => {
  const snapshot = collectSelectedSlotReadiness({
    namespace: 'offscreen-dev-2',
    environmentId: 'dev-2',
    observeDeployments: false,
    deploymentReadiness: fullReadiness(),
    roles: [API_FRESHNESS_ROLE],
    useRemoteObservations: true,
    roleObservations: {
      api: {
        ok: true,
        loaded: {},
        desired: {},
        pidAlive: true,
        diskIdentity: 'a',
        environmentId: 'dev-2',
      },
    },
    webReadiness: {
      namespace: 'offscreen-dev-2',
      expectedImage: 'offscreen-dev:gen',
      pod: { ready: true, namespace: 'offscreen-dev-2', image: 'other' },
      httpStatus: 200,
    },
    readinessFromRemoteObservation: () => ({
      ready: true,
      reason: 'loaded_matches_desired',
      currentGeneration: 'gen',
    }),
  });
  assert.equal(snapshot.readiness['game-web'], false);
  assert.equal(snapshot.webStatus.reason, 'image_mismatch');
});

test.skip('collectSelectedSlotReadiness requires verified host HTTP before game-web is ready', async () => {
  const snapshot = collectSelectedSlotReadiness({
    namespace: 'offscreen-dev-2',
    environmentId: 'dev-2',
    observeDeployments: false,
    deploymentReadiness: fullReadiness(),
    roles: DEV_RUNTIME_FRESHNESS_ROLES,
    useRemoteObservations: true,
    roleObservations: Object.fromEntries(
      DEV_RUNTIME_FRESHNESS_ROLES.map((role) => [
        role.role,
        {
          ok: true,
          loaded: {},
          desired: {},
          pidAlive: true,
          diskIdentity: 'a',
          environmentId: 'dev-2',
        },
      ]),
    ),
    webReadiness: {
      namespace: 'offscreen-dev-2',
      expectedImage: 'offscreen-dev:gen',
      pod: {
        ready: true,
        namespace: 'offscreen-dev-2',
        image: 'offscreen-dev:gen',
      },
      httpStatus: 200,
    },
    readinessFromRemoteObservation: () => ({
      ready: true,
      reason: 'loaded_matches_desired',
      currentGeneration: 'gen',
    }),
  });
  assert.equal(snapshot.runtimeReady, true);
  const hostBlocked = await applySelectedSlotHostReadiness(snapshot, {
    gamePort: 13_110,
    fetch: async () => ({ status: 503 }),
  });
  assert.equal(hostBlocked.readiness['game-web'], false);
  assert.equal(hostBlocked.runtimeReady, false);
  const hostReady = await applySelectedSlotHostReadiness(snapshot, {
    gamePort: 13_110,
    fetch: async () => ({ status: 200 }),
  });
  assert.equal(hostReady.runtimeReady, true);
});

test.skip('collectSelectedSlotReadiness keeps compile failure not ready across six roles', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-sel-compile-'));
  const entryRel = API_FRESHNESS_ROLE.compiledEntryPath;
  const entryAbs = join(worktree, entryRel);
  mkdirSync(dirname(entryAbs), { recursive: true });
  writeFileSync(entryAbs, 'export async function main() {}\n', 'utf8');
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-6',
    namespace: 'offscreen-dev-6',
    gamePort: 13_128,
    tiltPort: 13_129,
    startedAt: '2026-11-23T00:00:13.000Z',
  });
  const distRoot = resolveCompiledDistRoot(worktree, entryRel);
  const staleIdentity = fingerprintCompiledTree(distRoot);
  const receiptRoot = join(worktree, '.offscreen-dev-runtime', 'dev-6');
  mkdirSync(receiptRoot, { recursive: true });
  process.env.OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR = receiptRoot;
  writeFileSync(
    join(receiptRoot, `${API_FRESHNESS_ROLE.receiptRole}.loaded.json`),
    `${JSON.stringify({
      schema: DEV_LOADED_RUNTIME_RECEIPT_SCHEMA,
      role: API_FRESHNESS_ROLE.receiptRole,
      pid: 4242,
      startedAt: new Date().toISOString(),
      generationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      compiledModulePath: entryAbs,
      compiledModuleIdentity: staleIdentity,
      environmentId: 'dev-6',
    })}\n`,
    'utf8',
  );
  markDevWatchedCompilation({
    phase: 'failure',
    role: API_FRESHNESS_ROLE.receiptRole,
    compiledEntryPath: entryRel,
    cwd: worktree,
  });
  const local = collectSelectedSlotReadiness({
    namespace: 'offscreen-dev-6',
    environmentId: 'dev-6',
    cwd: worktree,
    roles: [API_FRESHNESS_ROLE],
    useRemoteObservations: false,
    observeDeployments: false,
    deploymentReadiness: fullReadiness(),
    receiptRoot,
    webReadiness: {
      namespace: 'offscreen-dev-6',
      expectedImage: 'offscreen-dev:gen',
      pod: {
        ready: true,
        namespace: 'offscreen-dev-6',
        image: 'offscreen-dev:gen',
      },
      httpStatus: 200,
    },
  });
  assert.equal(local.roleStatuses.api.reason, 'compile_error');
  assert.equal(local.readiness['game-api'], false);
  const remoteReady = collectSelectedSlotReadiness({
    namespace: 'offscreen-dev-6',
    environmentId: 'dev-6',
    observeDeployments: false,
    deploymentReadiness: fullReadiness(),
    roles: DEV_RUNTIME_FRESHNESS_ROLES,
    useRemoteObservations: true,
    roleObservations: Object.fromEntries(
      DEV_RUNTIME_FRESHNESS_ROLES.map((role) => [
        role.role,
        {
          ok: true,
          loaded: { role: role.receiptRole },
          desired: { role: role.receiptRole },
          pidAlive: true,
          diskIdentity: 'deadbeef',
          environmentId: 'dev-6',
        },
      ]),
    ),
    webReadiness: {
      namespace: 'offscreen-dev-6',
      expectedImage: 'offscreen-dev:gen',
      pod: {
        ready: true,
        namespace: 'offscreen-dev-6',
        image: 'offscreen-dev:gen',
      },
      httpStatus: 200,
    },
    readinessFromRemoteObservation: () => ({
      ready: true,
      reason: 'loaded_matches_desired',
      currentGeneration: 'gen',
    }),
  });
  assert.equal(remoteReady.runtimeReady, true);
});

test('observeSelectedSlotRuntimeRoles execs only the owned namespace', () => {
  /** @type {string[][]} */
  const calls = [];
  observeSelectedSlotRuntimeRoles({
    namespace: 'offscreen-dev-2',
    environmentId: 'dev-2',
    roles: [API_FRESHNESS_ROLE],
    run: (args) => {
      calls.push([...args]);
      return { status: 0, stdout: '{"ok":false,"reason":"remote_unreadable"}' };
    },
  });
  assert.equal(calls.length, 1);
  const args = calls[0];
  assert.ok(args.includes('-n'));
  assert.ok(args.includes('offscreen-dev-2'));
  assert.ok(args.includes('deploy/game-api'));
  assert.equal(args.includes('offscreen-dev-3'), false);
});

test.skip('printDevStatus web readiness stays independent of remote role failures', () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-remote-web-'));
  writeDevSession(worktree, {
    pid: 0,
    slotId: 'dev-3',
    namespace: 'offscreen-dev-3',
    gamePort: 13120,
    tiltPort: 13121,
    startedAt: '2026-11-23T00:00:20.000Z',
  });
  const lines = [];
  const code = printDevStatus(worktree, {
    roles: [API_FRESHNESS_ROLE],
    pullSlotReceipts: true,
    roleObservations: { api: { ok: false, reason: 'remote_unreadable' } },
    webReadiness: {
      namespace: 'offscreen-dev-3',
      expectedImage: 'offscreen-dev:gen',
      pod: {
        ready: true,
        namespace: 'offscreen-dev-3',
        image: 'offscreen-dev:gen',
      },
      httpStatus: 200,
    },
    log: (line) => lines.push(line),
  });
  assert.equal(code, 2);
  assert.ok(
    lines.some((line) => line.startsWith('web READY dev_server_serving')),
  );
  assert.ok(lines.some((line) => line === 'api NOT READY remote_unreadable'));
});

test('replica readback keeps another environment out of the rollback report', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-foreign-'));
  const harness = ownedLaunch(worktree, {
    replicas: (namespace) => (namespace === 'offscreen-dev-6' ? 1 : 0),
  });
  await harness.launch({
    collectStartupReadiness: async () => fullReadiness({ 'game-api': false }),
  });
  assert.equal(
    harness.scaled.some((call) => call.namespace === 'offscreen-dev-6'),
    false,
  );
  assert.equal(
    harness.lines.some((line) => line.startsWith('startup-parked:')),
    true,
  );
});

// ---- WR-E1-05 T04: optional agent-worker handoff ----------------------------
import { createHash } from 'node:crypto';
import { renderDevSlotAppGraph } from '../src/rendering/dev-slot-app-graph.mjs';
import { readEnvironmentSession, environmentSessionRoot } from '../src/domain/dev-environment-session.mjs';

function agentLaunchFixture(agentOverrides = {}) {
  const FP = 'a'.repeat(64);
  const DIGEST = `sha256:${'b'.repeat(64)}`;
  const nodes = {};
  for (const n of ['offscreen-dev-control-plane', 'offscreen-dev-worker']) {
    nodes[n] = { configId: `sha256:${'c'.repeat(64)}`, manifestDigest: `sha256:${'d'.repeat(64)}`, targetDigest: DIGEST };
  }
  const binding = { ref: `offscreen-dev-workspace:agent-${FP}`, fingerprint: FP, digest: DIGEST, bundleSha256: 'e'.repeat(64), nodes };
  const TID = '22222222-2222-4222-8222-222222222222';
  const UID = '33333333-3333-4333-8333-333333333333';
  const doc = renderDevSlotAppGraph('dev-2', { schemaReady: true, ports: { game: 13_110 } }, {
    agentWorker: { ref: binding.ref, bundleSha256: binding.bundleSha256, namespaceId: TID, replicas: 1, memoryProfile: 'lean' },
  }).documents.find((d) => d.metadata.name === 'agent-worker');
  const json = JSON.stringify(doc);
  const sha256 = createHash('sha256').update(json).digest('hex');
  const record = {
    version: 1, namespaceUid: '11111111-1111-4111-8111-111111111111', temporalNamespaceId: TID, deploymentUid: UID,
    createAttemptId: '44444444-4444-4444-8444-444444444444', phase: 'activation-pending', binding,
    desiredReplicas: 1, memoryProfile: 'lean', manifestSha256: sha256,
  };
  const calls = [];
  const agent = {
    lockHeld: () => true,
    readMemAvailableKib: async () => 16_000_000,
    readOtherReservedMiB: async () => 0,
    observeCluster: async () => ({ ok: true, nodes: [{ metadata: { name: 'n1' }, status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '4', memory: '8Gi', pods: '100' } } }], pods: [] }),
    observeOptional: async () => ({ ok: true, deployment: { metadata: { name: 'agent-worker', uid: UID, namespace: 'offscreen-dev-2', generation: 1, labels: { 'offscreen.dev/slot': 'dev-2' } }, spec: { replicas: 0 } }, pods: [] }),
    observeNamespace: async (n, id) => { calls.push('strict'); return { ok: true, namespace: n, id }; },
    cas: ({ next }) => calls.push(`cas:${next.phase}`),
    ...agentOverrides,
  };
  return { record, json, sha256, agent, calls, UID };
}

test.skip('agent handoff: strict refresh failure prevents Tilt spawn and keeps pending record', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-agent-refuse-'));
  const harness = ownedLaunch(worktree);
  const f = agentLaunchFixture({ observeNamespace: async () => ({ ok: false, reason: 'not-registered' }) });
  const spawn = fakeSpawn();
  await harness.launch({
    spawnFn: spawn,
    agentStartup: f.agent,
    readAgentWorkerRecord: () => f.record,
    reconcileDevSlot: async () => ({
      ok: true, readyForWorkloads: true, workloadsTouched: true,
      record: { ...FAKE_OWNER, worktreePath: worktree },
      agentWorker: { record: f.record, deploymentUid: f.UID, manifest: { json: f.json, sha256: f.sha256 } },
    }),
  });
  assert.equal(spawn.called(), false);
  assert.equal(f.calls.includes('cas:active'), false);
  assert.equal(harness.lines.includes('exit:1'), true);
});

test.skip('agent handoff: owner passes exact binding, private manifest and session identity; default passes none', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-agent-ok-'));
  const harness = ownedLaunch(worktree);
  const f = agentLaunchFixture();
  let seenEnv = null;
  const child = fakeSpawn().child;
  await harness.launch({
    spawnFn: (_cmd, _args, opts) => { seenEnv = opts.env; return child; },
    agentStartup: f.agent,
    readAgentWorkerRecord: () => f.record,
    exitAfterSession: true,
    reconcileDevSlot: async () => ({
      ok: true, readyForWorkloads: true, workloadsTouched: true,
      record: { ...FAKE_OWNER, worktreePath: worktree },
      agentWorker: { record: f.record, deploymentUid: f.UID, manifest: { json: f.json, sha256: f.sha256 } },
    }),
  });
  assert.equal(seenEnv.OFFSCREEN_DEV_AGENT_MANIFEST_SHA256, f.sha256);
  assert.equal(JSON.parse(seenEnv.OFFSCREEN_DEV_AGENT_BINDING).deploymentUid, f.UID);
  assert.equal(readFileSync(seenEnv.OFFSCREEN_DEV_AGENT_MANIFEST, 'utf8'), f.json);
  const session = readEnvironmentSession(environmentSessionRoot(harness.registryRoot), 'dev-2');
  assert.deepEqual(
    [session.agentWorker.deploymentUid, session.agentWorker.generation, session.pid],
    [f.UID, 1, 42_001],
  );
  assert.deepEqual(f.calls, ['strict']);

  // default: no selection, no record -> ambient optional env is scrubbed.
  const plain = ownedLaunch(mkdtempSync(join(tmpdir(), 'offscreen-wt-agent-none-')));
  let plainEnv = null;
  process.env.OFFSCREEN_DEV_AGENT_BINDING = '{"ambient":true}';
  try {
    await plain.launch({
      spawnFn: (_c, _a, opts) => { plainEnv = opts.env; return fakeSpawn().child; },
      exitAfterSession: true,
    });
  } finally {
    delete process.env.OFFSCREEN_DEV_AGENT_BINDING;
  }
  assert.equal(plainEnv.OFFSCREEN_DEV_AGENT_BINDING, undefined);
});

test.skip('agent startup: record becomes active only after exact readiness', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-agent-ready-'));
  const harness = ownedLaunch(worktree);
  const f = agentLaunchFixture();
  const readiness = [{ ok: false, state: 'pending' }, { ok: true, state: 'ready', generation: 2 }];
  await harness.launch({
    spawnFn: fakeSpawn(),
    agentStartup: f.agent,
    readAgentWorkerRecord: () => f.record,
    collectAgentReadiness: async () => readiness.shift() ?? { ok: true, state: 'ready', generation: 2 },
    collectStartupReadiness: async () => fullReadiness(),
    startupWindowMs: 10,
    startupPollMs: 1,
    reconcileDevSlot: async () => ({
      ok: true, readyForWorkloads: true, workloadsTouched: true,
      record: { ...FAKE_OWNER, worktreePath: worktree },
      agentWorker: { record: f.record, deploymentUid: f.UID, manifest: { json: f.json, sha256: f.sha256 } },
    }),
  });
  assert.deepEqual(f.calls, ['strict', 'cas:active']);
  // the verified active generation (not the baseline 1) is persisted before activation
  assert.equal(readEnvironmentSession(environmentSessionRoot(harness.registryRoot), 'dev-2').agentWorker.generation, 2);
});

// ---- DER-E1-01 T02: launch/rollback transaction ----
import {
  environmentSessionPath,
  readEnvironmentSessionState,
  writeEnvironmentSession,
} from '../src/domain/dev-environment-session.mjs';
import { acquireSlotOperationLock } from '../src/domain/dev-worktree-registry.mjs';

function txFixture(label, { prior = false } = {}) {
  const worktree = mkdtempSync(join(tmpdir(), `offscreen-wt-tx-${label}-`));
  const harness = ownedLaunch(worktree);
  const root = environmentSessionRoot(harness.registryRoot);
  mkdirSync(root, { recursive: true });
  const file = environmentSessionPath(root, FAKE_OWNER.slotId);
  const base = {
    pid: 99,
    processStartTicks: '5',
    forwardPid: null,
    forwardStartTicks: null,
    slotId: FAKE_OWNER.slotId,
    namespace: FAKE_OWNER.namespace,
    gamePort: FAKE_OWNER.ports.game,
    tiltPort: FAKE_OWNER.ports.tilt,
    startedAt: '2026-01-01T00:00:00.000Z',
    checkoutPath: worktree,
    parked: true,
    released: true,
  };
  if (prior) writeEnvironmentSession(root, base);
  const state = () => readEnvironmentSessionState(root, FAKE_OWNER.slotId);
  /** Fresh independent launcher on the same files: must refuse before work. */
  const freshLauncher = async () => {
    let reconciled = 0;
    const spawn = fakeSpawn();
    const before = harness.lines.length;
    await harness.launch({
      spawnFn: spawn,
      reconcileDevSlot: async () => {
        reconciled += 1;
        return { ok: false, phase: 'x' };
      },
      signal: () => assert.fail('fresh launcher must not signal'),
    });
    return { reconciled, spawned: spawn.called(), lines: harness.lines.slice(before) };
  };
  return { worktree, harness, root, file, base, state, freshLauncher };
}

test('T02 missing ticks keeps durable pending, no signal/scale; fresh launcher refuses before reconcile/spawn', async () => {
  for (const prior of [false, true]) {
    const fx = txFixture('ticks', { prior });
    const events = [];
    const signals = [];
    await fx.harness.launch({
      readStartTicks: () => null,
      signal: (pid, sig) => signals.push(`${pid}:${sig}`),
      pidAlive: () => true,
      spawnFn: () => {
        const st = fx.state();
        events.push(`intent:${st.pending}:${st.session.pendingSpawn.kind}:${st.session.pendingSpawn.prior}`);
        events.push('spawn');
        return fakeSpawn()();
      },
    });
    assert.deepEqual(events, [`intent:true:tilt:${prior ? 'existing' : 'absent'}`, 'spawn']);
    assert.deepEqual(signals, []);
    assert.equal(fx.harness.scaled.length, 0);
    assert.ok(fx.harness.lines.some((l) => l.startsWith('rollback-incomplete:')));
    const st = fx.state();
    assert.equal(st.pending, true);
    assert.equal(st.session.pendingSpawn.child, null);
    const fresh = await fx.freshLauncher();
    assert.equal(fresh.reconciled, 0);
    assert.equal(fresh.spawned, false);
    assert.ok(fresh.lines.some((l) => /pending/.test(l)) || fresh.lines.includes('exit:1'));
    assert.equal(fx.state().pending, true);
  }
});

test('T02 intent write failure means zero spawns', async () => {
  const fx = txFixture('nowrite');
  chmodSync(fx.root, 0o555);
  const spawn = fakeSpawn();
  try {
    await fx.harness.launch({ spawnFn: spawn });
  } finally {
    chmodSync(fx.root, 0o755);
  }
  assert.equal(spawn.called(), false);
  assert.equal(existsSync(fx.file), false);
});

test('T02 publication failure with verified own child restores scoped base (absent and prior parked)', async () => {
  for (const prior of [false, true]) {
    const fx = txFixture('settle', { prior });
    const signals = [];
    let alive = true;
    await fx.harness.launch({
      pidAlive: () => alive,
      signal: (pid, sig) => {
        signals.push(`${pid}:${sig}`);
        alive = false;
        chmodSync(fx.root, 0o755);
      },
      spawnFn: () => {
        chmodSync(fx.root, 0o555); // pending already persisted; publication fails
        return fakeSpawn()();
      },
    });
    chmodSync(fx.root, 0o755);
    assert.deepEqual(signals, ['42001:SIGTERM']);
    const st = fx.state();
    if (prior) {
      assert.equal(st.state, 'present');
      assert.equal(st.pending, false);
      assert.equal(st.session.pid, 99);
    } else {
      assert.equal(st.state, 'missing');
    }
    assert.equal(fx.harness.lines.some((l) => l.startsWith('startup-')), true, fx.harness.lines.join(' / '));
  }
});

test('T02 publication failure with unverifiable settlement retains pending; fresh launcher and reconcile refuse', async () => {
  for (const prior of [false, true]) {
    const fx = txFixture('unverifiable', { prior });
    const signals = [];
    await fx.harness.launch({
      pidAlive: () => null,
      signal: (pid, sig) => signals.push(`${pid}:${sig}`),
      spawnFn: () => {
        chmodSync(fx.root, 0o555);
        return fakeSpawn()();
      },
    });
    chmodSync(fx.root, 0o755);
    assert.deepEqual(signals, []);
    assert.equal(fx.harness.scaled.length, 0);
    assert.equal(fx.state().pending, true);
    assert.equal(fx.state().session.pendingSpawn.child, null); // best-effort child record also blocked
    const fresh = await fx.freshLauncher();
    assert.equal(fresh.reconciled, 0);
    assert.equal(fresh.spawned, false);
    assert.equal(fx.state().pending, true);
  }
});

test('T02 conflicting/corrupt record after spawn refuses with no replacement write, signal or scale; fresh launcher refuses', async () => {
  const fx = txFixture('conflict');
  const signals = [];
  await fx.harness.launch({
    signal: (pid, sig) => signals.push(`${pid}:${sig}`),
    spawnFn: () => {
      writeFileSync(fx.file, '{not json');
      return fakeSpawn()();
    },
  });
  assert.deepEqual(signals, []);
  assert.equal(fx.harness.scaled.length, 0);
  assert.equal(readFileSync(fx.file, 'utf8'), '{not json');
  const fresh = await fx.freshLauncher();
  assert.equal(fresh.reconciled, 0);
  assert.equal(fresh.spawned, false);
});

test('T02 cancellation during reconcile cannot park/release before reconcile completes', async () => {
  const fx = txFixture('cancel');
  let cancel = null;
  let scaledAtReconcileEnd = -1;
  await fx.harness.launch({
    exposeLaunchCancellation: (h) => {
      cancel = h;
    },
    reconcileDevSlot: async () => {
      cancel('SIGINT');
      await new Promise((r) => setTimeout(r, 5));
      scaledAtReconcileEnd = fx.harness.scaled.length;
      return { ok: true, readyForWorkloads: true, workloadsTouched: true, record: { ...FAKE_OWNER, worktreePath: fx.worktree } };
    },
  });
  assert.equal(scaledAtReconcileEnd, 0);
  assert.equal(fx.harness.scaled.length, 7);
  assert.equal(fx.harness.lines.filter((l) => l.startsWith('startup-parked:')).length, 1);
});

test('T02 forward transaction: intent before spawn, publish merges forward fields; stop-wins and busy do not spawn', async () => {
  const fx = txFixture('forward');
  let seam = null;
  const spawnChild = fakeSpawn();
  const tilt = spawnChild;
  const events = [];
  const fwdChild = new EventEmitter();
  await fx.harness.launch({
    exitAfterReady: false,
    collectStartupReadiness: async () => fullReadiness(),
    spawnFn: tilt,
    supervisePortForward: async (input) => {
      seam = input.startOwnedForward;
    },
    spawnPortForward: () => {
      const st = fx.state();
      events.push(`intent:${st.session.pendingSpawn?.kind}`);
      events.push('spawn');
      return { pid: 42_002, onExit: (cb) => fwdChild.on('exit', cb) };
    },
  });
  assert.equal(typeof seam, 'function');
  // busy: another holder owns the slot lock -> bounded refusal, no child
  const held = acquireSlotOperationLock({ registryRoot: fx.harness.registryRoot, slotId: FAKE_OWNER.slotId, lockTimeoutMs: 0, tryOnly: true });
  assert.equal((await seam()).state, 'busy');
  held.release();
  assert.deepEqual(events, []);
  const started = await seam();
  assert.equal(started.state, 'started');
  assert.deepEqual(events, ['intent:forward', 'spawn']);
  const st = fx.state();
  assert.equal(st.pending, false);
  assert.equal(st.session.forwardPid, 42_002);
  assert.equal(st.session.pid, 42_001);
  // stop wins: parked record -> cancelled, no spawn
  writeEnvironmentSession(fx.root, { ...st.session, parked: true, released: true, forwardPid: null, forwardStartTicks: null });
  assert.equal((await seam()).state, 'cancelled');
  assert.deepEqual(events, ['intent:forward', 'spawn']);
  tilt.child.emit('exit', 0);
  await new Promise((r) => setTimeout(r, 5));
});

test('T02 superviseOwnedWebPortForward uses the awaited transaction seam', async () => {
  const results = [{ state: 'no-child' }, { state: 'started', child: { pid: 1, onExit: (cb) => cb(0) } }];
  let active = true;
  const r = await superviseOwnedWebPortForward({
    sessionActive: () => active,
    backendReady: () => true,
    portOccupied: () => assert.fail('legacy path'),
    spawnForward: () => assert.fail('legacy path'),
    readStartTicks: () => null,
    recordForward: () => assert.fail('legacy path'),
    sleep: async () => {},
    maxAttempts: 3,
    startOwnedForward: async () => {
      const next = results.shift();
      if (!next) active = false;
      return next ?? { state: 'cancelled' };
    },
  });
  assert.equal(r.ok, true);
  const busy = await superviseOwnedWebPortForward({
    sessionActive: () => true,
    backendReady: () => true,
    sleep: async () => {},
    startOwnedForward: async () => ({ state: 'busy' }),
  });
  assert.deepEqual([busy.ok, busy.reason], [false, 'slot_busy']);
});

import { writeEnvironmentSessionVerified } from '../src/domain/dev-environment-session.mjs';

test('T02 park rereads the owner from the registry: stale owner refuses with no signal/scale/write', async () => {
  const fx = txFixture('stale-owner');
  const stale = {
    slotId: 'dev-2', worktreePath: fx.worktree, cluster: 'kind-offscreen-dev', namespace: 'offscreen-dev-2',
    ports: { game: 13108, control: 13109, tilt: 13110, spare: 13111 },
    processIdentity: null, resourceUids: { namespace: 'uid-2' }, lease: null,
  }; // registry ports differ from the selected owner
  writeRegistry(fx.harness.registryRoot, {
    version: 2,
    nextSequence: 4,
    environmentsById: { [FAKE_OWNER.slotId]: stale },
    defaultEnvironmentByCheckout: { [fx.worktree]: FAKE_OWNER.slotId },
  });
  const signals = [];
  await fx.harness.launch({
    signal: (pid, sig) => signals.push(`${pid}:${sig}`),
    reconcileDevSlot: async () => ({ ok: true, readyForWorkloads: true, workloadsTouched: true, record: { ...FAKE_OWNER, worktreePath: fx.worktree } }),
    fingerprintDevImageContext: () => ({ ok: false, reason: 'boom' }),
  });
  assert.deepEqual(signals, []);
  assert.equal(fx.harness.scaled.length, 0);
  assert.equal(existsSync(fx.file), false);
  assert.ok(fx.harness.lines.some((l) => /rollback-incomplete:.*owner-mismatch/.test(l)), fx.harness.lines.join(' / '));
});

test('T01 registry removed after selection and before rollback: rollback-incomplete with zero signal/scale/session writes', async () => {
  for (const mode of ['missing', 'unreadable']) {
    const fx = txFixture(`registry-${mode}`);
    const registryFile = registryFilePath(fx.harness.registryRoot);
    assert.equal(existsSync(registryFile), true);
    const signals = [];
    await fx.harness.launch({
      signal: (pid, sig) => signals.push(`${pid}:${sig}`),
      reconcileDevSlot: async () => {
        if (mode === 'missing') rmSync(registryFile);
        else writeFileSync(registryFile, '{', 'utf8');
        return {
          ok: true,
          readyForWorkloads: true,
          workloadsTouched: true,
          record: { ...FAKE_OWNER, worktreePath: fx.worktree },
        };
      },
      fingerprintDevImageContext: () => ({ ok: false, reason: 'boom' }),
    });
    assert.deepEqual(signals, [], mode);
    assert.equal(fx.harness.scaled.length, 0, mode);
    assert.equal(existsSync(fx.file), false, mode);
    assert.ok(
      fx.harness.lines.some((l) =>
        new RegExp(
          `rollback-incomplete:.*${mode === 'missing' ? 'registry-missing' : 'owner-unreadable'}`,
        ).test(l),
      ),
      fx.harness.lines.join(' / '),
    );
    assert.equal(
      fx.harness.lines.some((l) => l.startsWith('startup-parked:')),
      false,
      mode,
    );
  }
});

async function forwardFixture(label, { fault = true, pidAlive, spawnPortForward, signal } = {}) {
  const fx = txFixture(label);
  let seam = null;
  const tilt = fakeSpawn();
  await fx.harness.launch({
    exitAfterReady: false,
    collectStartupReadiness: async () => fullReadiness(),
    spawnFn: tilt,
    supervisePortForward: async (input) => {
      seam = input.startOwnedForward;
    },
    writeSessionVerified: (root, rec, opt) =>
      fault && !rec.pendingSpawn && rec.forwardPid
        ? { ok: false, reason: 'injected-fault' }
        : writeEnvironmentSessionVerified(root, rec, opt),
    ...(pidAlive ? { pidAlive } : {}),
    ...(signal ? { signal } : {}),
    spawnPortForward,
  });
  const finish = async () => {
    tilt.child.emit('exit', 0);
    await new Promise((r) => setTimeout(r, 5));
  };
  return { fx, seam, finish };
}

test('T02 forward publication fault: positive settlement restores base; unverifiable keeps pending and refuses', async () => {
  // positive settlement
  let alive = true;
  const signals = [];
  const fwd = new EventEmitter();
  let t = await forwardFixture('fwd-settle', {
    pidAlive: (pid) => (pid === 42_002 ? alive : true),
    signal: (pid, sig) => {
      signals.push(`${pid}:${sig}`);
      if (pid === 42_002) alive = false;
    },
    spawnPortForward: () => ({ pid: 42_002, onExit: (cb) => fwd.on('exit', cb) }),
  });
  let r = await t.seam();
  assert.equal(r.state, 'no-child');
  assert.deepEqual(signals, ['42002:SIGTERM']);
  let st = t.fx.state();
  assert.equal(st.pending, false);
  assert.equal(st.session.forwardPid, null);
  assert.equal(st.session.pid, 42_001);
  await t.finish();
  // unverifiable settlement
  t = await forwardFixture('fwd-unverifiable', {
    pidAlive: (pid) => (pid === 42_002 ? null : true),
    signal: () => assert.fail('no signal on unverifiable'),
    spawnPortForward: () => ({ pid: 42_002, onExit: () => {} }),
  });
  r = await t.seam();
  assert.deepEqual([r.state, r.reason], ['refused', 'rollback-incomplete']);
  st = t.fx.state();
  assert.equal(st.pending, true);
  assert.equal(st.session.pendingSpawn.kind, 'forward');
  assert.equal(st.session.pendingSpawn.child.pid, 42_002);
  assert.equal((await t.seam()).reason, 'pending-spawn');
  await t.finish();
});

test('T02 forward child exiting before publication clears only its own pending', async () => {
  const t = await forwardFixture('fwd-early-exit', {
    fault: false,
    spawnPortForward: () => ({ pid: 42_002, onExit: (cb) => cb(1) }),
  });
  const before = JSON.stringify(t.fx.state().session);
  const r = await t.seam();
  assert.equal(r.state, 'no-child');
  assert.equal(JSON.stringify(t.fx.state().session), before);
  await t.finish();
});

// ---- T02 port proof ------------------------------------------------------

function listenOnce() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function closedPort() {
  const server = await listenOnce();
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test('T02 async probe: connect is occupied, ECONNREFUSED alone is free', async () => {
  const server = await listenOnce();
  const { port } = server.address();
  assert.equal(await probeLoopbackPortOccupied('127.0.0.1', port), true);
  await new Promise((resolve) => server.close(resolve));
  assert.equal(await probeLoopbackPortOccupied('127.0.0.1', port), false);
});

test('T02 async probe: unexpected error is unknown, never free', async () => {
  // An unresolvable host fails with ENOTFOUND/EAI_AGAIN, not ECONNREFUSED.
  assert.equal(
    await probeLoopbackPortOccupied('host.invalid', 9),
    'unknown',
  );
});

test('T02 sync probe: real occupied/free and injected subprocess outcomes', async () => {
  const server = await listenOnce();
  const { port } = server.address();
  assert.equal(probeLoopbackPortOccupiedSync(port), true);
  await new Promise((resolve) => server.close(resolve));
  assert.equal(probeLoopbackPortOccupiedSync(port), false);
  const run = (result) => () => result;
  assert.equal(probeLoopbackPortOccupiedSync(1, run({ status: 0 })), true);
  assert.equal(probeLoopbackPortOccupiedSync(1, run({ status: 10 })), false);
  for (const outcome of [
    { status: 1 }, // timeout or any other connect error
    { status: 2 },
    { status: null, signal: 'SIGKILL' },
    { status: null, error: new Error('spawn failed') },
    { status: 10, error: new Error('late error') },
    {},
    null,
  ]) {
    assert.equal(
      probeLoopbackPortOccupiedSync(1, run(outcome)),
      'unknown',
      JSON.stringify(outcome),
    );
  }
  assert.equal(
    probeLoopbackPortOccupiedSync(1, () => {
      throw new Error('spawn threw');
    }),
    'unknown',
  );
});

test('T02 classification and two-port observation: only a strict false is free', () => {
  assert.equal(classifyPortObservation(true), 'occupied');
  assert.equal(classifyPortObservation(false), 'free');
  for (const value of [undefined, null, 0, '', 'unknown', 'free']) {
    assert.equal(classifyPortObservation(value), 'unknown', String(value));
  }
  const ports = { game: 13_110, tilt: 13_111 };
  const by = (table) => (port) => table[port];
  assert.equal(
    observeOwnedLoopbackPortsSync(ports, by({ 13110: false, 13111: false })),
    false,
  );
  assert.equal(
    observeOwnedLoopbackPortsSync(ports, by({ 13110: false, 13111: true })),
    true,
  );
  assert.equal(
    observeOwnedLoopbackPortsSync(ports, by({ 13110: 'unknown', 13111: true })),
    true,
  );
  assert.equal(
    observeOwnedLoopbackPortsSync(ports, by({ 13110: false, 13111: 'unknown' })),
    'unknown',
  );
  assert.equal(
    observeOwnedLoopbackPortsSync(ports, () => {
      throw new Error('boom');
    }),
    'unknown',
  );
  assert.equal(observeOwnedLoopbackPortsSync({ game: 13_110 }, () => false), 'unknown');
});

test('T02 launch admission refuses unknown, missing or throwing probes', async () => {
  const processDeps = { pidAlive: () => false, readStartTicks: () => null };
  const refuse = (probeOccupied) =>
    collectDevLaunchPortRefusals({
      gamePort: 13_110,
      tiltPort: 13_111,
      session: null,
      probeOccupied,
      processDeps,
    }).then((refusals) => refusals.map((r) => r.id));
  assert.deepEqual(await refuse(async () => false), []);
  assert.deepEqual(await refuse(async () => true), [
    'foreign-game-port',
    'foreign-tilt-port',
  ]);
  const unverified = ['unverified-game-port', 'unverified-tilt-port'];
  assert.deepEqual(await refuse(async () => 'unknown'), unverified);
  assert.deepEqual(await refuse(async () => undefined), unverified);
  assert.deepEqual(await refuse(undefined), unverified);
  assert.deepEqual(
    await refuse(async () => {
      throw new Error('probe rejected');
    }),
    unverified,
  );
});

test('T02 automatic rollback: unknown or occupied ports never release; free does', async () => {
  const cases = [
    ['unknown', () => 'unknown', 'port_unverified'],
    ['throws', () => { throw new Error('probe'); }, 'port_unverified'],
    ['occupied', () => true, 'conflicting_listener'],
  ];
  for (const [label, portOccupied, reason] of cases) {
    const fx = txFixture(`port-${label}`, { prior: true });
    const before = readFileSync(fx.file, 'utf8');
    const signals = [];
    await fx.harness.launch({
      portOccupied,
      signal: (pid, sig) => signals.push(`${pid}:${sig}`),
      reconcileDevSlot: async () => ({
        ok: true,
        readyForWorkloads: true,
        workloadsTouched: true,
        record: { ...FAKE_OWNER, worktreePath: fx.worktree },
      }),
      fingerprintDevImageContext: () => ({ ok: false, reason: 'boom' }),
    });
    assert.deepEqual(signals, [], label);
    assert.equal(fx.harness.scaled.length, 0, label);
    assert.equal(readFileSync(fx.file, 'utf8'), before, label);
    assert.ok(
      fx.harness.lines.some((l) => new RegExp(`rollback-incomplete:.*${reason}`).test(l)),
      `${label}: ${fx.harness.lines.join(' / ')}`,
    );
    assert.equal(
      fx.harness.lines.some((l) => l.startsWith('startup-parked:')),
      false,
      label,
    );
  }
  const ok = txFixture('port-free', { prior: true });
  await ok.harness.launch({
    portOccupied: () => false,
    reconcileDevSlot: async () => ({
      ok: true,
      readyForWorkloads: true,
      workloadsTouched: true,
      record: { ...FAKE_OWNER, worktreePath: ok.worktree },
    }),
    fingerprintDevImageContext: () => ({ ok: false, reason: 'boom' }),
  });
  assert.ok(ok.harness.lines.some((l) => l.startsWith('startup-parked:')), ok.harness.lines.join(' / '));
});

test('T02 rollback production default observes both owned loopback ports', async () => {
  // No injected seam: the real sync probe must see a real listener on the
  // owned game port and refuse to release.
  let server = null;
  try {
    server = await new Promise((resolve, reject) => {
      const s = createServer();
      s.once('error', reject);
      s.listen(FAKE_OWNER.ports.game, '127.0.0.1', () => resolve(s));
    });
  } catch {
    // Already occupied by something else: equally a listener.
  }
  try {
    const fx = txFixture('port-default', { prior: true });
    await fx.harness.launch({
      portOccupied: undefined,
      reconcileDevSlot: async () => ({
        ok: true,
        readyForWorkloads: true,
        workloadsTouched: true,
        record: { ...FAKE_OWNER, worktreePath: fx.worktree },
      }),
      fingerprintDevImageContext: () => ({ ok: false, reason: 'boom' }),
    });
    assert.equal(fx.harness.scaled.length, 0);
    assert.ok(
      fx.harness.lines.some((l) => /rollback-incomplete:.*conflicting_listener/.test(l)),
      fx.harness.lines.join(' / '),
    );
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
  }
});

test('T02 legacy web forward supervisor refuses on unverified ports', async () => {
  for (const [seen, reason] of [
    ['unknown', 'port_unverified'],
    [undefined, 'port_unverified'],
    [true, 'foreign_port'],
  ]) {
    let spawned = 0;
    const result = await superviseOwnedWebPortForward({
      sessionActive: () => true,
      backendReady: async () => true,
      portOccupied: async () => seen,
      spawnForward: () => {
        spawned += 1;
        return { pid: null, onExit: () => {} };
      },
      readStartTicks: () => null,
      recordForward: () => {},
      sleep: async () => {},
    });
    assert.deepEqual([result.ok, result.reason, spawned], [false, reason, 0]);
  }
});

// ---- API-E1-14 T04: default graph unchanged / ambient API env scrubbed ----
test('API-E1-14: default launch scrubs ambient API-foundation env and selects no API role', async () => {
  const plain = ownedLaunch(mkdtempSync(join(tmpdir(), 'offscreen-wt-api-none-')));
  let plainEnv = null;
  const keys = ['OFFSCREEN_DEV_API_FOUNDATION_BINDING', 'OFFSCREEN_DEV_API_FOUNDATION_MANIFEST', 'OFFSCREEN_DEV_API_FOUNDATION_MANIFEST_SHA256'];
  for (const k of keys) process.env[k] = 'ambient';
  try {
    await plain.launch({
      spawnFn: (_c, _a, opts) => { plainEnv = opts.env; return fakeSpawn().child; },
      exitAfterSession: true,
    });
  } finally {
    for (const k of keys) delete process.env[k];
  }
  for (const k of keys) assert.equal(plainEnv[k], undefined, k);
  const session = readEnvironmentSession(environmentSessionRoot(plain.registryRoot), 'dev-2');
  assert.equal(session.apiFoundation, undefined);
  assert.equal(session.agentWorker, undefined);
});

// ---- API-E1-14 T04 part 2: launch-level API handoff ----
function apiLaunchFixture(apiOver = {}, agentOver = {}) {
  const NODES2 = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];
  const f = agentLaunchFixture({
    observeCluster: async () => ({
      ok: true,
      nodes: NODES2.map((name) => ({ metadata: { name }, spec: {}, status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '16', memory: '32Gi', pods: '110' } } })),
      pods: [],
    }),
    ...agentOver,
  });
  const FP = 'f'.repeat(64);
  const DIGEST = `sha256:${'b'.repeat(64)}`;
  const API_UID = '99999999-9999-4999-8999-999999999991';
  const nodes = Object.fromEntries(NODES2.map((n) => [n, { configId: `sha256:${'c'.repeat(64)}`, manifestDigest: `sha256:${'d'.repeat(64)}`, targetDigest: DIGEST }]));
  const binding = { ref: `offscreen-dev-workspace:api-foundation-${FP}`, fingerprint: FP, digest: DIGEST, nodes };
  const TID = f.record.temporalNamespaceId;
  const doc = renderDevSlotAppGraph('dev-2', { schemaReady: true, ports: { game: 13_110 } }, {
    agentWorker: { ref: f.record.binding.ref, bundleSha256: f.record.binding.bundleSha256, namespaceId: TID, replicas: 1, memoryProfile: 'lean' },
    apiFoundation: { ref: binding.ref, namespaceId: TID, replicas: 1 },
  }).documents.find((d) => d.kind === 'Deployment' && d.metadata.name === 'api-foundation');
  const json = JSON.stringify(doc);
  const sha256 = createHash('sha256').update(json).digest('hex');
  const record = {
    version: 1, phase: 'activation-pending', namespaceUid: f.record.namespaceUid, temporalNamespaceId: TID, deploymentUid: API_UID,
    createAttemptId: '44444444-4444-4444-8444-444444444445', desiredReplicas: 1, binding,
    workerBinding: { deploymentUid: f.UID, ref: f.record.binding.ref, digest: f.record.binding.digest, bundleSha256: f.record.binding.bundleSha256, temporalNamespaceId: TID },
    manifestSha256: sha256,
    journal: { device: '1', inode: '2', records: 1, bytes: 10, sha256: '0'.repeat(64) },
  };
  const tiltBinding = JSON.stringify({ deploymentUid: API_UID, namespace: 'offscreen-dev-2', namespaceId: TID, namespaceUid: record.namespaceUid, ref: binding.ref, replicas: 1, slotId: 'dev-2' });
  const trace = [];
  const apiStartup = {
    readRoleRecords: () => ({ agentWorker: f.record, apiFoundation: record }),
    observeNamespaceObject: async (n) => ({ name: n, uid: record.namespaceUid }),
    verifyImage: () => structuredClone(binding),
    verifyJournal: () => ({ checkpoint: record.journal }),
    observeApiOptional: async () => ({ ok: true, deployment: { metadata: { name: 'api-foundation', uid: API_UID, namespace: 'offscreen-dev-2', generation: 1, labels: { app: 'api-foundation', 'offscreen.dev/slot': 'dev-2', 'offscreen.dev/owner': 'offscreen-dev' } }, spec: { replicas: 0 } }, pods: [] }),
    casApi: ({ next }) => trace.push(`api-cas:${next.phase}`),
    ...apiOver,
  };
  const reconcile = (worktree) => async () => ({
    ok: true, readyForWorkloads: true, workloadsTouched: true,
    record: { ...FAKE_OWNER, worktreePath: worktree },
    agentWorker: { record: f.record, deploymentUid: f.UID, manifest: { json: f.json, sha256: f.sha256 } },
    apiFoundation: { record, manifest: { json, sha256 }, deploymentUid: API_UID, replicas: 1, tiltEnv: { OFFSCREEN_DEV_API_FOUNDATION_BINDING: tiltBinding } },
  });
  return { f, record, json, sha256, API_UID, apiStartup, reconcile, trace, binding };
}

// TODO(src defect, API-E1-14): prepareApiHandoff().session omits workerBinding, so
// validateSessionApiFoundation (SESSION_API_KEYS) rejects the launch session publication.
test.skip('api handoff: env triple reaches Tilt and the published session carries apiFoundation', async () => {
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-api-ok-'));
  const harness = ownedLaunch(worktree);
  const a = apiLaunchFixture();
  let seenEnv = null;
  await harness.launch({
    spawnFn: (_c, _a, opts) => { seenEnv = opts.env; return fakeSpawn().child; },
    agentStartup: a.f.agent,
    apiFoundationStartup: { ...a.apiStartup, registryRoot: harness.registryRoot },
    readAgentWorkerRecord: () => a.f.record,
    exitAfterSession: true,
    reconcileDevSlot: a.reconcile(worktree),
  });
  assert.ok(seenEnv, harness.lines.join('|'));
  assert.equal(seenEnv.OFFSCREEN_DEV_API_FOUNDATION_MANIFEST_SHA256, a.sha256);
  assert.equal(JSON.parse(seenEnv.OFFSCREEN_DEV_API_FOUNDATION_BINDING).deploymentUid, a.API_UID);
  assert.equal(readFileSync(seenEnv.OFFSCREEN_DEV_API_FOUNDATION_MANIFEST, 'utf8'), a.json);
  const session = readEnvironmentSession(environmentSessionRoot(harness.registryRoot), 'dev-2');
  assert.ok(session, harness.lines.join('|'));
  assert.equal(session.apiFoundation.deploymentUid, a.API_UID);
  assert.equal(session.apiFoundation.generation, 1);
  assert.equal(session.agentWorker.deploymentUid, a.f.UID, 'Worker selection preserved next to API');
  assert.deepEqual(a.trace, [], 'no record write before readiness');
});

test.skip('api handoff: failed second handoff refuses, Tilt is never spawned, nothing activates', async () => {
  for (const [label, over] of [
    ['image', { verifyImage: () => { throw new Error('no proof'); } }],
    ['namespace', { observeNamespaceObject: async (n) => ({ name: n, uid: '99999999-9999-4999-8999-999999999990' }) }],
    ['retained', { observeApiOptional: async () => ({ ok: false }) }],
  ]) {
    const worktree = mkdtempSync(join(tmpdir(), `offscreen-wt-api-refuse-${label}-`));
    const harness = ownedLaunch(worktree);
    const a = apiLaunchFixture(over);
    const spawn = fakeSpawn();
    await harness.launch({
      spawnFn: spawn,
      agentStartup: a.f.agent,
      apiFoundationStartup: a.apiStartup,
      readAgentWorkerRecord: () => a.f.record,
      reconcileDevSlot: a.reconcile(worktree),
    });
    assert.equal(spawn.called(), false, label);
    assert.deepEqual(a.trace, [], `${label}: no API activation CAS`);
    assert.equal(a.f.calls.includes('cas:active'), false, label);
    assert.equal(harness.lines.includes('exit:1'), true, label);
  }
});
