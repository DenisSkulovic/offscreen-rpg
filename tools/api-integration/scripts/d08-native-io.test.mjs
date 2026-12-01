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
