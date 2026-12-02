import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  assertSessionAgentWorkerMatchesRecord,
  environmentSessionRoot,
  ownedEnvironmentSessionPid,
  parseDevCliArgs,
  readEnvironmentSession,
  resolveDevEnvironmentSelection,
  writeEnvironmentSession,
} from '../src/domain/dev-environment-session.mjs';
import {
  buildTiltLaunchInput,
  formatAttachedEnvironmentLine,
  runDevAgentCommandCli,
  runDevAttachCli,
  runDevReserveCli,
} from '../src/cli/dev-tilt.mjs';
import {
  formatDevOperatorSummaryLine,
  maybeAnnounce,
  resolveDevOperatorNextAction,
  runDevTiltLaunch,
} from '../src/application/dev-lifecycle.mjs';
import {
  attachUnattachedEnvironment,
  reserveUnattachedEnvironment,
} from '../src/domain/dev-worktree-allocator.mjs';
import {
  readRegistryJson,
  writeRegistry,
} from '../src/domain/dev-worktree-registry.mjs';

const dead = {
  pidAlive: () => false,
  readStartTicks: () => null,
};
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
      game: 23000 + n,
      control: 24000 + n,
      tilt: 25000 + n,
      spare: 26000 + n,
    },
    processIdentity: null,
    resourceUids: { namespace: `uid-${slot}` },
    lease: null,
  };
}

function emptyV2(root) {
  writeRegistry(root, {
    version: 2,
    nextSequence: 1,
    environmentsById: {},
    defaultEnvironmentByCheckout: {},
  });
}

function isolatedRegistryRoot(prefix) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const registryRoot = join(root, 'registry');
  mkdirSync(registryRoot, { recursive: true });
  return { root, registryRoot };
}

test('default start, status and stop stay on one allocated id', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-v2-cli-'));
  const root = mkdtempSync(join(tmpdir(), 'offscreen-v2-reg-'));
  emptyV2(root);
  let calls = 0;
  const allocate = (path, _registry, options) => {
    calls += 1;
    assert.equal(options?.setAsDefault, true);
    const record = owner('dev-1', path);
    const snapshot = readRegistryJson(root);
    snapshot.environmentsById['dev-1'] = record;
    snapshot.defaultEnvironmentByCheckout[path] = 'dev-1';
    snapshot.nextSequence = 2;
    writeRegistry(root, snapshot);
    return record;
  };
  const started = resolveDevEnvironmentSelection({
    command: 'up',
    instance: null,
    worktree: checkout,
    registryRoot: root,
    allocate,
  });
  const again = resolveDevEnvironmentSelection({
    command: 'up',
    instance: null,
    worktree: checkout,
    registryRoot: root,
    allocate,
  });
  const status = resolveDevEnvironmentSelection({
    command: 'status',
    instance: null,
    worktree: checkout,
    registryRoot: root,
    allocate,
  });
  const stop = resolveDevEnvironmentSelection({
    command: 'stop',
    instance: null,
    worktree: checkout,
    registryRoot: root,
    allocate,
  });
  assert.equal(calls, 1);
  assert.equal(started.allocatedDefault, true);
  assert.equal(started.record.slotId, 'dev-1');
  assert.equal(again.record.slotId, 'dev-1');
  assert.equal(again.allocatedDefault, undefined);
  assert.equal(status.record.slotId, 'dev-1');
  assert.equal(stop.record.slotId, 'dev-1');
  assert.equal(
    readRegistryJson(root).defaultEnvironmentByCheckout[checkout],
    'dev-1',
  );
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('dev:new launches the new id and keeps the existing default', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-v2-new-'));
  const root = mkdtempSync(join(tmpdir(), 'offscreen-v2-reg-'));
  const first = owner('dev-1', checkout);
  writeRegistry(root, {
    version: 2,
    nextSequence: 2,
    environmentsById: { 'dev-1': first },
    defaultEnvironmentByCheckout: { [checkout]: 'dev-1' },
  });
  const created = resolveDevEnvironmentSelection({
    command: 'new',
    instance: null,
    worktree: checkout,
    registryRoot: root,
    allocate: (path) => {
      const record = owner('dev-2', path);
      const snapshot = readRegistryJson(root);
      snapshot.environmentsById['dev-2'] = record;
      snapshot.nextSequence = 3;
      writeRegistry(root, snapshot);
      return record;
    },
  });
  assert.equal(created.action, 'up');
  assert.equal(created.record.slotId, 'dev-2');
  assert.equal(created.allocatedNew, true);
  assert.equal(
    readRegistryJson(root).defaultEnvironmentByCheckout[checkout],
    'dev-1',
  );
  const explicit = resolveDevEnvironmentSelection({
    command: 'up',
    instance: 'dev-2',
    worktree: checkout,
    registryRoot: root,
    processDeps: dead,
  });
  assert.equal(explicit.record.slotId, 'dev-2');
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('signal cleanup uses the selected environment and ignores a stale pid', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-v2-signal-'));
  const other = mkdtempSync(join(tmpdir(), 'offscreen-v2-other-'));
  const root = mkdtempSync(join(tmpdir(), 'offscreen-v2-reg-'));
  const selected = owner('dev-2', checkout);
  const foreign = {
    ...owner('dev-1', other),
    lease: { pid: 201268, startTimeJiffies: 1684727 },
  };
  writeRegistry(root, {
    version: 2,
    nextSequence: 3,
    environmentsById: { 'dev-1': foreign, 'dev-2': selected },
    defaultEnvironmentByCheckout: { [checkout]: 'dev-2', [other]: 'dev-1' },
  });
  const sessions = environmentSessionRoot(root);
  writeEnvironmentSession(sessions, {
    slotId: 'dev-2',
    pid: 42,
    processStartTicks: '100',
    namespace: selected.namespace,
    checkoutPath: checkout,
    gamePort: selected.ports.game,
    tiltPort: selected.ports.tilt,
  });
  writeEnvironmentSession(sessions, {
    slotId: 'dev-1',
    pid: 201268,
    processStartTicks: '1684727',
    namespace: foreign.namespace,
    checkoutPath: other,
    gamePort: foreign.ports.game,
    tiltPort: foreign.ports.tilt,
  });
  assert.equal(ownedEnvironmentSessionPid(root, selected, alive), 42);
  assert.equal(ownedEnvironmentSessionPid(root, foreign, dead), null);
  assert.throws(() =>
    resolveDevEnvironmentSelection({
      command: 'status',
      instance: 'dev-9',
      worktree: checkout,
      registryRoot: root,
      processDeps: dead,
    }),
  );
  assert.throws(() =>
    resolveDevEnvironmentSelection({
      command: 'up',
      instance: 'dev-1',
      worktree: checkout,
      registryRoot: root,
      processDeps: alive,
    }),
  );
  assert.throws(() =>
    resolveDevEnvironmentSelection({
      command: 'status',
      instance: 'dev-1',
      worktree: checkout,
      registryRoot: root,
      processDeps: dead,
    }),
  );
  const stale = resolveDevEnvironmentSelection({
    command: 'status',
    instance: 'dev-1',
    worktree: other,
    registryRoot: root,
    processDeps: dead,
  });
  assert.equal(stale.record.lease.pid, 201268);
  assert.equal(
    readRegistryJson(root).environmentsById['dev-1'].lease.pid,
    201268,
  );
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
  rmSync(other, { recursive: true, force: true });
});

test('reserve and attach CLI stay registry-only with bounded output', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-v2-reserve-'));
  const { root, registryRoot } = isolatedRegistryRoot(
    'offscreen-v2-reserve-reg-',
  );
  emptyV2(registryRoot);
  /** @type {string[]} */
  const lines = [];
  let exitCode = -1;
  const allocatorDeps = {
    canonicalizePath: (path) => path,
    isPortAvailable: () => true,
  };
  runDevReserveCli({
    registryRoot,
    reserveDeps: allocatorDeps,
    log: (line) => lines.push(line),
    exit: (code) => {
      exitCode = code;
    },
  });
  assert.equal(exitCode, 0);
  assert.match(lines[0] ?? '', /RESERVED \/ UNATTACHED \/ UNPROVISIONED/);
  const reserved = Object.values(
    readRegistryJson(registryRoot).environmentsById,
  )[0];
  assert.equal(reserved.worktreePath, null);
  lines.length = 0;
  exitCode = -1;
  runDevAttachCli(reserved.slotId, {
    worktree: checkout,
    registryRoot,
    attachDeps: allocatorDeps,
    log: (line) => lines.push(line),
    exit: (code) => {
      exitCode = code;
    },
  });
  assert.equal(exitCode, 0);
  assert.equal(
    lines[0],
    formatAttachedEnvironmentLine({ slotId: reserved.slotId }),
  );
  const snapshot = readRegistryJson(registryRoot);
  assert.equal(
    snapshot.environmentsById[reserved.slotId].worktreePath,
    checkout,
  );
  assert.equal(
    snapshot.defaultEnvironmentByCheckout[checkout],
    reserved.slotId,
  );
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

test('failed attach leaves registry byte-equivalent', () => {
  const checkoutA = mkdtempSync(join(tmpdir(), 'offscreen-v2-attach-a-'));
  const checkoutB = mkdtempSync(join(tmpdir(), 'offscreen-v2-attach-b-'));
  const { root, registryRoot } = isolatedRegistryRoot(
    'offscreen-v2-attach-reg-',
  );
  emptyV2(registryRoot);
  const allocatorDeps = {
    canonicalizePath: (path) => path,
    isPortAvailable: () => true,
  };
  const reserved = reserveUnattachedEnvironment(registryRoot, allocatorDeps);
  attachUnattachedEnvironment(
    checkoutA,
    registryRoot,
    reserved.slotId,
    allocatorDeps,
  );
  const before = readFileSync(join(registryRoot, 'owners.json'), 'utf8');
  let exitCode = 0;
  runDevAttachCli(reserved.slotId, {
    worktree: checkoutB,
    registryRoot,
    attachDeps: allocatorDeps,
    log: () => {},
    exit: (code) => {
      exitCode = code;
    },
  });
  assert.equal(exitCode, 1);
  assert.equal(readFileSync(join(registryRoot, 'owners.json'), 'utf8'), before);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkoutA, { recursive: true, force: true });
  rmSync(checkoutB, { recursive: true, force: true });
});

test('injected launch refusal restores process signal listener counts', async () => {
  const beforeSigint = process.listenerCount('SIGINT');
  const beforeSigterm = process.listenerCount('SIGTERM');
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-v2-launch-refuse-'));
  const registryRoot = join(
    mkdtempSync(join(tmpdir(), 'offscreen-v2-launch-reg-')),
    'registry',
  );
  mkdirSync(registryRoot, { recursive: true });
  /** @type {import('node:child_process').ChildProcess} */
  const child = new EventEmitter();
  // @ts-expect-error test stub
  child.pid = 42_001;
  await runDevTiltLaunch({
    worktree,
    registryRoot,
    fingerprintDevImageContext: () => ({
      ok: true,
      fingerprint: 'ab'.repeat(32),
    }),
    owner: owner('dev-2', worktree),
    allocateDevWorktreeOwner: () => owner('dev-2', worktree),
    collectDefaultProbes: async () => ({}),
    runStackPreflight: () => ({ ok: true, refusals: [] }),
    commandOnPath: () => true,
    probeLoopbackPortOccupied: async () => false,
    spawnFn: () => child,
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

test('operator summary maps refusal ids to busy-retry, stop, or missing-platform', () => {
  assert.equal(
    resolveDevOperatorNextAction('slot-operation-busy'),
    'busy-retry',
  );
  assert.equal(resolveDevOperatorNextAction('session-active'), 'stop');
  assert.equal(
    resolveDevOperatorNextAction('missing-tilt'),
    'missing-platform',
  );
  assert.equal(
    resolveDevOperatorNextAction('slot-shared-core'),
    'missing-platform',
  );
  assert.equal(
    formatDevOperatorSummaryLine({
      slotId: 'dev-2',
      phase: 'reconcile',
      nextAction: 'missing-platform',
    }),
    'slot dev-2 phase=reconcile next=missing-platform',
  );
});

test('ready announcement prints selected slot once before loopback urls', () => {
  const lines = maybeAnnounce(
    {
      urls: {
        game: 'http://127.0.0.1:3000/',
        control: 'http://127.0.0.1:3000/control',
        tilt: 'http://127.0.0.1:10350/',
      },
    },
    'dev-3',
  );
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'slot dev-3 phase=ready');
  assert.ok(lines.slice(1).every((line) => line.includes('127.0.0.1')));
});

test('bare status never reserves or attaches', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'offscreen-v2-status-ro-'));
  const root = mkdtempSync(join(tmpdir(), 'offscreen-v2-status-reg-'));
  emptyV2(root);
  const before = readFileSync(join(root, 'owners.json'), 'utf8');
  assert.throws(
    () =>
      resolveDevEnvironmentSelection({
        command: 'status',
        instance: null,
        worktree: checkout,
        registryRoot: root,
        allocate: () => {
          throw new Error('status must not allocate');
        },
      }),
    (error) => error.id === 'missing-default',
  );
  assert.equal(readFileSync(join(root, 'owners.json'), 'utf8'), before);
  rmSync(root, { recursive: true, force: true });
  rmSync(checkout, { recursive: true, force: true });
});

const A = ['node', 'dev-tilt.mjs'];
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const FPR = 'a'.repeat(64);
const DG = `sha256:${'b'.repeat(64)}`;
const CFG = `sha256:${'c'.repeat(64)}`;
const nodeIds = { configId: CFG, manifestDigest: `sha256:${'d'.repeat(64)}`, targetDigest: DG };
function agentBinding() {
  return {
    ref: `offscreen-dev-workspace:agent-${FPR}`,
    fingerprint: FPR,
    digest: DG,
    bundleSha256: 'e'.repeat(64),
    nodes: { 'offscreen-dev-control-plane': nodeIds, 'offscreen-dev-worker': nodeIds },
  };
}
function agentRecord(phase = 'active', overrides = {}) {
  return {
    version: 1,
    namespaceUid: U1,
    temporalNamespaceId: U2,
    deploymentUid: '33333333-3333-4333-8333-333333333333',
    createAttemptId: '44444444-4444-4444-8444-444444444444',
    phase,
    binding: agentBinding(),
    desiredReplicas: 1,
    memoryProfile: 'lean',
    manifestSha256: 'f'.repeat(64),
    ...overrides,
  };
}
function refusalId(id) {
  return (error) => error.id === id;
}

test('agent-worker opt-in parses only for up/new with exact values', () => {
  assert.deepEqual(parseDevCliArgs([...A]), { command: 'up', instance: null });
  const lean = parseDevCliArgs([...A, '--agent-worker']);
  assert.deepEqual(lean.agentWorker, {
    enabled: true,
    replicas: 1,
    memoryProfile: 'lean',
    replicasExplicit: false,
    memoryExplicit: false,
  });
  const full = parseDevCliArgs([
    ...A, 'new', '--agent-worker', '--agent-worker-replicas', '2', '--agent-worker-memory', 'fallback',
  ]);
  assert.equal(full.command, 'new');
  assert.equal(full.agentWorker.replicas, 2);
  assert.equal(full.agentWorker.memoryProfile, 'fallback');
  assert.equal(
    parseDevCliArgs([...A, '--instance', 'dev-1', '--agent-worker']).instance,
    'dev-1',
  );
});

test('agent-worker parser refuses wrong commands, options, duplicates', () => {
  const bad = (argv, id = 'invalid-arguments') =>
    assert.throws(() => parseDevCliArgs([...A, ...argv]), refusalId(id), argv.join(' '));
  for (const command of ['status', 'stop', 'attach', 'reserve']) {
    const extra = command === 'attach' ? ['--instance', 'dev-1'] : [];
    bad([command, ...extra, '--agent-worker']);
    bad([command, ...extra, '--agent-worker-replicas', '2']);
    bad([command, ...extra, '--agent-worker-memory', 'fallback']);
  }
  bad(['--agent-worker-replicas', '2']);
  bad(['--agent-worker-memory', 'fallback']);
  bad(['--agent-worker', '--agent-worker-replicas', '3']);
  bad(['--agent-worker', '--agent-worker-replicas', '1']);
  bad(['--agent-worker', '--agent-worker-replicas']);
  bad(['--agent-worker', '--agent-worker-memory', 'lean']);
  bad(['--agent-worker', '--agent-worker-memory', 'huge']);
  bad(['--agent-worker', '--agent-worker=1']);
  bad(['--agent-worker', '--agent-worker'], 'conflicting-arguments');
  bad(['--agent-worker', '--agent-worker-replicas', '2', '--agent-worker-replicas', '2'], 'conflicting-arguments');
  bad(['--agent-worker', '--agent-worker-memory', 'fallback', '--agent-worker-memory', 'fallback'], 'conflicting-arguments');
  bad(['new', '--instance', 'dev-1', '--agent-worker'], 'conflicting-arguments');
});

test('agent subcommands parse exact UUID args and require --instance', () => {
  const ok = parseDevCliArgs([...A, 'agent-submit', '--instance', 'dev-1', U1, U2]);
  assert.deepEqual(ok, {
    command: 'agent-submit',
    instance: 'dev-1',
    agentArgs: { uuid: U1, runUuid: U2 },
  });
  assert.deepEqual(
    parseDevCliArgs([...A, 'agent-get', U1, '--instance', 'dev-1']).agentArgs,
    { uuid: U1, runUuid: null },
  );
  const bad = (argv) =>
    assert.throws(() => parseDevCliArgs([...A, ...argv]), refusalId('invalid-arguments'), argv.join(' '));
  bad(['agent-submit', U1]);
  bad(['agent-reconcile', '--instance', 'dev-1']);
  bad(['agent-get', '--instance', 'dev-1', 'not-a-uuid']);
  bad(['agent-get', '--instance', 'dev-1', U1, 'free text']);
  bad(['agent-get', '--instance', 'dev-1', U1, U2, U1]);
  bad(['agent-get', '--instance', 'dev-1', U1, '--agent-worker']);
  bad(['status', U1]);
  assert.equal(typeof runDevAgentCommandCli, 'function');
});

test('selection refuses opt-in on v1, non-up commands and forwards inert value', () => {
  const { root, registryRoot } = isolatedRegistryRoot('offscreen-agent-sel-');
  const checkout = join(root, 'checkout');
  mkdirSync(checkout);
  const agentWorker = parseDevCliArgs([...A, '--agent-worker']).agentWorker;
  writeRegistry(registryRoot, {
    version: 1,
    ownersByWorktree: {},
  });
  assert.throws(
    () =>
      resolveDevEnvironmentSelection({
        command: 'up', instance: null, agentWorker, worktree: checkout, registryRoot,
      }),
    refusalId('agent-worker-registry-version'),
  );
  emptyV2(registryRoot);
  for (const command of ['status', 'stop']) {
    assert.throws(
      () =>
        resolveDevEnvironmentSelection({
          command, instance: null, agentWorker, worktree: checkout, registryRoot,
        }),
      (e) => ['agent-worker-command', 'missing-default'].includes(e.id),
    );
  }
  const record = owner('dev-1', checkout);
  const allocate = () => {
    const snapshot = readRegistryJson(registryRoot);
    snapshot.environmentsById['dev-1'] = record;
    snapshot.defaultEnvironmentByCheckout[checkout] = 'dev-1';
    snapshot.nextSequence = 2;
    writeRegistry(registryRoot, snapshot);
    return record;
  };
  const selection = resolveDevEnvironmentSelection({
    command: 'up', instance: null, agentWorker, worktree: checkout, registryRoot, allocate,
  });
  assert.equal(selection.agentWorker, agentWorker);
  const input = buildTiltLaunchInput(selection, { worktree: checkout, registryRoot });
  assert.equal(input.agentWorkerSelection, agentWorker);
  assert.equal(input.owner.slotId, 'dev-1');
  const plain = resolveDevEnvironmentSelection({
    command: 'up', instance: null, worktree: checkout, registryRoot, allocate,
  });
  assert.equal('agentWorker' in plain, false);
  assert.deepEqual(
    Object.keys(buildTiltLaunchInput(plain, { worktree: checkout, registryRoot })).sort(),
    ['owner', 'registryRoot', 'worktree'],
  );
  rmSync(root, { recursive: true, force: true });
});

test('session-selected binding must match the durable record', () => {
  const { root, registryRoot } = isolatedRegistryRoot('offscreen-agent-sess-');
  const sessionRoot = environmentSessionRoot(registryRoot);
  mkdirSync(sessionRoot, { recursive: true });
  const record = agentRecord();
  const o = { ...owner('dev-1', '/x'), agentWorker: record };
  const selected = {
    deploymentUid: record.deploymentUid,
    generation: 3,
    desiredReplicas: 1,
    memoryProfile: 'lean',
    binding: agentBinding(),
  };
  const session = { slotId: 'dev-1', pid: 1, agentWorker: selected };
  writeEnvironmentSession(sessionRoot, session);
  assert.deepEqual(readEnvironmentSession(sessionRoot, 'dev-1').agentWorker, selected);
  assert.deepEqual(assertSessionAgentWorkerMatchesRecord(session, o), selected);
  assert.equal(assertSessionAgentWorkerMatchesRecord({ slotId: 'dev-1' }, o), null);
  const mismatch = (s, rec, id = 'agent-worker-session-mismatch') =>
    assert.throws(() => assertSessionAgentWorkerMatchesRecord(s, rec), refusalId(id));
  mismatch(session, { ...o, agentWorker: undefined });
  mismatch(session, { ...o, agentWorker: agentRecord('parked', { desiredReplicas: 0 }) });
  mismatch(session, { ...o, agentWorker: agentRecord('active', { desiredReplicas: 2 }) });
  mismatch(session, { ...o, agentWorker: agentRecord('active', { memoryProfile: 'fallback' }) });
  mismatch(
    session,
    { ...o, agentWorker: agentRecord('active', { deploymentUid: '55555555-5555-4555-8555-555555555555' }) },
  );
  mismatch({ ...session, slotId: 'dev-2' }, o, 'agent-worker-session-slot');
  for (const broken of [
    { ...selected, extra: 1 },
    { ...selected, generation: 0 },
    { ...selected, deploymentUid: 'nope' },
    { ...selected, binding: { ...agentBinding(), digest: 'x' } },
  ]) {
    assert.throws(
      () => writeEnvironmentSession(sessionRoot, { slotId: 'dev-1', agentWorker: broken }),
      refusalId('corrupt-session'),
    );
  }
  rmSync(root, { recursive: true, force: true });
});

test('T03 selected status: non-ready exit 2 for absent/pending/read-error, parked and active continue, read-only', async () => {
  const { runDevSelectedStatusCli } = await import('../src/cli/dev-tilt.mjs');
  const checkout = '/canonical/status-checkout';
  const rec = { ...owner('dev-1', checkout), resourceUids: { namespace: '00000000-0000-4000-8000-0000000000f1' } };
  const base = {
    slotId: 'dev-1', namespace: rec.namespace, checkoutPath: checkout,
    gamePort: rec.ports.game, tiltPort: rec.ports.tilt, pid: 40,
    processStartTicks: '100', forwardPid: null, forwardStartTicks: null,
    startedAt: '2026-11-29T00:00:00.000Z', parked: false, released: false,
  };
  const run = (readSession, processDeps) => {
    let printed = 0;
    const logs = [];
    const code = runDevSelectedStatusCli({ record: rec }, {
      registryRoot: mkdtempSync(join(tmpdir(), 'offscreen-t03-status-')),
      readSession, processDeps, log: (l) => logs.push(l),
      run: () => ({ status: 1, stdout: '', stderr: '' }),
      readD08Inventory: (o) => ({ kind: 'present', namespace: { kind: 'Namespace', metadata: { name: o.namespace, uid: '00000000-0000-4000-8000-0000000000f1', labels: { 'offscreen.dev/slot': o.slotId } } }, items: [] }),
      print: () => { printed += 1; return 0; },
    });
    return { code, printed, logs };
  };
  const live = { pidAlive: () => true, readStartTicks: () => '100' };
  const gone = { pidAlive: () => false, readStartTicks: () => null };
  assert.deepEqual(run(() => null, gone).code, 2); // absent
  assert.equal(run(() => null, gone).printed, 0);
  const err = run(() => { throw new Error('EIO'); }, gone);
  assert.equal(err.code, 2);
  assert.match(err.logs.join('\n'), /read error/);
  assert.equal(err.printed, 0);
  // pending spawn on a parked base is never ready.
  const pend = run(() => ({ ...base, parked: true, released: true, pid: null, processStartTicks: null, pendingSpawn: {} }), gone);
  assert.equal(pend.code, 2);
  assert.equal(pend.printed, 0);
  // conflict: legacy lease contradicts the session.
  const conflictRec = { ...rec, lease: { pid: 77, startTimeJiffies: 100 } };
  const conflict = runDevSelectedStatusCli({ record: conflictRec }, {
    registryRoot: mkdtempSync(join(tmpdir(), 'offscreen-t03-status-')),
    readSession: () => base, processDeps: live, log: () => {}, print: () => assert.fail('no print'),
  });
  assert.equal(conflict, 2);
  // active continues to the existing printer; parked likewise.
  const active = run(() => base, live);
  assert.equal(active.printed, 1, active.logs.join('|'));
  assert.equal(active.code, 0);
  const parked = run(() => ({ ...base, parked: true, released: true, stopped: true }), gone);
  assert.equal(parked.printed, 1);
  // inactive (Tilt gone, not parked) is non-ready.
  assert.equal(run(() => base, gone).code, 2);
});
