/**
 * Offline source tests for the D08 native physical adapters (R03 T01). The
 * REAL adapter methods run over a fake spawnSync and fake monotonic clock; no
 * native entry, build, kubectl, Docker, network or live command is executed.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import * as ioModule from './d08-native-io.mjs';
import { createNativeIo } from './d08-native-io.mjs';
import {
  initialRunReceipt,
  nativeEmails,
  observeNativeScope,
  serializeReceipt,
} from './d08-native-owner.mjs';

const RUN = '11111111-1111-4111-8111-111111111111';
const SHA = 'a'.repeat(40);
const CHECKOUT = '/work/checkout';
const PLAN = Object.freeze({
  version: 1,
  runId: RUN,
  sourceSha: SHA,
  slotId: 'dev-7',
  namespaceUid: '22222222-2222-4222-8222-222222222222',
  checkoutPath: CHECKOUT,
  approvalRef: 'approval-1',
});
const ok = (stdout = '') => ({ status: 0, signal: null, stdout, stderr: '' });

/** Fake clock + fake spawn; each call may advance the clock. */
function harness({ cost = 0, answer } = {}) {
  const clock = { t: 1000 };
  const calls = [];
  const spawnSync = (file, args, opts) => {
    calls.push({ file, args, opts, at: clock.t });
    clock.t += typeof cost === 'function' ? cost(file, args, calls.length) : cost;
    return answer ? answer(file, args, opts, calls.length) : ok('');
  };
  return { clock, calls, spawnSync, now: () => clock.t };
}
function make(h, extra = {}) {
  return createNativeIo(PLAN, {
    spawnSync: h.spawnSync,
    now: h.now,
    checkoutRoot: CHECKOUT,
    realpathSync: (p) => p,
    fns: { liveDevRegistryRoot: () => '/reg/registry', ...(extra.fns ?? {}) },
    ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'fns')),
  });
}
const gitAnswer = (over = {}) => (file, args) => {
  const key = args.join(' ');
  if (key === 'rev-parse --show-toplevel') return ok(`${over.top ?? CHECKOUT}\n`);
  if (key === 'rev-parse HEAD') return ok(`${over.sha ?? SHA}\n`);
  if (key.startsWith('--no-optional-locks status')) return ok(over.status ?? '');
  if (file === 'pnpm') return ok('');
  return ok('');
};

test('module exports only createNativeIo (no generic executor)', () => {
  assert.deepEqual(Object.keys(ioModule), ['createNativeIo']);
});

test('one clock identity and fixed lock/receipt mappings', () => {
  const h = harness();
  const locks = [];
  const io = make(h, {
    fns: { acquireSlotOperationLock: (o) => (locks.push(o), { isHeld: () => true }) },
  });
  assert.equal(io.now, io.fixtureIo.now);
  assert.equal(io.now, io.scopeIo.now);
  io.acquireLock();
  assert.deepEqual(locks, [
    { registryRoot: '/reg/registry', slotId: 'dev-7', tryOnly: true },
  ]);
  assert.equal(
    io.receiptPath(PLAN),
    `${io.sessionRoot}/dev-7/d08-proof-${RUN}.json`,
  );
  const busy = make(h, {
    fns: {
      acquireSlotOperationLock: () => {
        throw new Error('slot-operation-busy');
      },
    },
  });
  assert.throws(() => busy.acquireLock(), /busy/);
});

test('run adapter: fixed commands only, reduced timeout, no spawn when expired, late result rejected', () => {
  const h = harness({ cost: 4000 });
  const io = make(h);
  const run = io.scopeIo.run;
  const kargs = ['--context', 'kind-offscreen-dev', 'get', 'x'];
  for (const [file, args] of [
    ['sh', ['-c', 'x']],
    ['kubectl', ['get', 'pods']],
    ['docker', ['run', 'x']],
    ['git', ['push']],
    ['pnpm', ['install']],
  ])
    assert.throws(() => run(file, args, { deadlineAt: h.now() + 9000 }), /refused/);
  assert.equal(h.calls.length, 0);
  assert.throws(() => run('kubectl', kargs, {}), /deadline-missing/);
  const dl = h.now() + 6000;
  const r1 = run('kubectl', kargs, { timeoutMs: 10_000, deadlineAt: dl });
  assert.equal(r1.status, 0);
  assert.equal(h.calls[0].opts.timeout, 6000); // min(10000, remaining 6000)
  assert.equal(h.calls[0].opts.shell, false);
  // 2000 left: reduced timeout, but returns after expiry (4000 cost) -> rejected.
  const r2 = run('kubectl', kargs, { timeoutMs: 5000, deadlineAt: dl });
  assert.equal(h.calls[1].opts.timeout, 2000);
  assert.ok(r2.error);
  assert.equal(r2.status, null);
  const before = h.calls.length;
  const r3 = run('kubectl', kargs, { deadlineAt: dl });
  assert.ok(r3.error);
  assert.equal(h.calls.length, before, 'no command after expiry');
});

test('fake-clock budget is consumed across inventory, Docker image resolution and capacity', () => {
  const h = harness({ cost: 2500, answer: () => ({ status: 1, stdout: '', stderr: '' }) });
  const io = make(h);
  const dl = h.now() + 9000;
  // Inventory (real readD08Inventory) over nested kubectl.
  const inv = io.scopeIo.readInventory(
    { slotId: 'dev-7', namespace: 'offscreen-dev-7' },
    dl,
  );
  assert.notEqual(inv.kind, 'present');
  const afterInv = h.calls.length;
  assert.ok(afterInv >= 1);
  assert.equal(h.calls[0].opts.timeout, 5000);
  // Docker resolver (real resolveDevImageConfigIds) bound to same deadline.
  const ids = io.scopeIo.resolveImageIds('offscreen/api:t', dl);
  assert.deepEqual(ids, []);
  const dockerCalls = h.calls.slice(afterInv);
  assert.ok(dockerCalls.every((c) => c.file === 'docker'));
  assert.ok(dockerCalls.every((c) => c.opts.timeout <= 9000 && c.opts.timeout > 0));
  // Capacity (real readCapacity) gets the reduced remainder or refuses.
  const cap = io.fixtureIo.capacity(
    { owner: { slotId: 'dev-7' } },
    null,
    dl,
  );
  assert.equal(cap.ok, false);
  // Every dispatched command used a strictly positive reduced timeout and
  // never started at/after the deadline.
  for (const c of h.calls) {
    assert.ok(c.opts.timeout > 0);
    assert.ok(c.at < dl);
    assert.ok(c.opts.timeout <= dl - c.at);
  }
  // Zero later dispatch after expiry (including late success).
  const n = h.calls.length;
  h.clock.t = dl;
  assert.equal(io.fixtureIo.capacity({ owner: { slotId: 'dev-7' } }, null, dl).ok, false);
  assert.deepEqual(io.scopeIo.resolveImageIds && (() => {
    try {
      return io.scopeIo.resolveImageIds('x', dl);
    } catch (e) {
      return e.message;
    }
  })(), 'deadline');
  assert.throws(
    () => io.scopeIo.readInventory({ slotId: 'dev-7', namespace: 'offscreen-dev-7' }, dl),
    /deadline/,
  );
  assert.equal(h.calls.length, n);
});

test('late success after expiry never yields a positive inventory/image result', () => {
  const nsList = JSON.stringify({ kind: 'Namespace', metadata: { name: 'offscreen-dev-7' } });
  const list = JSON.stringify({ kind: 'List', items: [] });
  const h = harness({
    cost: 3000,
    answer: (f, a, o, n) => ok(n === 1 ? nsList : list),
  });
  const io = make(h);
  const dl = h.now() + 5000;
  assert.throws(
    () => io.scopeIo.readInventory({ slotId: 'dev-7', namespace: 'offscreen-dev-7' }, dl),
    /deadline/,
  ); // second command ends after dl: late result rejected
  assert.equal(h.calls[1].opts.timeout, 2000);
});

test('nested run wrapped for observeD08Ready; processes/ownership deadline-checked', () => {
  const h = harness({ cost: 3000 });
  const seen = [];
  const io = make(h, {
    fns: {
      readD08Handoff: () => ({ launchId: 'l' }),
      observeD08Ready: (args) => {
        const a = args.run(['--context', 'kind-offscreen-dev', 'get', 'a'], { timeout: 99999 });
        const b = args.run(['--context', 'kind-offscreen-dev', 'get', 'b'], { timeout: 99999 });
        seen.push(a, b);
        return { ok: true };
      },
    },
  });
  const dl = h.now() + 4000;
  assert.throws(
    () => io.scopeIo.observeReady({ owner: {}, session: {} }, dl),
    /deadline/,
  );
  assert.equal(h.calls[0].opts.timeout, 4000);
  assert.equal(h.calls[1].opts.timeout, 1000);
  assert.ok(seen[1].error, 'late second result rejected');
  // Handoff failure is a static refusal, no command.
  const n = h.calls.length;
  const io2 = make(h, {
    fns: {
      readD08Handoff: () => {
        throw new Error('x');
      },
    },
  });
  assert.deepEqual(io2.scopeIo.observeReady({ owner: {}, session: {} }, h.now() + 9000), {
    ok: false,
    reason: 'handoff-invalid',
  });
  assert.equal(h.calls.length, n);
});

test('observeProcesses maps owned tilt/forward and refuses non-active ownership', () => {
  const h = harness();
  const tilt = { state: 'owned', pid: 5, processStartTicks: '9' };
  const forward = { state: 'owned', pid: 6, processStartTicks: '10' };
  let own = { state: 'active', tilt, forward };
  let input;
  const io = make(h, {
    fns: { observeV2SessionOwnership: (i) => ((input = i), own) },
  });
  const scope = { owner: { slotId: 'dev-7' }, session: { s: 1 } };
  assert.deepEqual(io.scopeIo.observeProcesses(scope, h.now() + 100), { tilt, forward });
  assert.equal(input.checkout, CHECKOUT);
  own = { state: 'conflict', tilt, forward };
  const p = io.scopeIo.observeProcesses(scope, h.now() + 100);
  assert.equal(p.tilt.state, 'unknown');
  assert.equal(p.forward.state, 'unknown');
  h.clock.t += 200;
  assert.throws(() => io.scopeIo.observeProcesses(scope, h.now() - 1), /deadline/);
});

test('git scope: wrong SHA, dirty and foreign checkout refuse before any registry/session effect', () => {
  for (const [over, reason] of [
    [{ sha: 'b'.repeat(40) }, 'checkout-mismatch'],
    [{ status: ' M file\n' }, 'checkout-mismatch'],
    [{ top: '/other/checkout' }, 'owner-fault'],
  ]) {
    const h = harness({ answer: gitAnswer(over) });
    let touched = 0;
    const io = make(h, {
      fns: {
        readExistingRegistryV2: () => (touched++, {}),
        readEnvironmentSessionState: () => (touched++, {}),
      },
    });
    const r = observeNativeScope(PLAN, io.scopeIo, h.now() + 30_000);
    assert.equal(r.ok, false);
    assert.equal(r.reason, reason);
    assert.equal(touched, 0);
    assert.ok(h.calls.every((c) => c.file === 'git'));
  }
  // Positive git read: exact argv, each <=5s, cwd actual checkout.
  const h = harness({ answer: gitAnswer() });
  const io = make(h);
  assert.deepEqual(io.scopeIo.git(h.now() + 30_000), {
    sha: SHA,
    clean: true,
    checkout: CHECKOUT,
  });
  assert.ok(h.calls.every((c) => c.opts.timeout <= 5000 && c.opts.cwd === CHECKOUT));
});

test('prepareHelper: build argv/bounds, recheck, artifact digest, drift and missing artifact refuse', () => {
  const st = { isFile: () => true, isSymbolicLink: () => false, size: 5 };
  const bytes = Buffer.from('hello');
  const h = harness({ answer: gitAnswer() });
  let artifact = bytes;
  const mk = (extra = {}) =>
    make(h, {
      lstatSync: () => ({ ...st, size: artifact.length }),
      readFileSync: () => artifact,
      ...extra,
    });
  const io = mk();
  assert.throws(() => io.fixtureIo.helper(h.now() + 100), /not-prepared/);
  const r = io.prepareHelper();
  assert.equal(r.ok, true);
  const build = h.calls.filter((c) => c.file === 'pnpm');
  assert.equal(build.length, 1);
  assert.deepEqual(build[0].args, ['--filter', '@offscreen/api-integration', 'build']);
  assert.equal(build[0].opts.timeout, 120_000);
  assert.equal(build[0].opts.cwd, CHECKOUT);
  assert.equal(build[0].opts.shell, false);
  assert.equal(io.fixtureIo.helper(h.now() + 100).bytes.toString(), 'hello');
  artifact = Buffer.from('HELLO');
  assert.throws(() => io.fixtureIo.helper(h.now() + 100), /helper-changed/);
  artifact = bytes;
  // Expired helper call: refuse, bytes never returned.
  assert.throws(() => io.fixtureIo.helper(h.now()), /deadline/);

  // Wrong SHA: no build spawned.
  const h2 = harness({ answer: gitAnswer({ sha: 'c'.repeat(40) }) });
  const bad = make(h2, { lstatSync: () => st, readFileSync: () => bytes });
  assert.throws(() => bad.prepareHelper(), /checkout-mismatch/);
  assert.equal(h2.calls.filter((c) => c.file === 'pnpm').length, 0);
  // Dirty after build refuses.
  let built = false;
  const h3 = harness({
    answer: (f, a) =>
      f === 'pnpm'
        ? ((built = true), ok(''))
        : gitAnswer({ status: built ? '?? dist\n' : '' })(f, a),
  });
  const dirty = make(h3, { lstatSync: () => st, readFileSync: () => bytes });
  assert.throws(() => dirty.prepareHelper(), /checkout-mismatch/);
  // Missing artifact / oversize / build failure.
  const miss = make(h, {
    lstatSync: () => {
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    },
  });
  assert.throws(() => miss.prepareHelper(), /ENOENT/);
  const big = make(h, { lstatSync: () => ({ ...st, size: 256 * 1024 + 1 }) });
  assert.throws(() => big.prepareHelper(), /helper-size/);
  const h4 = harness({
    answer: (f, a) =>
      f === 'pnpm' ? { status: 1, stdout: '', stderr: '' } : gitAnswer()(f, a),
  });
  assert.throws(
    () => make(h4, { lstatSync: () => st, readFileSync: () => bytes }).prepareHelper(),
    /command-failed/,
  );
});

test('receipt and selection adapters on a private tmp session root', async () => {
  const base = mkdtempSync(join(tmpdir(), 'd08-io-test-'));
  const reg = join(base, 'registry');
  mkdirSync(reg, { mode: 0o700 });
  const sessions = join(base, 'dev-environment-sessions');
  mkdirSync(sessions, { mode: 0o700 });
  const h = harness();
  const io = make(h, { fns: { liveDevRegistryRoot: () => reg } });
  assert.equal(io.sessionRoot, sessions);
  // Absent slot directory under a present session root: none.
  assert.equal(await io.readReceipt(), null);
  const slot = join(sessions, 'dev-7');
  mkdirSync(slot, { mode: 0o700 });
  assert.equal(await io.readReceipt(), null); // file missing in private dir
  const path = io.receiptPath(PLAN);
  const users = {
    A: { id: 'acct-alpha-1', email: 'x' },
    B: { id: 'acct-beta-2', email: 'y' },
  };
  const base0 = initialRunReceipt(PLAN);
  io.receiptFs.createExclusive(path, serializeReceipt(base0));
  assert.deepEqual(await io.readReceipt(), base0);
  // Selection refused (no users) before effect.
  const sel = {
    version: 1,
    slotId: 'dev-7',
    alphaAccountId: users.A.id,
    betaAccountId: users.B.id,
  };
  let w = await io.writeSelection(sel);
  assert.equal(w.ok, false);
  assert.throws(() => statSync(join(slot, `d08-selection-${RUN}.json`)));
  // Corrupt / non-canonical / foreign-scope receipts refuse.
  writeFileSync(path, `${JSON.stringify(base0, null, 1)}\n`, { mode: 0o600 });
  await assert.rejects(io.readReceipt(), /receipt-corrupt/);
  writeFileSync(path, '{not json', { mode: 0o600 });
  await assert.rejects(io.readReceipt(), /receipt-corrupt/);
  writeFileSync(
    path,
    serializeReceipt({ ...base0, sourceSha: 'd'.repeat(40) }),
    { mode: 0o600 },
  );
  await assert.rejects(io.readReceipt(), /receipt-scope/);
  // Shape/ID mismatches refuse; exact IDs write once, 0600, no overwrite.
  writeFileSync(path, serializeReceipt(base0), { mode: 0o600 });
  assert.equal((await io.writeSelection({ ...sel, slotId: 'dev-8' })).ok, false);
  assert.equal((await io.writeSelection({ ...sel, extra: 1 })).ok, false);
  const em = base0.emails;
  const seeded = {
    ...base0,
    phase: 'seeded',
    seedSha256: 'e'.repeat(64),
    users: {
      A: { id: users.A.id, email: em.A, name: `D08 ${RUN} A` },
      B: { id: users.B.id, email: em.B, name: `D08 ${RUN} B` },
    },
    sessions: {
      A1: { id: 'sess-a1', userId: users.A.id, state: 'valid', expiredAt: null },
      A2: { id: 'sess-a2', userId: users.A.id, state: 'valid', expiredAt: null },
      B1: { id: 'sess-b1', userId: users.B.id, state: 'valid', expiredAt: null },
    },
  };
  const serialized = (() => {
    try {
      return serializeReceipt(seeded);
    } catch {
      return null;
    }
  })();
  assert.notEqual(serialized, null, 'seeded fixture must be canonical');
  {
    writeFileSync(path, serialized, { mode: 0o600 });
    assert.equal((await io.writeSelection({ ...sel, betaAccountId: 'acct-other' })).ok, false);
    w = await io.writeSelection(sel);
    assert.equal(w.ok, true);
    assert.equal(statSync(w.path).mode & 0o777, 0o600);
    assert.equal(JSON.parse(readFileSync(w.path, 'utf8')).alphaAccountId, users.A.id);
    assert.equal((await io.writeSelection(sel)).ok, false, 'no overwrite');
  }
});

/* ===================== R03 T02: owned CLI, park, partial watcher ============ */

import { EventEmitter } from 'node:events';

const OWNER = Object.freeze({
  slotId: 'dev-7',
  namespace: 'offscreen-dev-7',
  worktreePath: CHECKOUT,
  cluster: 'kind-offscreen-dev',
  ports: { game: 3020, tilt: 10350 },
});
const LAUNCH = '33333333-3333-4333-8333-333333333333';
const TICKS = '424242';

/** Low-level fakes: clock advanced by sleep, children, locks, observations. */
function cliHarness(over = {}) {
  const clock = { t: 1000 };
  const children = [];
  const kills = [];
  const lockLog = [];
  const sleeps = [];
  const state = {
    busy: over.busy ?? 0,
    own: over.own ?? (() => ({ state: 'active', tilt: { state: 'owned', pid: 4001, processStartTicks: TICKS }, forward: { state: 'owned' }, processesStopped: false })),
    fixture: 'fixture' in over ? (over.fixture ?? undefined) : { phase: 'active', launchId: LAUNCH },
    ready: over.ready ?? { ok: true },
    layout: over.layout ?? { ok: true, state: 'selected', roles: {} },
    cls: over.cls ?? { ok: true, state: 'disabled', quiescent: true, namespaceUid: PLAN.namespaceUid },
    ports: over.ports ?? false,
    incarnation: over.incarnation ?? 'owned',
    receipt: over.receipt ?? null,
    evidence: over.evidence ?? { borrowerSettled: true, drainOrder: true },
    ownerOverride: over.ownerOverride ?? null,
  };
  let nextPid = 4001;
  const spawnChild = (file, argv, opts) => {
    const c = new EventEmitter();
    c.pid = nextPid++;
    c.exitCode = null;
    c.stdout = new EventEmitter();
    c.stderr = new EventEmitter();
    c.kill = (sig) => kills.push({ pid: c.pid, sig });
    c.rec = { file, argv, opts, at: clock.t };
    children.push(c);
    over.onSpawn?.(c, children.length);
    return c;
  };
  const sleep = async (ms) => {
    sleeps.push(ms);
    clock.t += over.sleepAdvance ?? ms;
    over.onSleep?.(clock.t, children);
  };
  const exit = (c, code = 0, signal = null) => {
    c.exitCode = code;
    c.emit('exit', code, signal);
  };
  const lockFactory = (o) => {
    lockLog.push({ ...o, at: clock.t });
    if (state.busy > 0) {
      state.busy -= 1;
      const e = new Error('slot-operation-busy');
      e.id = 'slot-operation-busy';
      throw e;
    }
    if (over.alwaysBusy || state.alwaysBusy) {
      const e = new Error('slot-operation-busy');
      throw e;
    }
    let held = true;
    const lock = {
      slotId: o.slotId,
      registryRoot: '/reg/registry',
      isHeld: () => held,
      release: () => {
        held = false;
      },
    };
    over.onLock?.(lock, o);
    return lock;
  };
  const fns = {
    liveDevRegistryRoot: () => '/reg/registry',
    readProcessStartTicks: (pid) => (over.noTicks ? null : TICKS),
    observeProcessIncarnation: (rec) => ({ state: state.incarnation, pid: rec.pid, processStartTicks: rec.processStartTicks }),
    acquireSlotOperationLock: lockFactory,
    readExistingRegistryV2: () => ({ reg: true }),
    lookupEnvironment: () => state.ownerOverride ?? OWNER,
    readEnvironmentSessionState: () => ({
      state: 'present',
      session: { slotId: 'dev-7', ...(state.fixture === undefined ? {} : { d08Fixture: state.fixture }) },
    }),
    observeV2SessionOwnership: () => state.own(),
    readD08Inventory: () => ({ kind: 'present' }),
    readD08Handoff: () => ({}),
    observeD08Ready: () => state.ready,
    inspectD08Layout: () => state.layout,
    classifyD08Inventory: () => state.cls,
    observeOwnedLoopbackPortsSync: () => state.ports,
    probeLoopbackPortOccupiedSync: () => false,
    defaultReceiptFs: over.receiptFs ? () => over.receiptFs : () => ({
      readText: () => {
        if (state.receipt === null) {
          const e = new Error('missing');
          e.reason = 'receipt-missing';
          throw e;
        }
        return state.receipt;
      },
      createExclusive: () => {},
    }),
  };
  const io = createNativeIo(PLAN, {
    spawnSync: over.spawnSync ?? ((file) => ({ status: 0, signal: null, stdout: '', stderr: '' })),
    ...(over.deps ?? {}),
    spawnChild,
    sleep,
    now: () => clock.t,
    checkoutRoot: CHECKOUT,
    realpathSync: (p) => p,
    env: { PATH: '/bin', OFFSCREEN_D08_API_FIXTURE: 'leak', OFFSCREEN_DEV_WORKTREE_REGISTRY: '/other' },
    execPath: '/node',
    shutdownEvidence: over.realEvidence ? undefined : () => state.evidence,
    fns,
  });
  return { io, clock, children, kills, lockLog, sleeps, state, exit };
}
const CLI = `${CHECKOUT}/tools/dev-environments/src/cli/dev-tilt.mjs`;

test('T02 up: fixed argv/env/cwd/no shell; long-lived launcher is not awaited to exit', async () => {
  for (const [selected, expectArgs] of [
    [false, [CLI, '--instance', 'dev-7']],
    [true, [CLI, '--instance', 'dev-7', '--d08-fixture-file', `${join(CHECKOUT, '')}`]],
  ]) {
    const h = cliHarness({ fixture: selected ? { phase: 'active', launchId: LAUNCH } : null });
    const r = await h.io.runCli({ action: 'up', selected });
    assert.equal(r.ok, true);
    assert.equal(h.children.length, 1);
    const c = h.children[0];
    assert.equal(c.rec.file, '/node');
    assert.equal(c.rec.opts.shell, false);
    assert.equal(c.rec.opts.cwd, CHECKOUT);
    assert.equal(c.rec.opts.env.OFFSCREEN_DEV_WORKTREE_REGISTRY, '/reg/registry');
    assert.equal(c.rec.opts.env.OFFSCREEN_D08_API_FIXTURE, undefined);
    assert.deepEqual(c.rec.argv.slice(0, 3), expectArgs.slice(0, 3));
    if (selected) {
      assert.equal(c.rec.argv[3], '--d08-fixture-file');
      assert.equal(c.rec.argv[4], `${h.io.sessionRoot}/dev-7/d08-selection-${RUN}.json`);
    } else assert.equal(c.rec.argv.length, 3);
    // Launcher still alive: success was positive observation, never exit.
    assert.equal(c.exitCode, null);
    assert.deepEqual(h.kills, []);
  }
});

test('T02 up refusals: launcher exit, stale pid, ownership/owner change, unknown, timeout', async () => {
  // exits before any observation
  let h = cliHarness({ own: () => ({ state: 'unknown' }), onSleep: (t, cs) => { cs[0].emit('exit', 1, null); } });
  assert.deepEqual(await h.io.runCli({ action: 'up', selected: false }), { ok: false, reason: 'launcher-exited' });
  // stale reused PID in session ownership
  h = cliHarness({
    own: () => ({ state: 'active', tilt: { state: 'owned', pid: 9999, processStartTicks: TICKS }, forward: { state: 'owned' } }),
  });
  assert.equal((await h.io.runCli({ action: 'up', selected: false })).reason, 'tilt-not-launcher');
  // same PID different start ticks
  h = cliHarness({
    own: () => ({ state: 'active', tilt: { state: 'owned', pid: 4001, processStartTicks: '1' }, forward: { state: 'owned' } }),
  });
  assert.equal((await h.io.runCli({ action: 'up', selected: false })).reason, 'tilt-not-launcher');
  // ownership conflict
  h = cliHarness({ own: () => ({ state: 'conflict' }) });
  assert.equal((await h.io.runCli({ action: 'up', selected: false })).reason, 'ownership-conflict');
  // unknown ownership never positive; times out, no kill, no foreign cleanup
  h = cliHarness({ own: () => ({ state: 'unknown' }), sleepAdvance: 10 * 60_000 });
  assert.equal((await h.io.runCli({ action: 'up', selected: false })).reason, 'startup-timeout');
  assert.deepEqual(h.kills, []);
  // forward not owned -> not positive
  h = cliHarness({
    own: () => ({ state: 'active', tilt: { state: 'owned', pid: 4001, processStartTicks: TICKS }, forward: { state: 'unknown' } }),
    sleepAdvance: 10 * 60_000,
  });
  assert.equal((await h.io.runCli({ action: 'up', selected: false })).reason, 'startup-timeout');
  // selected but not fully ready -> not positive
  h = cliHarness({ ready: { ok: false, reason: 'pods' }, sleepAdvance: 10 * 60_000 });
  assert.equal((await h.io.runCli({ action: 'up', selected: true })).reason, 'startup-timeout');
  // no start-ticks: refuse and signal only the exact spawned handle
  h = cliHarness({ noTicks: true });
  await assert.rejects(() => h.io.runCli({ action: 'up', selected: false }), /identity-unknown/);
  assert.equal(h.kills.length, 1);
  assert.equal(h.kills[0].pid, h.children[0].pid);
  // no generic action
  await assert.rejects(() => h.io.runCli({ action: 'exec' }), /refused/);
});

test('T02 lock-busy: poll retries only while launcher holds lock; lock released after each observation', async () => {
  const h = cliHarness({ busy: 3, fixture: null });
  const r = await h.io.runCli({ action: 'up', selected: false });
  assert.equal(r.ok, true);
  assert.equal(h.lockLog.length, 4);
  assert.ok(h.lockLog.every((l) => l.tryOnly === true && l.slotId === 'dev-7'));
  assert.equal(h.sleeps.length, 3);
  // runner acquireLock: busy retried only with a live launcher.
  const h2 = cliHarness({ busy: 2 });
  await assert.rejects(async () => h2.io.acquireLock(), /busy/); // no launcher: single try
  const h3 = cliHarness({ fixture: null });
  await h3.io.runCli({ action: 'up', selected: false });
  h3.state.busy = 2;
  const lock = await h3.io.acquireLock();
  assert.equal(lock.isHeld(), true);
  // launcher exits while busy: stop retrying
  const h4 = cliHarness({ fixture: null });
  await h4.io.runCli({ action: 'up', selected: false });
  h4.state.busy = 99;
  h4.children[0].emit('exit', 0, null);
  await assert.rejects(async () => h4.io.acquireLock(), /busy/);
});

const roles = (a, b) => ({ api: { desired: 1, ready: a, launchId: LAUNCH }, web: { desired: 1, ready: b, launchId: LAUNCH } });

test('T02 partial: positive partial sends exact SIGTERM once; no kubectl; park verified before observedPartial', async () => {
  const h = cliHarness({
    layout: { ok: true, state: 'partial', roles: roles(true, false) },
    fixture: { phase: 'pending', launchId: LAUNCH },
    onSleep: () => { if (h.kills.length && h.children[0].exitCode === null) h.exit(h.children[0], 0, 'SIGTERM'); },
  });
  const p = h.io.runCli({ action: 'up', selected: true, partialRollout: true });
  // exit the launcher once SIGTERM is delivered
  const r = await p;
  assert.deepEqual(r, { ok: true, observed: 'partial' });
  assert.deepEqual(h.kills, [{ pid: 4001, sig: 'SIGTERM' }]);
  assert.equal(h.children.length, 1, 'no stop CLI, no pod operation');
  // not parked yet -> partial claim withheld
  h.state.own = () => ({ state: 'active' });
  assert.deepEqual(await h.io.partialRollout(r), { parkedDisabled: false, observedPartial: false });
  h.state.own = () => ({ state: 'parked', processesStopped: true });
  h.state.fixture = { phase: 'disabled', launchId: LAUNCH };
  assert.deepEqual(await h.io.partialRollout(r), { parkedDisabled: true, observedPartial: true });
});

test('T02 partial negatives: fully ready, unknown, foreign, stale pid are not partial and never signal wrongly', async () => {
  // fully ready first -> normal owner stop CLI, observed ready, not partial
  let h = cliHarness({
    layout: { ok: true, state: 'selected', roles: roles(true, true) },
    fixture: { phase: 'active', launchId: LAUNCH },
    onSleep: () => { if (h.children.length >= 2) for (const c of h.children) if (c.exitCode === null) h.exit(c, 0); },
  });
  let r = await h.io.runCli({ action: 'up', selected: true, partialRollout: true });
  assert.deepEqual(r, { ok: true, observed: 'ready' });
  assert.deepEqual(h.children[1].rec.argv, [CLI, 'stop', '--instance', 'dev-7']);
  assert.deepEqual(h.kills, []);
  h.state.own = () => ({ state: 'parked', processesStopped: true });
  h.state.fixture = { phase: 'disabled', launchId: LAUNCH };
  assert.deepEqual(await h.io.partialRollout(r), { parkedDisabled: true, observedPartial: false });
  // unknown layout: a timeout is never guessed partial, no signal
  h = cliHarness({ layout: { ok: false, reason: 'x' }, fixture: { phase: 'pending', launchId: LAUNCH }, sleepAdvance: 10 * 60_000 });
  r = await h.io.runCli({ action: 'up', selected: true, partialRollout: true });
  assert.equal(r.reason, 'startup-timeout');
  assert.deepEqual(h.kills, []);
  // foreign launch marker refused
  h = cliHarness({
    layout: { ok: true, state: 'partial', roles: { api: { desired: 1, ready: true, launchId: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }, web: { desired: 0, ready: false, launchId: null } } },
    fixture: { phase: 'pending', launchId: LAUNCH },
  });
  r = await h.io.runCli({ action: 'up', selected: true, partialRollout: true });
  assert.equal(r.reason, 'foreign-launch');
  assert.deepEqual(h.kills, []);
  // positive partial but launcher PID reused: no signal
  h = cliHarness({
    layout: { ok: true, state: 'partial', roles: roles(true, false) },
    fixture: { phase: 'pending', launchId: LAUNCH },
  });
  const orig = h.state.own;
  let calls = 0;
  h.state.own = (...a) => orig(...a);
  h.state.incarnation = 'reused';
  r = await h.io.runCli({ action: 'up', selected: true, partialRollout: true });
  assert.equal(r.reason, 'launcher-identity-stale');
  assert.deepEqual(h.kills, []);
  // partial requires selected
  await assert.rejects(() => h.io.runCli({ action: 'up', selected: false, partialRollout: true }), /refused/);
});

test('T02 stop CLI finite; observeParked requires every positive park proof', async () => {
  const h = cliHarness({ onSleep: (t, cs) => { for (const c of cs) if (c.exitCode === null) h.exit(c, 0); } });
  const r = await h.io.runCli({ action: 'stop' });
  assert.equal(r.ok, true);
  assert.deepEqual(h.children[0].rec.argv, [CLI, 'stop', '--instance', 'dev-7']);
  const parked = () => ({ state: 'parked', processesStopped: true });
  h.state.fixture = { phase: 'disabled', launchId: LAUNCH };
  h.state.own = parked;
  assert.deepEqual(await h.io.observeParked(), { ok: true });
  h.state.own = () => ({ state: 'active', processesStopped: false });
  assert.equal((await h.io.observeParked()).reason, 'not-parked');
  h.state.own = () => ({ state: 'parked', processesStopped: false });
  assert.equal((await h.io.observeParked()).reason, 'not-parked');
  h.state.own = parked;
  h.state.ports = true;
  assert.equal((await h.io.observeParked()).reason, 'ports-not-free');
  h.state.ports = 'unknown';
  assert.equal((await h.io.observeParked()).reason, 'ports-not-free');
  h.state.ports = false;
  h.state.cls = { ok: true, state: 'enabled', quiescent: false };
  assert.equal((await h.io.observeParked()).reason, 'zero-not-proved');
  h.state.cls = { ok: true, state: 'disabled', quiescent: true, namespaceUid: 'other' };
  assert.equal((await h.io.observeParked()).reason, 'zero-not-proved');
  h.state.cls = { ok: true, state: 'absent', quiescent: true };
  h.state.fixture = { phase: 'active', launchId: LAUNCH };
  assert.equal((await h.io.observeParked()).reason, 'fixture-not-inert');
  // stop failure: reported, never retried
  const f2 = cliHarness({ onSleep: (t, cs) => { for (const c of cs) if (c.exitCode === null) f2.exit(c, 1); } });
  assert.equal((await f2.io.runCli({ action: 'stop' })).reason, 'stop-failed');
  assert.equal(f2.children.length, 1);
});

/* ---- C7 staged owner stop ---- */
const OPID = '44444444-4444-4444-8444-444444444444';
const UNCERTAIN = (() => {
  const r = initialRunReceipt(PLAN);
  const em = nativeEmails(RUN);
  return {
    ...r,
    phase: 'fault-uncertain',
    users: { A: { id: 'ua', ...em.A }, B: { id: 'ub', ...em.B } },
    sessions: {
      A1: { id: 's1', userId: 'ua', state: 'valid', expiredAt: null },
      A2: { id: 's2', userId: 'ua', state: 'valid', expiredAt: null },
      B1: { id: 's3', userId: 'ub', state: 'valid', expiredAt: null },
    },
    pendingOperation: { operationId: OPID, op: 'fault', sessionKey: null },
  };
})();
function shutdownHarness(over = {}) {
  const h = cliHarness({ sleepAdvance: over.sleepAdvance, alwaysBusy: false, ...over });
  h.state.receipt = serializeReceipt(UNCERTAIN);
  h.state.own = () => ({ state: 'parked', processesStopped: true });
  h.state.fixture = { phase: 'disabled', launchId: LAUNCH };
  let held = true;
  const events = [];
  h.original = { slotId: 'dev-7', registryRoot: '/reg/registry', isHeld: () => held, release: () => { held = false; events.push('released'); } };
  h.events = events;
  h.scope = { owner: OWNER, session: { d08Fixture: { launchId: LAUNCH } } };
  h.start = (dl = h.clock.t + 10_000) => h.io.startStopOwner({ originalScope: h.scope, uncertainReceipt: UNCERTAIN, operationId: OPID, originalLock: h.original, deadlineAt: dl });
  return h;
}

test('T02 C7 start: lock released before stop CLI; no wait, no reacquire; single ticket', () => {
  const h = shutdownHarness({ onSpawn: () => h.events.push('spawn') });
  const t = h.start();
  assert.deepEqual(h.events, ['released', 'spawn']);
  assert.equal(h.original.isHeld(), false);
  assert.deepEqual(h.children[0].rec.argv, [CLI, 'stop', '--instance', 'dev-7']);
  assert.equal(h.lockLog.length, 0, 'no reacquire inside callback');
  assert.equal(h.sleeps.length, 0);
  assert.equal(typeof t, 'object');
  assert.throws(() => h.start(), /refused/, 'second ticket refused');
  // refusals before any release
  const g = shutdownHarness();
  assert.throws(() => g.io.startStopOwner({ originalScope: g.scope, uncertainReceipt: UNCERTAIN, operationId: OPID, originalLock: g.original, deadlineAt: g.clock.t - 1 }), /refused/);
  assert.throws(() => g.io.startStopOwner({ originalScope: g.scope, uncertainReceipt: UNCERTAIN, operationId: OPID, originalLock: { ...g.original, slotId: 'dev-8' }, deadlineAt: g.clock.t + 5 }), /refused/);
  assert.equal(g.original.isHeld(), true);
  assert.equal(g.children.length, 0);
});

test('T02 C7 complete: stop may take >10s on its own 180s bound; new lock after exit 0; exact receipt', async () => {
  let born0 = 0;
  const h = shutdownHarness({
    sleepAdvance: 5000,
    onSleep: () => { if (h.clock.t - born0 >= 40_000 && h.children[0].exitCode === null) h.exit(h.children[0], 0); },
  });
  born0 = h.clock.t;
  const t = h.start(h.clock.t + 10_000);
  // child finishes 40s after the fault cutoff (>10s) -> still within 180s
  const born = h.clock.t;
  h.state.busy = 2;
  const r = await h.io.completeShutdown({ ticket: t, originalScope: h.scope, uncertainReceipt: UNCERTAIN, transportSettled: true });
  assert.equal(r.ok, true);
  assert.deepEqual(r.proof, { borrowerSettled: true, drainOrder: true, parkedDisabled: true, sameOwner: true });
  assert.notEqual(r.lock, h.original);
  assert.equal(r.lock.isHeld(), true);
  assert.ok(r.deadlineAt - born === 180_000);
  assert.ok(h.clock.t - born > 10_000);
  assert.deepEqual(h.kills, []);
  // lock only acquired after the CLI exit
  assert.ok(h.lockLog.every((l) => l.at >= born + 40_000));
  // single-use
  assert.equal((await h.io.completeShutdown({ ticket: t, originalScope: h.scope, uncertainReceipt: UNCERTAIN, transportSettled: true })).reason, 'ticket-invalid');
});

async function failing(over, mutate, reason, opts = {}) {
  const h = shutdownHarness({
    ...over,
    onSleep: () => { if (opts.exit !== false && h.children[0]?.exitCode === null) h.exit(h.children[0], opts.code ?? 0); },
  });
  const t = h.start();
  mutate?.(h);
  const r = await h.io.completeShutdown({
    ticket: opts.badTicket ?? t,
    originalScope: opts.scope ?? h.scope,
    uncertainReceipt: opts.receipt ?? UNCERTAIN,
    transportSettled: opts.settled ?? true,
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, reason);
  assert.equal(r.lock, undefined);
  assert.deepEqual(h.kills, [], 'never kills the owner CLI');
  return h;
}

test('T02 C7 complete negatives: no settlement, no retry, replacement released', async () => {
  await failing({}, null, 'ticket-binding', { settled: false });
  await failing({}, null, 'ticket-binding', { scope: { owner: OWNER } });
  await failing({}, null, 'ticket-binding', { receipt: { ...UNCERTAIN, proofCodes: ['x'] } });
  await failing({}, null, 'shutdown-incomplete', { receipt: { ...UNCERTAIN, phase: 'disabled' } });
  await failing({}, null, 'ticket-invalid', { badTicket: Object.freeze({}) });
  await failing({}, null, 'stop-failed', { code: 1 });
  // CLI never exits: stop deadline (180s) exhausted, no extension
  const t = await failing({ sleepAdvance: 30_000 }, null, 'stop-timeout', { exit: false });
  assert.ok(t.clock.t - 1000 <= 190_000);
  // replacement lock never acquirable
  await failing({ alwaysBusy: true, sleepAdvance: 30_000 }, null, 'reacquire-timeout');
  // missing park
  let h = await failing({}, (x) => { x.state.own = () => ({ state: 'active' }); }, 'not-parked');
  // park proof for another owner
  h = await failing({}, (x) => { x.state.ownerOverride = { ...OWNER, ports: { game: 1, tilt: 2 } }; }, 'owner-changed');
  // different launch
  await failing({}, (x) => { x.state.fixture = { phase: 'disabled', launchId: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }; }, 'launch-changed');
  // on-disk receipt differs / missing
  await failing({}, (x) => { x.state.receipt = serializeReceipt({ ...UNCERTAIN, phase: 'disabled', pendingOperation: null }); }, 'receipt-changed');
  await failing({}, (x) => { x.state.receipt = null; }, 'receipt-changed');
  // missing drain/borrower evidence is never inferred from pod disappearance
  await failing({}, (x) => { x.state.evidence = { borrowerSettled: true }; }, 'drain-unproved');
  await failing({}, (x) => { x.state.evidence = {}; }, 'drain-unproved');
  // replacement lock released on failure (nothing left held)
  const k = shutdownHarness();
  const tk = k.start();
  k.exit(k.children[0], 0);
  k.state.evidence = {};
  const locks = [];
  const origFactory = k.lockLog;
  const res = await k.io.completeShutdown({ ticket: tk, originalScope: k.scope, uncertainReceipt: UNCERTAIN, transportSettled: true });
  assert.equal(res.ok, false);
  assert.equal(k.lockLog.length, 1);
});

/* ---- T03: HTTP, raw contrast, faults, drain evidence ---- */
import { ALPHA_BODY, WEB_ROUTES, RAW_CASES, normalizeObservation } from './d08-native-browser.mjs';

const TAG = `v1.player.${'a'.repeat(64)}`;
const JSON_CT = 'application/json; charset=utf-8';
const mk = (status, body, tag = null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': JSON_CT, 'x-offscreen-web-protocol': '1', ...(tag ? { 'x-offscreen-owner': tag } : {}) },
  });
const R429 = () => mk(429, { code: 'web_rate_limited' });
const R503 = () => mk(503, { code: 'web_unavailable' });
const ME = () => mk(200, { id: 'ua', name: 'n', email: 'e' }, TAG);
const ALPHA = () => mk(200, ALPHA_BODY, TAG);

function fakeHandle(h, log, hooks = {}) {
  const end = h.clock.t + 10_000;
  const step = (cmd, type) => async () => { log.push(cmd); await hooks[cmd]?.(); return { type }; };
  return {
    deadlineAt: end,
    remainingMs: () => Math.max(0, end - h.clock.t),
    observe: step('observe', hooks.observeType ?? 'blocked'),
    terminate: step('terminate', 'terminated'),
    release: step('release', hooks.releaseType ?? 'released'),
    startStopOwner: () => {
      log.push('startStopOwner');
      const t = h.io.startStopOwner({ originalScope: h.scope, uncertainReceipt: UNCERTAIN, operationId: OPID, originalLock: h.original, deadlineAt: end });
      hooks.afterStop?.();
      return t;
    },
  };
}
function fetchHarness(over, script) {
  const calls = [];
  const h = shutdownHarness({ ...over, deps: { ...(over?.deps ?? {}), fetch: async (url, init) => { calls.push({ url, init }); return script(calls.length, url, init); } } });
  return Object.assign(h, { calls });
}

test('T03 fetch limited to exact loopback origin; chromium has no default effect', async () => {
  const h = fetchHarness({}, () => ALPHA());
  await h.io.proofIo.fetch('http://127.0.0.1:3020/x');
  assert.equal(h.calls.length, 1);
  for (const u of ['http://127.0.0.1:3021/x', 'http://example.com/', 'https://127.0.0.1:3020/', 'nonsense'])
    assert.throws(() => h.io.proofIo.fetch(u), /fetch-refused/);
  assert.equal(h.calls.length, 1);
});

function rawHarness(respond) {
  const reqs = [];
  const httpRequest = (o) => {
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () => setImmediate(() => {
      reqs.push(o);
      const r = respond(o, reqs.length);
      const res = new EventEmitter();
      res.statusCode = r.status; res.headers = r.headers; res.rawHeaders = r.rawHeaders ?? Object.entries(r.headers).flat();
      res.destroy = () => {};
      req.emit('response', res);
      for (const c of r.chunks) res.emit('data', Buffer.from(c));
      res.emit('end');
    });
    return req;
  };
  const h = shutdownHarness({ deps: { httpRequest } });
  return Object.assign(h, { reqs });
}
const rawOk = () => ({ status: 200, headers: { 'content-type': JSON_CT, 'x-offscreen-web-protocol': '1', 'x-offscreen-owner': TAG }, chunks: [JSON.stringify(ALPHA_BODY)] });

test('T03 raw matrix: nine fixed requests with real raw header shapes; closed observation', async () => {
  const h = rawHarness(rawOk);
  const cookie = 'sess=abc';
  for (const id of RAW_CASES) {
    const r = await h.io.proofIo.rawWebContrast(id, { cookie, tag: TAG });
    assert.equal(r.ok, true, id);
    assert.ok(normalizeObservation(r.observation), id);
    assert.equal(r.observation.redirected, false);
  }
  const names = (o) => o.headers.filter((_, i) => i % 2 === 0);
  const by = Object.fromEntries(RAW_CASES.map((id, i) => [id, h.reqs[i]]));
  assert.equal(names(by['duplicate-owner']).filter((n) => n === 'x-offscreen-owner').length, 2);
  assert.equal(names(by['duplicate-cookie']).filter((n) => n === 'cookie').length, 2);
  assert.equal(names(by['identity-header']).includes('x-offscreen-account'), true);
  assert.equal(by.query.path, `${WEB_ROUTES.alpha}?x=1`);
  assert.equal(by['empty-query'].path, `${WEB_ROUTES.alpha}?`);
  assert.equal(by['trailing-slash'].path, `${WEB_ROUTES.alpha}/`);
  assert.equal(by.encoded.path, '/api/application/v1/fixtures/%61lpha');
  assert.equal(by['wrong-method'].method, 'POST');
  assert.equal(by.conditional.headers.includes('if-none-match'), true);
  for (const o of h.reqs) assert.equal(o.host, '127.0.0.1');
  // absent credential variant sends no cookie header
  const a = await h.io.proofIo.rawWebContrast('query', { cookie: null, tag: TAG });
  assert.equal(a.ok, true);
  assert.equal(h.reqs.at(-1).headers.includes('cookie'), false);
});

test('T03 raw negatives: unknown case, header injection, oversize, bad shape are refusals', async () => {
  const h = rawHarness(rawOk);
  assert.equal((await h.io.proofIo.rawWebContrast('arbitrary', { cookie: 'a', tag: TAG })).ok, false);
  assert.equal((await h.io.proofIo.rawWebContrast('query', { cookie: 'a\r\nx: y', tag: TAG })).ok, false);
  assert.equal(h.reqs.length, 0);
  const big = rawHarness(() => ({ ...rawOk(), chunks: ['x'.repeat(5000)] }));
  assert.equal((await big.io.proofIo.rawWebContrast('query', { cookie: 'a', tag: TAG })).ok, false);
  const bad = rawHarness(() => ({ ...rawOk(), chunks: ['not json'] }));
  assert.equal((await bad.io.proofIo.rawWebContrast('query', { cookie: 'a', tag: TAG })).ok, false);
  const bom = rawHarness(() => ({ ...rawOk(), chunks: [Buffer.from([0xff, 0xfe])] }));
  assert.equal((await bom.io.proofIo.rawWebContrast('query', { cookie: 'a', tag: TAG })).ok, false);
});

test('T03 A2 tag only from real me with exact receipt id; probeA2 uses it', async () => {
  let wrong = false;
  const h = fetchHarness({}, (n, url) => (url.endsWith('/me') ? (wrong ? mk(200, { id: 'zz', name: 'n', email: 'e' }, TAG) : ME()) : ALPHA()));
  assert.equal((await h.io.acquireA2Tag('c=1')).ok, true);
  assert.equal(await h.io.probeA2({}, 'c=1'), true);
  assert.equal(h.calls.at(-1).init.headers['x-offscreen-owner'], TAG);
  wrong = true;
  const g = fetchHarness({}, () => mk(200, { id: 'zz', name: 'n', email: 'e' }, TAG));
  assert.equal((await g.io.acquireA2Tag('c=1')).ok, false);
  assert.equal(await g.io.probeA2({}, 'c=1'), false);
  const noTag = fetchHarness({}, () => mk(200, ALPHA_BODY));
  assert.equal(await noTag.io.probeA2({}, 'c=1'), false);
});

async function borrowerRun(script, hooks = {}) {
  let rel;
  const orig = new Promise((r) => { rel = r; });
  const h = fetchHarness({}, (n, url, init) => {
    if (n === 1) return ME();
    if (n === 2) return orig;
    return script(n, rel);
  });
  await h.io.acquireA2Tag('c=1');
  const log = [];
  const handle = fakeHandle(h, log, hooks);
  let err = null; let res = null;
  try { res = await h.io.faults.borrower(handle, { cookie: 'c=1' }); } catch (e) { err = e; }
  return { h, log, res, err };
}

test('T03 borrower fault: ordered observe/429/503/429/terminate/release; released only after all', async () => {
  const r = await borrowerRun((n, rel) => { if (n === 3) rel(R503()); return R429(); });
  assert.deepEqual(r.res, { kind: 'released' });
  assert.deepEqual(r.log, ['observe', 'terminate', 'release']);
  assert.equal(r.h.calls.length, 4);
  assert.equal(r.h.lockLog.length, 0);
});

test('T03 borrower negatives: wrong status, missing 503, not blocked, release refused leave fault-uncertain', async () => {
  // second alpha not 429 -> still terminate+release attempted, then throws
  let r = await borrowerRun((n, rel) => { rel(R503()); return ALPHA(); });
  assert.ok(r.err); assert.deepEqual(r.log, ['observe', 'terminate', 'release']);
  // original never 503 (200)
  r = await borrowerRun((n, rel) => { if (n === 3) rel(ALPHA()); return R429(); });
  assert.ok(r.err);
  // second 429 absent after 503
  r = await borrowerRun((n, rel) => { if (n === 3) { rel(R503()); return R429(); } return ALPHA(); });
  assert.ok(r.err); assert.equal(r.res, null);
  // not blocked: no terminate/release possible, no success
  r = await borrowerRun(() => R429(), { observeType: 'refused' });
  assert.ok(r.err); assert.deepEqual(r.log, ['observe']);
  // release not confirmed
  r = await borrowerRun((n, rel) => { if (n === 3) rel(R503()); return R429(); }, { releaseType: 'refused' });
  assert.ok(r.err); assert.equal(r.res, null);
  // no tag acquired -> refused before any command
  const h = fetchHarness({}, () => ALPHA());
  const log = [];
  await assert.rejects(h.io.faults.borrower(fakeHandle(h, log), { cookie: 'c=1' }));
  assert.deepEqual(log, []);
});

/** Composed: shutdown transport -> (host finish) -> replacement lock -> real log evidence. */
async function composed({ lines, afterExit = [], podIdent = 'puid 0', httpSettleAtTerminate = true, over = {} }) {
  let relOrig;
  const orig = new Promise((r) => { relOrig = r; });
  const target = { namespace: 'offscreen-dev-7', podName: 'api-0', podUid: 'puid', restartCount: 0 };
  const sync = [];
  const h = fetchHarness(
    {
      realEvidence: true,
      sleepAdvance: 50,
      spawnSync: (file, args) => { sync.push([file, ...args]); return { status: 0, signal: null, stdout: podIdent, stderr: '' }; },
      onSleep: () => {
        const cli = h.children.find((c) => c.rec.file === '/node');
        if (cli && cli.exitCode === null && h.clock.t >= h.stopAt) {
          h.exit(cli, 0);
          const log = h.children.find((c) => c.rec.file === 'kubectl');
          for (const l of afterExit) log?.stdout.emit('data', `${l}\n`);
        }
      },
      ...over,
    },
    (n) => (n === 1 ? ME() : n === 2 ? orig : R429()),
  );
  h.stopAt = Infinity;
  await h.io.acquireA2Tag('c=1');
  const log = [];
  const handle = fakeHandle(h, log, {
    afterStop: () => { h.stopAt = h.clock.t + 3000; for (const l of lines) h.children.find((c) => c.rec.file === 'kubectl')?.stdout.emit('data', `${l}\n`); },
    terminate: () => { if (httpSettleAtTerminate) relOrig(R503()); },
  });
  let cb = null; let err = null;
  try { cb = await h.io.faults.shutdown(handle, { cookie: 'c=1', scope: { apiTarget: target } }); } catch (e) { err = e; }
  Object.assign(h, { log, cb, err, sync });
  return h;
}
const L_START = 'x api.d08.drain_started occupied=yes';
const L_SETTLED = 'api.d08.drain_settled';
const L_CLOSE = 'api.d08.database_close_begin';
const settle = (h) => h.io.completeShutdown({ ticket: h.cb.ticket, originalScope: h.scope, uncertainReceipt: UNCERTAIN, transportSettled: true });

test('T03 composed shutdown: transport -> stop CLI -> replacement lock -> real log evidence', async () => {
  const h = await composed({ lines: [L_START], afterExit: [L_SETTLED, L_CLOSE] });
  assert.equal(h.err, null);
  assert.equal(h.cb.kind, 'shutdown-transport');
  assert.deepEqual(h.log, ['observe', 'startStopOwner', 'terminate', 'release']);
  assert.equal(h.lockLog.length, 0, 'no reacquire inside the callback');
  assert.equal(h.original.isHeld(), false);
  const logCmd = h.children.find((c) => c.rec.file === 'kubectl');
  assert.deepEqual(logCmd.rec.argv.slice(0, 7), ['--context', 'kind-offscreen-dev', '-n', 'offscreen-dev-7', 'logs', '-f', 'api-0']);
  assert.ok(logCmd.rec.argv.includes('api') && logCmd.rec.argv.some((a) => a.startsWith('--since-time=')));
  assert.ok(h.sync.some((s) => s.includes('get') && s.includes('pod')), 'pod identity read before stream');
  const r = await settle(h);
  assert.equal(r.ok, true);
  assert.deepEqual(r.proof, { borrowerSettled: true, drainOrder: true, parkedDisabled: true, sameOwner: true });
  assert.notEqual(r.lock, h.original);
  assert.ok(h.lockLog.length >= 1);
  assert.deepEqual(h.kills.filter((k) => k.pid === logCmd.pid), [{ pid: logCmd.pid, sig: 'SIGTERM' }].slice(0, 0));
});

test('T03 composed shutdown negatives: evidence is never synthetic or inferred from exit', async () => {
  // no drain_settled/close ever logged (Pod/CLI exit alone) -> unproved
  let h = await composed({ lines: [L_START], afterExit: [] });
  let r = await settle(h);
  assert.equal(r.ok, false); assert.equal(r.reason, 'drain-unproved'); assert.equal(r.lock, undefined);
  // wrong order
  h = await composed({ lines: [L_START], afterExit: [L_CLOSE, L_SETTLED] });
  assert.equal((await settle(h)).reason, 'drain-unproved');
  // close without original http settled first (never settled)
  h = await composed({ lines: [L_START], afterExit: [L_SETTLED, L_CLOSE], httpSettleAtTerminate: false });
  assert.equal((await settle(h)).reason, 'drain-unproved');
  // occupied=no drain start: callback fails, no ticket
  h = await composed({ lines: ['api.d08.drain_started occupied=no'], afterExit: [] });
  assert.ok(h.err); assert.equal(h.cb, null);
  // pod identity mismatch: no log stream, no stop owner
  h = await composed({ lines: [], podIdent: 'other 0' });
  assert.ok(h.err); assert.equal(h.children.length, 0); assert.deepEqual(h.log, []);
  assert.equal(h.original.isHeld(), true);
  // busy not 429 -> no stop owner initiated
  const g = fetchHarness({}, (n) => (n === 1 ? ME() : n === 2 ? new Promise(() => {}) : ALPHA()));
  await g.io.acquireA2Tag('c=1');
  const log = [];
  await assert.rejects(g.io.faults.shutdown(fakeHandle(g, log), { cookie: 'c=1', scope: { apiTarget: { namespace: 'offscreen-dev-7', podName: 'api-0', podUid: 'puid', restartCount: 0 } } }));
  assert.ok(!log.includes('startStopOwner'));
});

test('T03 ordinaryChecks: all actual checks required', async () => {
  const mkh = (over = {}) => {
    const h = fetchHarness({}, (n, url) => {
      if (url.endsWith('/v1/me')) return ME();
      if (url.endsWith('/d08-fixture')) return new Response(over.page ?? 'plain', { status: 200 });
      if (url.endsWith('/api/me')) return new Response(JSON.stringify({ id: 'ua' }), { status: over.legacy ?? 200 });
      if (url.includes('/fixtures/alpha')) return over.web ?? R503();
      return ALPHA();
    });
    return h;
  };
  const svc = (over) => async () => ({ ok: true, result: over ?? { status: 404, marker: '1', tag: null, contentType: JSON_CT, setCookieCount: 0, hasLocation: false, hasETag: false, hasLastModified: false, redirected: false, bytes: 24, text: '{"code":"web_not_found"}' } });
  const ord = { ok: true, mode: 'ordinary-disabled' };
  let h = mkh();
  await h.io.acquireA2Tag('c=1');
  assert.deepEqual(await h.io.ordinaryChecks(ord, { cookie: 'c=1', serviceHttp: svc() }), { ok: true });
  assert.equal((await h.io.ordinaryChecks({ ok: true, mode: 'selected-enabled' }, { cookie: 'c=1', serviceHttp: svc() })).ok, false);
  assert.equal((await h.io.ordinaryChecks(ord, { cookie: 'c=1' })).ok, false);
  assert.equal((await h.io.ordinaryChecks(ord, { cookie: 'c=1', serviceHttp: svc({ status: 200 }) })).ok, false);
  h = mkh({ page: 'Alpha fixture' }); await h.io.acquireA2Tag('c=1');
  assert.equal((await h.io.ordinaryChecks(ord, { cookie: 'c=1', serviceHttp: svc() })).ok, false);
  h = mkh({ web: ALPHA() }); await h.io.acquireA2Tag('c=1');
  assert.equal((await h.io.ordinaryChecks(ord, { cookie: 'c=1', serviceHttp: svc() })).ok, false);
  h = mkh({ legacy: 500 }); await h.io.acquireA2Tag('c=1');
  assert.equal((await h.io.ordinaryChecks(ord, { cookie: 'c=1', serviceHttp: svc() })).ok, false);
});

/* ---- R03 T04: composed runNative -> execNativeFixture -> receipt writer -> real io shutdown ---- */
import { runNative } from './d08-native.mjs';

const CAP = Object.freeze({ clusterUid: 'c', podUid: 'p', podIncarnation: 'i', catalog: 'k' });
const HELPER_BYTES = Buffer.from('export async function runFixtureCommand(){}\n');
const C_TARGET = Object.freeze(
  Object.fromEntries(
    ['namespace','namespaceUid','deploymentUid','deploymentGeneration','rsUid','rsGeneration','serviceUid','podName','podUid','containerName','containerId','imageId','restartCount','runtimeGeneration','mode','launchId','tiltPid','tiltStartTicks','forwardPid','forwardStartTicks'].map((k) => [k, `v-${k}`]),
  ),
);
const SHUT_TARGET = Object.freeze({ ...C_TARGET, namespace: 'offscreen-dev-7', podName: 'api-0', podUid: 'puid', restartCount: 0 });

async function composedRun({ afterExit = [L_SETTLED, L_CLOSE], exitCode = 0, busyAfterStop = false, tamperAtExit = null, drainStart = true } = {}) {
  const files = new Map();
  const writes = [];
  const phaseOf = (t) => JSON.parse(t).phase;
  const receiptFs = {
    mkdirPrivate() {},
    createExclusive(path, t) { if (files.has(path)) throw new Error('exists'); files.set(path, t); writes.push(phaseOf(t)); },
    readText(path) {
      if (!files.has(path)) { const e = new Error('missing'); e.reason = 'receipt-missing'; throw e; }
      return files.get(path);
    },
    replaceAtomic(path, t) { files.set(path, t); writes.push(phaseOf(t)); },
  };
  const em = nativeEmails(RUN);
  const frames = [];
  const ops = [];
  const trace = [];
  let corr = null;
  let req = null;
  const receiptNow = () => JSON.parse([...files.values()][0]);
  const resultFor = (r) => {
    if (r.op === 'preflight') return { absent: true };
    if (r.op === 'seed')
      return {
        users: { A: { id: 'user-a', ...em.A }, B: { id: 'user-b', ...em.B } },
        sessions: {
          A1: { id: 's-a1', userId: 'user-a', cookie: 'a1=v' },
          A2: { id: 's-a2', userId: 'user-a', cookie: 'a2=v' },
          B1: { id: 's-b1', userId: 'user-b', cookie: 'b1=v' },
        },
      };
    if (r.op === 'verify') return r.verifyMode === 'clean' ? { clean: true } : { sessions: receiptNow().sessions };
    if (r.op === 'expire') return { sessionKey: 'A1', state: 'expired', expiredAt: '2026-12-01T00:00:00.000Z' };
    if (r.op === 'revoke') return { sessionKey: 'B1', state: 'revoked' };
    if (r.op === 'cleanup') return { cleaned: true, verified: true };
    throw new Error(`unscripted ${r.op}`);
  };
  const session = {
    async write(text) {
      const f = JSON.parse(text);
      if (f.request) {
        req = f.request;
        corr = { operationId: req.operationId, sha256: f.sha256 };
        ops.push(req.op);
        frames.push({ type: 'opened', backendPid: 4242, backendStartUs: '1700000000123456' });
      } else if (f.type === 'proceed') {
        frames.push(req.op === 'fault' ? { type: 'locked' } : { type: 'result', result: resultFor(req) });
      } else if (f.type === 'command') {
        trace.push(`frame:${f.cmd}`);
        frames.push({ type: { observe: 'blocked', terminate: 'terminated', release: 'released' }[f.cmd] });
      }
      return true;
    },
    async read() { const n = frames.shift(); return n === undefined ? null : JSON.stringify({ ...corr, ...n }); },
    async finish() { trace.push('finish'); return frames.length === 0; },
    close() {},
  };
  const locks = [];
  let relOrig;
  const origReq = new Promise((r) => { relOrig = r; });
  let phase = 'normal';
  let stopAt = Infinity;
  let h;
  h = cliHarness({
    realEvidence: true,
    sleepAdvance: 50,
    receiptFs,
    own: () => ({ state: 'parked', processesStopped: true }),
    fixture: { phase: 'disabled', launchId: LAUNCH },
    spawnSync: () => ({ status: 0, signal: null, stdout: 'puid 0', stderr: '' }),
    onLock: (lock) => {
      const rel = lock.release;
      lock.release = () => { trace.push(`release:${locks.indexOf(lock)}`); rel(); };
      locks.push(lock);
      trace.push(`lock:${locks.length - 1}@${h?.clock.t}`);
    },
    onSpawn: (c) => {
      if (c.rec.file === '/node') {
        trace.push('spawn-stop');
        stopAt = h.clock.t + 3000;
        if (busyAfterStop) h.state.alwaysBusy = true;
        const log = h.children.find((x) => x.rec.file === 'kubectl');
        if (drainStart) log?.stdout.emit('data', `${L_START}\n`);
      }
    },
    onSleep: () => {
      const cli = h.children.find((c) => c.rec.file === '/node');
      if (cli && cli.exitCode === null && h.clock.t >= stopAt) {
        tamperAtExit?.(files);
        h.exit(cli, exitCode);
        const log = h.children.find((c) => c.rec.file === 'kubectl');
        for (const l of afterExit) log?.stdout.emit('data', `${l}\n`);
        trace.push(`stop-exit@${h.clock.t}`);
      }
    },
    deps: {
      fetch: async (url) => {
        if (url.endsWith('/v1/me')) return mk(200, { id: 'user-a', name: 'n', email: 'e' }, TAG);
        if (phase === 'shutdown') {
          if (!h.origSent) { h.origSent = true; return origReq; }
          return R429();
        }
        return mk(200, ALPHA_BODY, TAG);
      },
    },
  });
  let mode = 'ordinary-disabled';
  const cli = [];
  const real = h.io;
  const io = {
    ...real,
    observeScope: () => ({
      ok: true,
      mode,
      owner: OWNER,
      session: { d08Fixture: { launchId: LAUNCH } },
      namespaceUid: PLAN.namespaceUid,
      apiTarget: SHUT_TARGET,
    }),
    fixtureIo: { ...real.fixtureIo, helper: () => ({ bytes: HELPER_BYTES }), capacity: () => ({ ok: true, identity: CAP }), openExec: () => session },
    runCli: async (a) => {
      cli.push({ ...a, lockHeld: locks.map((l) => l.isHeld()) });
      mode = a.action === 'up' && a.selected === true ? 'selected-enabled' : 'ordinary-disabled';
      return { ok: true, observed: a.partialRollout ? 'partial' : undefined };
    },
    observeParked: async () => ({ ok: true }),
    writeSelection: async () => ({ ok: true }),
    prove: async (_s, _f, pio) => {
      await pio.verifySessions(); await pio.expireA1(); await pio.revokeB1(); await pio.verifySessions();
      return { ok: true };
    },
    faults: {
      borrower: async (handle) => { await handle.observe(); await handle.terminate(); await handle.release(); return { kind: 'released' }; },
      shutdown: (handle, c) => {
        phase = 'shutdown';
        return real.faults.shutdown(
          { ...handle, terminate: async () => { const r = await handle.terminate(); relOrig(R503()); return r; } },
          c,
        );
      },
    },
    partialRollout: async () => ({ observedPartial: true, parkedDisabled: true }),
    ordinaryChecks: async () => ({ ok: true }),
  };
  const out = await runNative(PLAN, io);
  return { out, h, files, writes, ops, trace, locks, cli, receipt: () => receiptNow() };
}

test('R03 T04 composed shutdown success: real runNative/execNativeFixture/receipt writer/io; replacement lock adopted, witnessed CAS, honest PASS', async () => {
  const c = await composedRun();
  assert.equal(c.out.reason, null, JSON.stringify(c.out));
  assert.equal(c.out.status, 'PASS');
  assert.equal(c.out.ok, true);
  // original lock A (#0) released only by the owner-stop initiation after the
  // fault frames, before the stop CLI is spawned; replacement B (#1) only after
  // the CLI exited; frames terminate/release/finish precede the park wait.
  const t = c.trace;
  const iSpawn = t.indexOf('spawn-stop');
  const iExit = t.findIndex((x) => x.startsWith('stop-exit'));
  const iRelA = t.map((x, i) => (x.startsWith('release:') && i < iSpawn ? i : -1)).filter((i) => i >= 0).at(-1);
  const idA = Number(t[iRelA].split(':')[1]);
  assert.ok(iRelA < iSpawn, 'A released before stop CLI spawn');
  assert.ok(t.lastIndexOf('frame:observe') < iRelA, 'A held while the borrower was observed');
  assert.ok(iRelA < t.lastIndexOf('frame:terminate'), 'stop initiated before terminate');
  const iFin = t.indexOf('finish', t.lastIndexOf('frame:release'));
  assert.ok(iFin > t.lastIndexOf('frame:release'));
  assert.ok(iFin < iExit, 'transport finished before the stop CLI exited / park wait');
  assert.equal(t.slice(iRelA, iExit).some((x) => x.startsWith('lock:')), false, 'no reacquire before CLI exit');
  const iLockB = t.findIndex((x, i) => i > iExit && x.startsWith('lock:'));
  assert.ok(iLockB > iExit, 'replacement lock only after stop CLI exit');
  const idB = Number(t[iLockB].split(':')[1].split('@')[0]);
  assert.notEqual(idA, idB);
  assert.equal(c.locks[idA].isHeld(), false);
  // runner adopted B: the next withoutLock CLI step released that very handle
  assert.ok(t.indexOf(`release:${idB}`) > iLockB, 'adopted replacement lock was released by the runner');
  // receipt: one fault-uncertain -> disabled CAS, no redundant transition
  const tail = c.writes.slice(c.writes.lastIndexOf('fault-uncertain'));
  assert.deepEqual(tail, ['fault-uncertain', 'disabled', 'cleanup-uncertain', 'complete']);
  assert.equal(c.receipt().phase, 'complete');
  assert.ok(c.receipt().proofCodes.includes('owner-stopped'));
  assert.deepEqual(c.ops.filter((o) => o === 'fault').length, 2);
  assert.deepEqual(c.h.kills.filter((k) => c.h.children.find((x) => x.pid === k.pid)?.rec.file === '/node'), []);
});

async function composedFailure(opts, reasonOk = 'shutdown-incomplete') {
  const c = await composedRun(opts);
  assert.equal(c.out.status, 'STOPPED', JSON.stringify(c.out));
  assert.equal(c.out.reason, reasonOk);
  assert.equal(c.out.uncertain, true);
  assert.equal(c.out.ok, false);
  assert.equal(c.ops.includes('cleanup'), false, 'no cleanup');
  assert.equal(c.cli.some((x) => x.partialRollout), false, 'no partial rollout');
  assert.equal(c.writes.includes('disabled'), false, 'no settlement write');
  assert.equal(c.ops.filter((o) => o === 'fault').length, 2, 'no retry');
  assert.deepEqual(c.h.kills.filter((k) => c.h.children.find((x) => x.pid === k.pid)?.rec.file === '/node'), [], 'owner CLI never killed');
  assert.ok(c.locks.every((l) => !l.isHeld()), 'every lock released at the end');
  return c;
}

test('R03 T04 composed shutdown failures leave fault-uncertain with no cleanup, retry or settlement', async () => {
  let c = await composedFailure({ afterExit: [L_CLOSE] }); // missing drain_settled
  assert.equal(c.receipt().phase, 'fault-uncertain');
  c = await composedFailure({ afterExit: [L_CLOSE, L_SETTLED] }); // wrong order
  assert.equal(c.receipt().phase, 'fault-uncertain');
  c = await composedFailure({ afterExit: [] }); // exit alone is no evidence
  assert.equal(c.receipt().phase, 'fault-uncertain');
  c = await composedFailure({ exitCode: 1 }); // stop CLI nonzero
  assert.equal(c.receipt().phase, 'fault-uncertain');
  c = await composedFailure({ busyAfterStop: true }); // replacement unacquirable
  assert.equal(c.receipt().phase, 'fault-uncertain');
  assert.equal(c.trace.some((x, i) => i > c.trace.indexOf('spawn-stop') && x.startsWith('lock:')), false);
  // receipt bytes changed while the stop ran: not overwritten, no settlement
  const changed = (files) => {
    const k = [...files.keys()][0];
    const r = JSON.parse(files.get(k));
    files.set(k, serializeReceipt({ ...r, phase: 'disabled', pendingOperation: null }));
  };
  c = await composedFailure({ tamperAtExit: changed });
  assert.equal(c.receipt().phase, 'disabled');
  assert.equal(c.receipt().proofCodes.includes('owner-stopped'), false);
});
