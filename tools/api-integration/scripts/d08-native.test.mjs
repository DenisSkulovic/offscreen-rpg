/* global URL */
/**
 * Offline source tests for the D08 native orchestrator (12 T04). Injected
 * fakes only: no kubectl, Kubernetes, Tilt, Docker, database, browser or
 * network; the native entrypoint is never executed.
 */
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ENV_PLAN,
  STEPS,
  exitCodeFor,
  isDirectInvocation,
  main,
  runNative,
} from './d08-native.mjs';
import { writeRunReceipt, createShutdownWitness } from './d08-native-owner.mjs';

const clone = (v) => JSON.parse(JSON.stringify(v));
const RUN = '11111111-1111-4111-8111-111111111111';
const PLAN = Object.freeze({
  version: 1,
  runId: RUN,
  sourceSha: 'a'.repeat(40),
  slotId: 'dev-7',
  namespaceUid: '22222222-2222-4222-8222-222222222222',
  checkoutPath: '/work/checkout',
  approvalRef: 'approval-1',
});
const TARGET = Object.freeze(
  Object.fromEntries(
    [
      'namespace','namespaceUid','deploymentUid','deploymentGeneration','rsUid',
      'rsGeneration','serviceUid','podName','podUid','containerName','containerId',
      'imageId','restartCount','runtimeGeneration','mode','launchId','tiltPid',
      'tiltStartTicks','forwardPid','forwardStartTicks',
    ].map((k) => [k, `v-${k}`]),
  ),
);
const PROOF = {
  borrowerSettled: true,
  drainOrder: true,
  parkedDisabled: true,
  sameOwner: true,
};
const RP = '/sessions/dev-7/d08-proof.json';
const COOKIE = { A1: 'ck-a1-SECRET', A2: 'ck-a2-SECRET', B1: 'ck-b1-SECRET' };
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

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

/** Builds a scripted harness; `over` overrides individual adapters. */
function harness(over = {}) {
  const calls = [];
  const fs = memFs();
  let lockHeld = false;
  let n = 100;
  const lockObj = () => {
    const l = {
      slotId: PLAN.slotId,
      registryRoot: '/reg',
      held: true,
      isHeld: () => l.held,
      release: () => {
        l.held = false;
        lockHeld = false;
      },
    };
    lockHeld = true;
    return l;
  };
  const rec = (c) => calls.push(c);
  const write = (opts, prior, patch) => {
    const w = opts.io.writeReceipt(prior, { ...clone(prior), ...patch }, {});
    assert.equal(w.ok, true, w.reason);
    return w.receipt;
  };
  const execFixture = async (scope, request, opts) => {
    rec(`exec:${request.op}${request.mode ? `:${request.mode}` : ''}`);
    if (over.exec) {
      const r = over.exec(request, opts);
      if (r) return { ...r, receipt: r.receipt ?? opts.priorReceipt };
    }
    assert.equal(opts.slotLock.isHeld(), true);
    let rcpt = opts.priorReceipt;
    const prior = rcpt;
    const pend = (op, sk = null) => ({
      operationId: uid(n++),
      op,
      sessionKey: sk,
    });
    const op = request.op;
    if (op === 'preflight') {
      rcpt = write(opts, rcpt, { phase: 'absent-proved' });
      return { ok: true, result: { absent: true }, receipt: rcpt };
    }
    if (op === 'seed') {
      rcpt = write(opts, rcpt, {
        phase: 'seed-uncertain',
        seedSha256: 'd'.repeat(64),
        pendingOperation: pend('seed'),
      });
      const users = {
        A: { id: 'user-a', email: rcpt.emails.A, name: `D08 ${RUN} A` },
        B: { id: 'user-b', email: rcpt.emails.B, name: `D08 ${RUN} B` },
      };
      const sess = (id, userId) => ({
        id,
        userId,
        state: 'valid',
        expiredAt: null,
      });
      const sessions = {
        A1: sess('s-a1', 'user-a'),
        A2: sess('s-a2', 'user-a'),
        B1: sess('s-b1', 'user-b'),
      };
      rcpt = write(opts, rcpt, {
        phase: 'seeded',
        pendingOperation: null,
        users,
        sessions,
      });
      return {
        ok: true,
        receipt: rcpt,
        result: {
          users,
          sessions: Object.fromEntries(
            Object.entries(sessions).map(([k, s]) => [
              k,
              { ...s, cookie: COOKIE[k] },
            ]),
          ),
        },
      };
    }
    if (op === 'verify') {
      return {
        ok: true,
        receipt: rcpt,
        result:
          request.mode === 'clean'
            ? { clean: true }
            : { sessions: rcpt.sessions },
      };
    }
    if (op === 'expire' || op === 'revoke') {
      const k = op === 'expire' ? 'A1' : 'B1';
      rcpt = write(opts, rcpt, {
        phase: 'session-uncertain',
        pendingOperation: pend(op, k),
      });
      const sessions = clone(rcpt.sessions);
      sessions[k] =
        op === 'expire'
          ? { ...sessions[k], state: 'expired', expiredAt: '2026-01-01' }
          : { ...sessions[k], state: 'revoked' };
      rcpt = write(opts, rcpt, {
        phase: prior.phase,
        pendingOperation: null,
        sessions,
      });
      return {
        ok: true,
        receipt: rcpt,
        result: {
          sessionKey: k,
          state: op === 'expire' ? 'expired' : 'revoked',
        },
      };
    }
    if (op === 'fault') {
      rcpt = write(opts, rcpt, {
        phase: 'fault-uncertain',
        pendingOperation: pend('fault'),
      });
      let ticket = null;
      const cb = await opts.onFaultLocked({
        observe: async () => ({ type: 'blocked' }),
        terminate: async () => ({ type: 'terminated' }),
        release: async () => ({ type: 'released' }),
        ...(opts.startStopOwner
          ? {
              startStopOwner: () =>
                (ticket = opts.startStopOwner({
                  originalScope: scope,
                  uncertainReceipt: rcpt,
                  operationId: rcpt.pendingOperation.operationId,
                  originalLock: opts.slotLock,
                  deadlineAt: 1e12,
                })),
            }
          : {}),
      });
      if (cb.kind === 'shutdown-transport') {
        if (cb.ticket !== ticket)
          return { ok: false, reason: 'shutdown-ticket-invalid', uncertain: true, receipt: rcpt };
        const done = await opts.completeShutdown({
          ticket,
          originalScope: scope,
          uncertainReceipt: rcpt,
          transportSettled: true,
        });
        if (done?.ok !== true || !done.lock)
          return { ok: false, reason: 'shutdown-incomplete', uncertain: true, receipt: rcpt };
        const witness = createShutdownWitness({
          operationId: rcpt.pendingOperation.operationId,
          kind: 'owner-stopped',
          proof: done.proof,
          originalLock: opts.slotLock,
          replacementLock: done.lock,
        });
        const next = { ...clone(rcpt), phase: 'disabled', pendingOperation: null, proofCodes: [...rcpt.proofCodes, 'owner-stopped'] };
        const w = opts.io.writeReceipt(rcpt, next, {
          slotLock: done.lock,
          deadlineAt: 1e12,
          now: () => 0,
          shutdownWitness: witness,
        });
        if (!w.ok) { return { ok: false, reason: 'receipt-unpersisted', uncertain: true, receipt: rcpt }; }
        return { ok: true, result: { kind: 'owner-stopped' }, receipt: w.receipt };
      }
      if (cb.kind !== 'released')
        return {
          ok: false,
          reason: 'fault-callback-invalid',
          uncertain: true,
          receipt: rcpt,
        };
      rcpt = write(opts, rcpt, { phase: prior.phase, pendingOperation: null });
      return { ok: true, result: { kind: cb.kind }, receipt: rcpt };
    }
    if (op === 'cleanup') {
      rcpt = write(opts, rcpt, {
        phase: 'cleanup-uncertain',
        pendingOperation: pend('cleanup'),
      });
      rcpt = write(opts, rcpt, { phase: 'complete', pendingOperation: null });
      return {
        ok: true,
        result: { cleaned: true, verified: true },
        receipt: rcpt,
      };
    }
    if (op === 'http')
      return { ok: true, result: { status: 403 }, receipt: rcpt };
    throw new Error('unscripted');
  };
  const io = {
    acquireLock: async () => {
      rec('lock');
      return lockObj();
    },
    receiptPath: () => RP,
    receiptFs: fs,
    readReceipt: async () => null,
    observeScope: () => {
      rec('observe');
      return (
        over.scope ?? {
          ok: true,
          mode: io.mode,
          owner: {},
          apiTarget: TARGET,
          namespaceUid: PLAN.namespaceUid,
        }
      );
    },
    mode: 'ordinary-disabled',
    fixtureIo: {},
    execFixture,
    runCli: async (a) => {
      rec(
        `cli:${a.action}${a.selected === true ? ':selected' : ''}${a.partialRollout ? ':partial' : ''}`,
      );
      assert.equal(lockHeld, false, 'outer lock must be released for CLI');
      io.mode =
        a.action === 'up' && a.selected === true
          ? 'selected-enabled'
          : 'ordinary-disabled';
      return over.cli?.(a) ?? { ok: true };
    },
    observeParked: async () => {
      rec('parked');
      return over.parked ?? { ok: true };
    },
    writeSelection: async (s) => {
      rec('selection');
      assert.deepEqual(Object.keys(s), [
        'version',
        'slotId',
        'alphaAccountId',
        'betaAccountId',
      ]);
      assert.equal(s.alphaAccountId, 'user-a');
      assert.equal(s.betaAccountId, 'user-b');
      return { ok: true };
    },
    prove: async (scope, fixture, pio) => {
      rec('prove');
      assert.equal(fixture.sessions.A2.cookie, COOKIE.A2);
      if (over.proveReason) return { ok: false, reason: over.proveReason };
      await pio.verifySessions();
      await pio.serviceHttp({ route: 'alpha' });
      await pio.expireA1();
      await pio.revokeB1();
      await pio.verifySessions();
      return { ok: true, cases: {} };
    },
    proofIo: {},
    faults: {
      borrower: async (h, c) => {
        rec('fault:borrower');
        assert.equal(c.cookie, COOKIE.A2);
        return { kind: 'released' };
      },
      shutdown: async (h, c) => {
        rec('fault:shutdown');
        assert.equal(c.scope.mode, 'selected-enabled');
        const ticket = h.startStopOwner();
        return over.shutdown ?? { kind: 'shutdown-transport', ticket };
      },
    },
    acquireA2Tag: async (c) => {
      rec('a2tag');
      assert.equal(c, COOKIE.A2);
      return { ok: over.a2tag ?? true };
    },
    startStopOwner: ({ originalLock }) => {
      rec('stop-start');
      originalLock.release();
      return Object.freeze({});
    },
    completeShutdown: async () => {
      rec('stop-complete');
      return (
        over.complete ?? { ok: true, lock: lockObj(), proof: { ...PROOF }, deadlineAt: 1e12 }
      );
    },
    probeA2: async () => {
      rec('probeA2');
      return over.probeA2 ?? true;
    },
    partialRollout: async () => {
      rec('partial');
      return over.partial ?? { observedPartial: true, parkedDisabled: true };
    },
    ordinaryChecks: async (s, c) => {
      rec('ordinary-checks');
      assert.equal(c.cookie, COOKIE.A2);
      return over.ordinary ?? { ok: true };
    },
    event: () => {},
    closeAll: async () => rec('closeAll'),
    ...(over.io ?? {}),
  };
  return { io, calls, fs };
}

test('happy path: ordered P2d sequence, receipt complete, nothing secret leaks', async () => {
  const h = harness();
  const out = await runNative(PLAN, h.io);
  assert.equal(out.status, 'PASS');
  assert.deepEqual(out.completed, [...STEPS]);
  assert.equal(out.phase, 'complete');
  const order = h.calls.filter((c) =>
    /^(exec|cli|prove|fault|partial|ordinary)/.test(c),
  );
  assert.deepEqual(order, [
    'exec:preflight',
    'exec:seed',
    'cli:stop',
    'cli:up:selected',
    'prove',
    'exec:verify:sessions',
    'exec:http',
    'exec:expire',
    'exec:revoke',
    'exec:verify:sessions',
    'exec:fault',
    'fault:borrower',
    'exec:fault',
    'fault:shutdown',
    'cli:up:selected:partial',
    'partial',
    'cli:up',
    'ordinary-checks',
    'exec:cleanup',
    'exec:verify:clean',
  ]);
  assert.ok(h.calls.indexOf('exec:expire') < h.calls.indexOf('exec:fault'));
  assert.equal(h.calls.at(-1), 'closeAll');
  const dump = JSON.stringify(out) + [...h.fs.files.values()].join('');
  assert.doesNotMatch(dump, /SECRET|cookie|token/i);
});

test('authorization: refuses before any IO without the exact absolute env value / extra args / adapters', async () => {
  const spies = { read: 0, io: 0 };
  const deps = {
    readPlan: () => (spies.read++, { ok: true, plan: PLAN }),
    createIo: () => (spies.io++, harness().io),
  };
  for (const input of [
    { env: {}, argv: [] },
    { env: { [ENV_PLAN]: 'relative/plan.json' }, argv: [] },
    { env: { [ENV_PLAN]: '/abs/plan.json' }, argv: ['--yes'] },
    { env: { OTHER: '/abs/plan.json' }, argv: [] },
  ]) {
    const r = await main(input, deps);
    assert.equal(r.status, 'REFUSED');
    assert.equal(r.reason, 'authorization-missing');
  }
  const bad = await main(
    { env: { [ENV_PLAN]: '/abs/p.json' }, argv: [] },
    { ...deps, readPlan: () => ({ ok: false, reason: 'plan-keys' }) },
  );
  assert.equal(bad.reason, 'plan-keys');
  assert.equal(spies.io, 0);
});

test('import has no side effects and is not a direct invocation', async () => {
  const writes = [];
  const orig = process.stdout.write;
  const code = process.exitCode;
  process.stdout.write = (c) => (writes.push(String(c)), true);
  try {
    await import(`./d08-native.mjs?again=${Date.now()}`);
  } finally {
    process.stdout.write = orig;
  }
  assert.deepEqual(writes, []);
  assert.equal(process.exitCode, code);
  assert.equal(
    isDirectInvocation(
      new URL('./d08-native.mjs', import.meta.url).href,
      fileURLToPath(import.meta.url),
    ),
    false,
  );
  assert.equal(isDirectInvocation('file:///x', undefined), false);
});

test('unknown ownership / scope refusal: no receipt, no exec, no CLI', async () => {
  const h = harness({ scope: { ok: false, reason: 'owner-mismatch' } });
  const out = await runNative(PLAN, h.io);
  assert.equal(out.status, 'STOPPED');
  assert.equal(out.reason, 'owner-mismatch');
  assert.equal(h.fs.files.size, 0);
  assert.equal(
    h.calls.some((c) => /^(exec|cli)/.test(c)),
    false,
  );
});

test('wrong initial mode (selected) refuses before receipt', async () => {
  const h = harness();
  h.io.mode = 'selected-enabled';
  const out = await runNative(PLAN, h.io);
  assert.equal(out.reason, 'mode-mismatch');
  assert.equal(h.fs.files.size, 0);
});

test('lost seed ack: uncertain stop, no park/launch/cleanup/retry', async () => {
  let seeds = 0;
  const h = harness({
    exec: (req) =>
      req.op === 'seed'
        ? (seeds++, { ok: false, reason: 'ack-lost', uncertain: true })
        : undefined,
  });
  const out = await runNative(PLAN, h.io);
  assert.equal(out.status, 'STOPPED');
  assert.equal(out.uncertain, true);
  assert.equal(seeds, 1);
  assert.equal(
    h.calls.some((c) => c.startsWith('cli')),
    false,
  );
  assert.equal(h.calls.includes('exec:cleanup'), false);
  assert.equal(h.calls.at(-1), 'closeAll');
});

test('lost revoke ack mid-proof: stop retained, no later step or cleanup', async () => {
  const h = harness({
    exec: (req) =>
      req.op === 'revoke'
        ? { ok: false, reason: 'ack-lost', uncertain: true }
        : undefined,
  });
  h.io.prove = async (s, f, pio) => {
    await pio.verifySessions();
    try {
      await pio.revokeB1();
    } catch {
      return { ok: false, reason: 'callback-failed' };
    }
    return { ok: true };
  };
  const out = await runNative(PLAN, h.io);
  assert.equal(out.status, 'STOPPED');
  assert.equal(out.reason, 'callback-failed');
  assert.equal(
    h.calls.some((c) => /fault|partial|cleanup/.test(c)),
    false,
  );
  assert.equal(out.completed.includes('http-browser-proof'), false);
});

test('unobserved/failed proof is never PASS and does not proceed to faults', async () => {
  const h = harness({ proveReason: 'rsc-unobserved' });
  const out = await runNative(PLAN, h.io);
  assert.equal(out.status, 'STOPPED');
  assert.equal(out.reason, 'rsc-unobserved');
  assert.equal(
    h.calls.some((c) => /fault|cleanup|partial/.test(c)),
    false,
  );
});

test('deliberate shutdown requires positive transport + settlement; replacement lock adopted', async () => {
  for (const o of [
    { shutdown: { kind: 'released' } },
    { shutdown: { kind: 'shutdown-transport', ticket: Object.freeze({}) } },
    { complete: { ok: false, reason: 'drain-unproved' } },
    { complete: { ok: true, lock: null, proof: PROOF, deadlineAt: 1e12 } },
    { complete: { ok: true, lock: { isHeld: () => true, slotId: 'dev-7', registryRoot: '/reg' }, proof: { ...PROOF, drainOrder: false }, deadlineAt: 1e12 } },
  ]) {
    const h = harness(o);
    const out = await runNative(PLAN, h.io);
    assert.equal(out.status, 'STOPPED', JSON.stringify(o));
    assert.equal(out.uncertain, true);
    assert.equal(h.calls.includes('exec:cleanup'), false);
    assert.equal(out.completed.includes('a5-shutdown-fault'), false);
  }
  const h = harness();
  const out = await runNative(PLAN, h.io);
  assert.equal(out.status, 'PASS');
  assert.ok(h.calls.indexOf('a2tag') < h.calls.indexOf('fault:borrower'));
  assert.ok(h.calls.indexOf('stop-start') < h.calls.indexOf('stop-complete'));
  assert.equal(h.calls.includes('parked-after-shutdown'), false);
  const miss = harness({ a2tag: false });
  assert.equal((await runNative(PLAN, miss.io)).reason, 'a2-tag');
  assert.equal(miss.calls.includes('exec:fault'), false);
});

test('A2 must be positive after borrower fault', async () => {
  const h = harness({ probeA2: false });
  const out = await runNative(PLAN, h.io);
  assert.equal(out.reason, 'a2-after-fault');
  assert.equal(h.calls.includes('exec:cleanup'), false);
});

test('partial rollout unobserved twice is NOT RUN (one retry), never fabricated PASS', async () => {
  const h = harness({
    partial: { observedPartial: false, parkedDisabled: true },
  });
  const out = await runNative(PLAN, h.io);
  assert.equal(out.status, 'PARTIAL');
  assert.deepEqual(out.notRun, ['partial-rollout']);
  assert.equal(out.completed.includes('partial-rollout'), false);
  assert.equal(h.calls.filter((c) => c === 'partial').length, 2);
  const unparked = harness({
    partial: { observedPartial: true, parkedDisabled: false },
  });
  assert.equal(
    (await runNative(PLAN, unparked.io)).reason,
    'partial-park-unproved',
  );
});

test('ordinary restart check failure stops before cleanup', async () => {
  const h = harness({ ordinary: { ok: false } });
  const out = await runNative(PLAN, h.io);
  assert.equal(out.reason, 'ordinary-restart-checks');
  assert.equal(h.calls.includes('exec:cleanup'), false);
});

test('existing non-complete receipt refuses with no mutation; complete repeats read-only verify only', async () => {
  const h = harness({
    io: { readReceipt: async () => ({ phase: 'seed-uncertain', runId: RUN }) },
  });
  const out = await runNative(PLAN, h.io);
  assert.equal(out.reason, 'receipt-exists');
  assert.equal(out.uncertain, true);
  assert.equal(
    h.calls.some((c) => /^(exec|cli)/.test(c)),
    false,
  );

  // Build a genuinely complete receipt via the happy path, then repeat.
  const first = harness();
  await runNative(PLAN, first.io);
  const complete = JSON.parse([...first.fs.files.values()][0]);
  const again = harness({ io: { readReceipt: async () => complete } });
  const r = await runNative(PLAN, again.io);
  assert.equal(r.status, 'ABSENCE_VERIFIED');
  assert.equal(r.ok, false);
  assert.equal(exitCodeFor(r.status), 3);
  assert.equal(exitCodeFor('PASS'), 0);
  assert.equal(exitCodeFor('PARTIAL'), 2);
  assert.equal(exitCodeFor('STOPPED'), 1);
  assert.deepEqual(
    again.calls.filter((c) => /^(exec|cli)/.test(c)),
    ['exec:verify:clean'],
  );
  assert.equal(writeRunReceipt.length >= 2, true);
});

test('lock acquisition failure stops with no effect', async () => {
  const h = harness({
    io: {
      acquireLock: async () => {
        throw new Error('busy');
      },
    },
  });
  const out = await runNative(PLAN, h.io);
  assert.equal(out.reason, 'slot-lock');
  assert.equal(
    h.calls.some((c) => /^(exec|cli|observe)/.test(c)),
    false,
  );
});

test('dbOp creates one deadlineAt=now+30000 before observation; same value and same clock to scope and exec', async () => {
  let t = 5_000;
  const clock = () => t;
  const seen = [];
  const h = harness({
    exec: (request, opts) => {
      if (request.op !== 'preflight') return undefined;
      seen.push(['exec', opts.deadlineAt, opts.io.now === clock]);
      opts.io.observe(opts.deadlineAt);
      return undefined;
    },
  });
  const base = h.io.observeScope;
  h.io.now = clock;
  h.io.fixtureIo = { now: clock };
  h.io.observeScope = (plan, deadlineAt) => {
    seen.push(['observe', deadlineAt]);
    t += 10;
    return base(plan);
  };
  await runNative(PLAN, h.io);
  const pre = seen.filter(
    (s, i) =>
      s[0] === 'exec' || seen[i + 1]?.[0] === 'exec' || s[0] === 'observe',
  );
  const execIdx = seen.findIndex((s) => s[0] === 'exec');
  assert.ok(execIdx > 0);
  // The observation immediately before exec and the observe through the exec io
  // carry the exec deadline, which is clock-at-op-start + 30000.
  const dl = seen[execIdx][1];
  assert.equal(Number.isFinite(dl), true);
  assert.equal(seen[execIdx - 1][1], dl);
  assert.equal(seen[execIdx + 1][1], dl);
  assert.equal(seen[execIdx][2], true);
  assert.ok(pre.length > 0);
  assert.equal((dl - 30_000) % 10, 0);
});

test('runner refuses a different clock for runner and fixtureIo', async () => {
  const h = harness();
  h.io.now = () => 1;
  h.io.fixtureIo = { now: () => 1 };
  const out = await runNative(PLAN, h.io);
  assert.equal(out.reason, 'clock-mismatch');
  assert.equal(
    h.calls.some((c) => /^(exec|cli|observe)/.test(c)),
    false,
  );
});

test('main default factory: valid private plan reaches the real adapter first read-only gate; missing plan touches no IO', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'd08-main-plan-'));
  try {
    const planPath = join(dir, 'plan.json');
    writeFileSync(planPath, JSON.stringify(PLAN), { mode: 0o600 });
    chmodSync(planPath, 0o600);
    const prims = { sync: [], locks: [], children: 0, fetches: 0 };
    const ioDeps = {
      spawnSync: (file, args) => {
        prims.sync.push([file, ...args]);
        // wrong checkout head: scope observation must refuse at the git gate
        return { status: 0, signal: null, stdout: `${'b'.repeat(40)}\n`, stderr: '' };
      },
      spawnChild: () => (prims.children++, null),
      fetch: async () => (prims.fetches++, new Response('')),
      now: () => 1000,
      checkoutRoot: PLAN.checkoutPath,
      realpathSync: (p) => p,
      fns: {
        liveDevRegistryRoot: () => '/reg/registry',
        acquireSlotOperationLock: (o) => {
          prims.locks.push(o);
          return { slotId: o.slotId, registryRoot: '/reg/registry', isHeld: () => true, release() {} };
        },
        defaultReceiptFs: () => ({
          readText: () => {
            const e = new Error('missing');
            e.reason = 'receipt-missing';
            throw e;
          },
        }),
      },
    };
    const out = await main({ env: { [ENV_PLAN]: planPath }, argv: [] }, { ioDeps });
    assert.equal(out.status, 'STOPPED');
    assert.equal(out.ok, false);
    assert.equal(exitCodeFor(out.status), 1);
    assert.deepEqual(prims.locks, [{ registryRoot: '/reg/registry', slotId: 'dev-7', tryOnly: true }]);
    assert.ok(prims.sync.length >= 1);
    assert.ok(prims.sync.every((c) => c[0] === 'git'), 'only read-only git before the first gate refusal');
    assert.equal(prims.children, 0, 'no native entry / CLI / log child');
    assert.equal(prims.fetches, 0);
    // missing/invalid plan: no adapter construction, no primitive touched
    const before = prims.sync.length;
    for (const env of [{}, { [ENV_PLAN]: join(dir, 'missing.json') }]) {
      const r = await main({ env, argv: [] }, { ioDeps });
      assert.equal(r.status, 'REFUSED');
    }
    writeFileSync(join(dir, 'open.json'), JSON.stringify(PLAN), { mode: 0o644 });
    chmodSync(join(dir, 'open.json'), 0o644);
    assert.equal((await main({ env: { [ENV_PLAN]: join(dir, 'open.json') }, argv: [] }, { ioDeps })).status, 'REFUSED');
    assert.equal(prims.sync.length, before);
    assert.equal(prims.locks.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
