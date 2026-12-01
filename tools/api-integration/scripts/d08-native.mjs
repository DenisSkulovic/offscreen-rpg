/* global process */
/**
 * D08 E1 native qualification orchestrator (12 T04).
 *
 * SOURCE ONLY. Importing this module has no side effect; `main` runs only on
 * direct invocation AND with the exact owner authorization environment value.
 * Every effect (lock, observation, CLI, exec, browser, fetch, receipt files) is
 * an injected adapter, so offline tests use fakes only. The plan file is scope,
 * not a grant. Nothing here retries, recovers or cleans up after an uncertain
 * mutation: it retains the receipt and stops.
 */
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  execNativeFixture,
  observeNativeScope,
  OVERALL_DEADLINE_MS,
  readNativePlan,
  writeRunReceipt,
  initialRunReceipt,
  serializeReceipt,
  sameNativeTarget,
} from './d08-native-owner.mjs';
import { proveHttpAndBrowser } from './d08-native-browser.mjs';
import { createNativeIo } from './d08-native-io.mjs';

export const ENV_PLAN = 'OFFSCREEN_D08_QUALIFICATION_FILE';

/** Ordered static phase codes (also the only thing ever printed). */
export const STEPS = Object.freeze([
  'plan',
  'ordinary-scope',
  'receipt-planned',
  'absence',
  'seed',
  'park-after-seed',
  'selection-file',
  'selected-launch',
  'http-browser-proof',
  'a5-borrower-fault',
  'a5-shutdown-fault',
  'park-after-shutdown',
  'partial-rollout',
  'ordinary-restart',
  'cleanup',
  'verify-clean',
]);

class Stop extends Error {
  /** @param {string} reason @param {boolean} [uncertain] */
  constructor(reason, uncertain = false) {
    super(reason);
    this.reason = reason;
    this.uncertain = uncertain;
  }
}
const stop = (reason, uncertain = false) => {
  throw new Stop(reason, uncertain);
};
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** @param {string} metaUrl @param {string|undefined} argv1 */
export function isDirectInvocation(metaUrl, argv1) {
  if (typeof argv1 !== 'string' || argv1 === '') return false;
  try {
    return metaUrl === pathToFileURL(realpathSync(argv1)).href;
  } catch {
    return false;
  }
}

/**
 * Orchestrates the full P2d sequence over injected `io`.
 *
 * `io`: `acquireLock()`, `receiptPath(plan)`, `receiptFs`, `readReceipt()`
 * (null|receipt), `scopeIo` (observeNativeScope adapters), `fixtureIo`
 * (execNativeFixture adapters without writeReceipt), `execFixture?`,
 * `runCli({action:'up'|'stop', selected})`, `writeSelection(selection)`,
 * `observeParked()`, `faults.borrower(handle,{cookie})`,
 * `faults.shutdown(handle,{cookie,stopOwner})`, `probeA2(scope,cookie)`,
 * `partialRollout(scope)`, `ordinaryChecks(scope,{cookie})`,
 * `proofIo` (fetch/chromium/serviceHttp passthrough), `event(code)`,
 * `closeAll()`.
 *
 * @param {Record<string, any>} plan
 * @param {Record<string, any>} io
 */
export async function runNative(plan, io) {
  const completed = [];
  const notRun = [];
  const ctx = { lock: null, receipt: null, fixture: null, scope: null };
  const mark = (code) => {
    completed.push(code);
    io.event?.(code);
  };
  const execFixture = io.execFixture ?? execNativeFixture;
  // One injected monotonic clock shared by runner, scope and host (C4).
  const clock = io.now ?? io.fixtureIo?.now ?? (() => performance.now());
  const clockBad =
    (io.now && io.fixtureIo?.now && io.now !== io.fixtureIo.now) ||
    (io.scopeIo?.now && io.scopeIo.now !== clock);
  const observeScope = (deadlineAt) =>
    io.observeScope
      ? io.observeScope(plan, deadlineAt)
      : observeNativeScope(plan, { ...io.scopeIo, now: clock }, deadlineAt);
  const receiptPath = io.receiptPath(plan);
  const persist = (prior, next, opts = {}) => {
    // Only the currently adopted held lock may write; a supplied lock must be it.
    if (!ctx.lock || (opts.slotLock !== undefined && opts.slotLock !== ctx.lock))
      return { ok: false, reason: 'slot-lock' };
    const w = writeRunReceipt(receiptPath, prior, next, {
      ...opts,
      fs: io.receiptFs,
      slotLock: ctx.lock,
    });
    if (w?.ok && w.receipt) ctx.receipt = w.receipt;
    return w;
  };
  const transition = (phase) => {
    if (ctx.receipt.phase === phase) return;
    const w = persist(ctx.receipt, { ...ctx.receipt, phase });
    if (!w.ok) stop('receipt-unpersisted');
    ctx.receipt = w.receipt;
  };
  const take = async () => {
    try {
      ctx.lock = await io.acquireLock();
    } catch {
      return stop('slot-lock');
    }
    if (!ctx.lock || ctx.lock.isHeld?.() !== true) stop('slot-lock');
  };
  const release = () => {
    try {
      ctx.lock?.release?.();
    } catch {
      /* already released */
    }
    ctx.lock = null;
  };
  /** Release outer lock for a CLI that acquires it itself, then reacquire. */
  const withoutLock = async (fn) => {
    release();
    let r;
    try {
      r = await fn();
    } finally {
      await take();
    }
    return r;
  };
  const observe = (expectMode, deadlineAt) => {
    const scope = observeScope(deadlineAt);
    if (!scope.ok) return stop(scope.reason);
    if (expectMode && scope.mode !== expectMode) stop('mode-mismatch');
    ctx.scope = scope;
    return scope;
  };
  const execIo = () => ({
    ...io.fixtureIo,
    now: clock,
    observe: (deadlineAt) => observeScope(deadlineAt),
    writeReceipt: (p, n, o) => persist(p, n, o),
  });
  /** One gated fixture op: fresh scope, no retry, uncertainty retained. */
  const dbOp = async (request, expectMode, onFaultLocked, extra = {}) => {
    const deadlineAt = clock() + OVERALL_DEADLINE_MS;
    const scope = observe(expectMode, deadlineAt);
    const r = await execFixture(scope, request, {
      deadlineAt,
      plan,
      receiptPath,
      priorReceipt: ctx.receipt,
      slotLock: ctx.lock,
      io: execIo(),
      ...(onFaultLocked ? { onFaultLocked } : {}),
      ...extra,
    });
    if (r?.receipt) ctx.receipt = r.receipt;
    if (!r?.ok) return stop(r?.reason ?? 'exec-failed', r?.uncertain === true);
    return r.result;
  };
  const parked = async () => {
    await withoutLock(() => io.runCli({ action: 'stop' }));
    const p = await io.observeParked();
    if (p?.ok !== true) stop('park-unproved');
  };

  let outcome;
  try {
    if (clockBad) stop('clock-mismatch');
    await take();
    // Existing receipt: only a complete one may repeat read-only absence proof.
    const existing = await io.readReceipt();
    if (existing !== null && existing !== undefined) {
      if (existing.phase !== 'complete' || existing.runId !== plan.runId)
        stop('receipt-exists', true);
      ctx.receipt = existing;
      await dbOp({ op: 'verify', mode: 'clean' });
      mark('verify-clean');
      return done('ABSENCE_VERIFIED', null);
    }
    mark('plan');

    observe('ordinary-disabled');
    mark('ordinary-scope');
    const created = persist(null, initialRunReceipt(plan));
    if (!created.ok) stop('receipt-create');
    ctx.receipt = created.receipt;
    mark('receipt-planned');

    await dbOp({ op: 'preflight' }, 'ordinary-disabled');
    mark('absence');
    const seed = await dbOp({ op: 'seed' }, 'ordinary-disabled');
    const cookies = {};
    for (const k of ['A1', 'A2', 'B1']) {
      const c = seed?.sessions?.[k]?.cookie;
      if (typeof c !== 'string' || c === '') stop('seed-cookie-missing', true);
      cookies[k] = c;
    }
    ctx.fixture = Object.freeze({
      sessions: Object.freeze({
        A1: Object.freeze({ cookie: cookies.A1 }),
        A2: Object.freeze({ cookie: cookies.A2 }),
        B1: Object.freeze({ cookie: cookies.B1 }),
      }),
    });
    mark('seed');

    await parked();
    transition('parked');
    mark('park-after-seed');

    const users = ctx.receipt.users;
    const selection = {
      version: 1,
      slotId: plan.slotId,
      alphaAccountId: users.A.id,
      betaAccountId: users.B.id,
    };
    const sel = await io.writeSelection(selection);
    if (!sel?.ok) stop('selection-file');
    mark('selection-file');

    await withoutLock(() => io.runCli({ action: 'up', selected: true }));
    observe('selected-enabled');
    transition('enabled');
    mark('selected-launch');

    const serviceHttp = async (http) => {
      const r = await dbOp({ op: 'http', http }, ctx.scope?.mode);
      return { ok: true, result: r };
    };
    // All valid + both C2 proofs, then orchestrator-admitted expiry/revocation.
    const verifySessions = async () => {
      const r = await dbOp(
        { op: 'verify', mode: 'sessions' },
        'selected-enabled',
      );
      return { ok: true, sessions: r.sessions };
    };
    const proof = await (io.prove ?? proveHttpAndBrowser)(
      observe('selected-enabled'),
      {
        ...ctx.fixture,
        viewerIds: { A: users.A.id, B: users.B.id },
      },
      {
        ...io.proofIo,
        verifySessions,
        expireA1: async () => {
          const r = await dbOp(
            { op: 'expire', sessionKey: 'A1' },
            'selected-enabled',
          );
          return { ok: true, sessionKey: r.sessionKey, state: r.state };
        },
        revokeB1: async () => {
          const r = await dbOp(
            { op: 'revoke', sessionKey: 'B1' },
            'selected-enabled',
          );
          return { ok: true, sessionKey: r.sessionKey, state: r.state };
        },
        serviceHttp,
      },
    );
    if (proof?.ok !== true) stop(proof?.reason ?? 'proof-failed');
    mark('http-browser-proof');

    const a2 = ctx.fixture.sessions.A2.cookie;
    const borrower = async (handle) => {
      const r = await io.faults.borrower(handle, { cookie: a2 });
      return isObj(r) && r.kind === 'released' ? r : { kind: 'invalid' };
    };
    // Faults refuse without the actual A2 tag; acquire it from the real me.
    if ((await io.acquireA2Tag(a2))?.ok !== true) stop('a2-tag');
    await dbOp({ op: 'fault' }, 'selected-enabled', borrower);
    if ((await io.probeA2(observe('selected-enabled'), a2)) !== true)
      stop('a2-after-fault');
    mark('a5-borrower-fault');

    // Deliberate stop (C7 two-stage): callback returns only the transport
    // ticket; host finishes transport, then completeShutdown settles.
    const shutdown = async (handle) => {
      const r = await io.faults.shutdown(handle, {
        cookie: a2,
        scope: ctx.scope,
      });
      return isObj(r) && r.kind === 'shutdown-transport' && r.ticket
        ? { kind: 'shutdown-transport', ticket: r.ticket }
        : { kind: 'invalid' };
    };
    const startStopOwner = (input) => {
      // Synchronous, bounded, read-only checks before the original lock goes.
      if (
        !ctx.lock ||
        input?.originalLock !== ctx.lock ||
        ctx.lock.isHeld?.() !== true
      )
        throw new Error('shutdown-lock');
      const disk = io.receiptFs.readText(receiptPath);
      if (disk !== serializeReceipt(input.uncertainReceipt))
        throw new Error('shutdown-receipt');
      const fresh = observeScope(input.deadlineAt);
      if (
        !fresh.ok ||
        !sameNativeTarget(fresh.apiTarget, input.originalScope?.apiTarget) ||
        fresh.mode !== 'selected-enabled'
      )
        throw new Error('shutdown-identity');
      const ticket = io.startStopOwner(input);
      ctx.lock = null; // original lock is released by the owner stop initiation
      return ticket;
    };
    const completeShutdown = async (input) => {
      const done = await io.completeShutdown(input);
      if (done?.ok === true && done.lock) ctx.lock = done.lock; // adopt B
      return done;
    };
    await dbOp({ op: 'fault' }, 'selected-enabled', shutdown, {
      startStopOwner,
      completeShutdown,
    });
    if (ctx.receipt?.phase !== 'disabled' || !ctx.lock) stop('shutdown-unsettled', true);
    mark('a5-shutdown-fault');
    mark('park-after-shutdown');

    // Partial rollout contrast: same user IDs, no new sessions, one retry.
    let partial = null;
    for (let attempt = 0; attempt < 2 && partial !== 'observed'; attempt++) {
      const r = await withoutLock(() =>
        io.runCli({ action: 'up', selected: true, partialRollout: true }),
      );
      const p = await io.partialRollout(r);
      if (p?.parkedDisabled !== true) stop('partial-park-unproved');
      partial = p.observedPartial === true ? 'observed' : 'unobserved';
    }
    if (partial === 'observed') mark('partial-rollout');
    else notRun.push('partial-rollout');
    transition('disabled');

    // Ordinary restart with retained valid A2.
    await withoutLock(() => io.runCli({ action: 'up', selected: false }));
    const ord = observe('ordinary-disabled');
    const oc = await io.ordinaryChecks(ord, { cookie: a2, serviceHttp });
    if (oc?.ok !== true) stop('ordinary-restart-checks');
    mark('ordinary-restart');

    await dbOp({ op: 'cleanup' }, 'ordinary-disabled');
    mark('cleanup');
    await dbOp({ op: 'verify', mode: 'clean' }, 'ordinary-disabled');
    mark('verify-clean');
    const full =
      notRun.length === 0 &&
      STEPS.every((c) => completed.includes(c)) &&
      ctx.receipt?.phase === 'complete';
    outcome = done(full ? 'PASS' : notRun.length > 0 ? 'PARTIAL' : 'STOPPED', full || notRun.length > 0 ? null : 'proof-incomplete');
  } catch (error) {
    outcome = done(
      'STOPPED',
      error instanceof Stop ? error.reason : 'orchestrator-fault',
      error instanceof Stop ? error.uncertain : true,
    );
  } finally {
    try {
      await io.closeAll?.();
    } catch {
      /* best effort; nothing destructive */
    }
    release();
  }
  return outcome;

  /** Static codes only; never cookies, tokens, IDs or e-mails. */
  function done(status, reason, uncertain = false) {
    return {
      ok: status === 'PASS',
      status,
      reason,
      uncertain,
      completed: [...completed],
      notRun: [...notRun],
      phase: ctx.receipt?.phase ?? null,
    };
  }
}

/** Exit status: only a full all-proof PASS is 0. */
export function exitCodeFor(status) {
  if (status === 'PASS') return 0;
  if (status === 'PARTIAL') return 2;
  if (status === 'ABSENCE_VERIFIED') return 3;
  return 1;
}

/**
 * Entry. Refuses with no IO unless the exact owner-authorization environment
 * value (absolute plan path) is present and no extra arguments are given.
 * The default factory is the real `createNativeIo`, built only after a valid
 * private plan; `deps.createIo` / `deps.ioDeps` are offline primitive seams.
 *
 * @param {{env?: Record<string,string|undefined>, argv?: string[]}} input
 * @param {{createIo?: Function, readPlan?: Function, ioDeps?: Record<string, any>}} [deps]
 */
export async function main(input, deps = {}) {
  const env = input?.env ?? {};
  const argv = input?.argv ?? [];
  const path = env[ENV_PLAN];
  if (argv.length !== 0 || typeof path !== 'string' || !path.startsWith('/'))
    return { ok: false, status: 'REFUSED', reason: 'authorization-missing' };
  const read = (deps.readPlan ?? readNativePlan)(path);
  if (!read?.ok)
    return {
      ok: false,
      status: 'REFUSED',
      reason: read?.reason ?? 'plan-invalid',
    };
  const createIo = deps.createIo ?? ((p) => createNativeIo(p, deps.ioDeps));
  let io;
  try {
    io = await createIo(read.plan);
  } catch {
    return { ok: false, status: 'REFUSED', reason: 'io-unavailable' };
  }
  return runNative(read.plan, io);
}

if (isDirectInvocation(import.meta.url, process.argv[1])) {
  main({ env: process.env, argv: process.argv.slice(2) }).then(
    (r) => {
      process.stdout.write(
        `${JSON.stringify({ status: r.status, reason: r.reason ?? null })}\n`,
      );
      process.exitCode = exitCodeFor(r.status);
    },
    () => {
      process.exitCode = 1;
    },
  );
}
