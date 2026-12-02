// D06 E1 fixed qualification runner and CLI (14 T03; CONSTRUCTION 5.1, 5.2, 5.3, 6). Not a test file: nothing runs on
// import and the ordinary test glob never matches it. Direct execution (and only direct execution) parses the exact
// documented arguments and runs the SQL-only suite through the fixed table below; transport/recovery/joint are
// unavailable here and fail closed before any effect. No module path is accepted from the CLI.
import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import process from 'node:process';
import {
  clearTimeout as nodeClearTimeout,
  setTimeout as nodeSetTimeout,
} from 'node:timers';
import { URL, fileURLToPath } from 'node:url';
import {
  admitTarget,
  defaultProc,
  readLeaseRecord,
  validateManifest,
} from './story-execution-fixture/target.mjs';
import { installDatabase } from './story-execution-fixture/database.mjs';
import {
  boundedCall,
  createCredentialSnapshot,
} from './story-execution-fixture/cli-custody.mjs';
import { createScenarioRouter } from './story-execution-fixture/scenario-router.mjs';
import { acquireNativeResources } from './story-execution-fixture/native-admission.mjs';

export const SUITE_MODULES = Object.freeze({
  sql: './story-execution-fixture/sql-suite.mjs',
  transport: './story-execution-fixture/native-suite.mjs',
  recovery: './story-execution-fixture/native-suite.mjs',
  joint: './story-execution-fixture/native-suite.mjs',
});
const TERMINAL = new Set([
  'completed',
  'failed',
  'cancelled',
  'terminated',
  'timed-out',
]);
export const CLEANUP_DEADLINE_MS = 60_000;
export const RPC_CAP_MS = 5_000;

/**
 * Suite-owned remote Run inventory shared by relay, direct and proof-only starts: one entry per physical submission
 * attempt (a repeated reservation for the same Workflow ID is a NEW entry; earlier evidence is never overwritten).
 * The original start bytes are retained privately (detached copy) and are never journaled; the journal carries only
 * the safe descriptor and the start digest. Ownership is established only here (and by exact verification against
 * these original bytes), never by a caller-supplied descriptor or history.
 */
export function createInventory(journal) {
  const entries = [];
  const pending = new Set(); // actual start promises until real settlement
  const inv = {
    entries,
    pending,
    /** True once an outcome could not be journaled after submission: in-memory ownership kept, no further work. */
    latched: false,
    /** Journal the exact intent BEFORE the actual start is sent. A journal failure throws and records nothing. */
    recordIntent(desc, { startBytes = null } = {}) {
      const bytes = startBytes === null ? null : Buffer.from(startBytes);
      const safe = Object.freeze({
        ...desc,
        ...(bytes === null
          ? {}
          : { startSha: createHash('sha256').update(bytes).digest('hex') }),
      });
      const seq = journal.intent('start', safe);
      const e = {
        seq,
        desc: safe,
        startBytes: bytes,
        outcome: null,
        runId: null,
      };
      entries.push(e);
      return e;
    },
    /** In-memory ownership first (an accepted Run ID is never lost), then the journal; a journal failure latches. */
    settle(e, outcome, runId = null) {
      if (!['accepted', 'duplicate', 'not-sent', 'unknown'].includes(outcome))
        throw new TypeError('outcome invalid');
      e.outcome = outcome;
      if (outcome === 'accepted') e.runId = runId;
      try {
        journal.outcome(e.seq, 'start', { outcome, runId: e.runId });
      } catch {
        inv.latched = true;
      }
    },
    /** A Run found by bounded discovery AND independently verified against this entry's original intent. */
    adopt(e, runId) {
      if (e.runId !== null || typeof runId !== 'string')
        return e.runId === runId;
      e.runId = runId;
      try {
        journal.outcome(
          journal.intent('adopt', { workflowId: e.desc.workflowId, runId }),
          'adopt',
          {},
        );
      } catch {
        inv.latched = true;
      }
      return true;
    },
    /** Track the actual start promise until it truly settles. */
    track(promise) {
      const t = promise.then(
        () => undefined,
        () => undefined,
      );
      pending.add(t);
      void t.then(() => pending.delete(t));
      return promise;
    },
    entriesFor: (workflowId) =>
      entries.filter((e) => e.desc.workflowId === workflowId),
    ownerOf: (workflowId, runId) =>
      entries.find(
        (e) => e.runId === runId && e.desc.workflowId === workflowId,
      ) ?? null,
  };
  return inv;
}

/** Real timers for the cleanup observation window; tests inject a deterministic pair. */
export const REAL_TIMERS = Object.freeze({
  setTimer: (fn, ms) => nodeSetTimeout(fn, ms),
  clearTimer: (t) => nodeClearTimeout(t),
});

/**
 * Tracked native shutdown (CONSTRUCTION 5.3). ONE absolute cleanup deadline (`deadlineMs`, 60 s) is fixed on entry;
 * the remaining budget is rechecked before EVERY remote operation and no new remote action starts after expiry.
 * `ops` is injected: latchNoNewWork(), awaitBorrowers(), awaitGeneration() (pending generation acquisition),
 * describe(workflowId,runId,ms)->{status,verified}, terminate(workflowId,runId), stopLocal() (owned generation, only
 * after its borrowers truly settled), closeLocal(), pause(ms). Every independent action is attempted despite an
 * earlier failure. A timeout or failure is recorded as unresolved and is never settlement. Remote Run terminal proof
 * is kept apart from local Worker/RPC settlement; an unverified, foreign, continued or unknown Run is never
 * terminated and stays unresolved. This function reports a settlement RESULT only: it never writes a lease. The
 * outer CLI owns the final lease disposition across every local and remote resource.
 */
export async function trackedShutdown({
  inventory,
  ops,
  journal,
  now = Date.now,
  timers = REAL_TIMERS,
  deadlineMs = CLEANUP_DEADLINE_MS,
  canTerminate = false,
}) {
  const end = now() + deadlineMs;
  const remaining = () => Math.max(0, end - now());
  const unresolved = [];
  const mark = (scope, why, seq = null) =>
    unresolved.push(Object.freeze({ scope, why, seq }));
  // One bounded step. Expired budget => the action is NOT started. Returns {state, value}.
  const step = async (scope, why, fn, capMs = Infinity) => {
    if (remaining() <= 0) {
      mark(scope, `${why}:expired`);
      return { state: 'expired' };
    }
    const r = await boundedCall(fn, Math.min(capMs, remaining()), timers);
    if (r.state !== 'ok') mark(scope, `${why}:${r.state}`);
    return r;
  };
  const wait =
    ops.pause ?? ((ms) => new Promise((r) => timers.setTimer(r, ms)));

  await step('local', 'latch', () => ops.latchNoNewWork());
  const borrowers = await step('local', 'borrowers', () =>
    ops.awaitBorrowers?.(),
  );
  const generation = await step('local', 'generation-acquisition', () =>
    ops.awaitGeneration?.(),
  );

  const verifiedRuns = new Set(); // one physical Run is verified/terminated once; every attempt keeps its evidence
  for (const e of inventory.entries) {
    if (e.outcome === 'not-sent') continue;
    if (e.runId === null && typeof ops.discover === 'function') {
      // Unknown/duplicate: bounded discovery of the ORIGINAL journaled Workflow ID only; the candidate is then
      // independently verified below. Not-found/unavailable/mismatch stays unresolved (never dismissed).
      const found = await step(
        'remote',
        'discover',
        () => ops.discover(e, end),
        2 * RPC_CAP_MS,
      );
      if (found.state === 'ok' && typeof found.value?.runId === 'string')
        inventory.adopt?.(e, found.value.runId);
    }
    if (e.runId === null) {
      mark('remote', 'no-known-run', e.seq); // unknown/duplicate: not dismissed
      continue;
    }
    const physical = `${e.desc.workflowId}/${e.runId}`;
    if (verifiedRuns.has(physical)) continue;
    verifiedRuns.add(physical);
    const w = e.desc.workflowId;
    const described = async () => {
      const r = await step(
        'remote',
        `describe`,
        () => ops.describe(w, e.runId, Math.min(RPC_CAP_MS, remaining()), end),
        RPC_CAP_MS,
      );
      return r.state === 'ok' ? r.value : null;
    };
    const before = unresolved.length;
    let state = await described();
    if (
      state?.verified === true &&
      state.status === 'running' &&
      canTerminate &&
      remaining() > 0
    ) {
      const seq = journal.intent('terminate', {
        workflowId: w,
        runId: e.runId,
      });
      const t = await step(
        'remote',
        'terminate',
        () => ops.terminate(w, e.runId, end), // at most once, no blind retry
        RPC_CAP_MS,
      );
      if (t.state === 'ok') journal.outcome(seq, 'terminate', {});
      while (
        t.state === 'ok' &&
        remaining() > 0 &&
        state?.status === 'running'
      ) {
        await boundedCall(
          () => wait(Math.min(250, remaining())),
          remaining(),
          timers,
        );
        state = await described();
      }
    }
    if (
      unresolved.length === before &&
      !(state?.verified === true && TERMINAL.has(state.status))
    )
      mark('remote', 'not-terminal', e.seq);
  }

  // Local close only after the respective borrowers truly settled; never underneath an unresolved borrower.
  if (borrowers.state === 'ok' && generation.state === 'ok') {
    const stopped = await step('local', 'stop-generation', () =>
      ops.stopLocal(),
    );
    if (stopped.state === 'ok')
      await step('local', 'close-local', () => ops.closeLocal());
  } else {
    mark('local', 'local-close-skipped-unsettled-borrowers');
  }

  const settled = unresolved.length === 0;
  journal.outcome(
    journal.intent('shutdown', { count: inventory.entries.length }),
    'shutdown',
    { settled, unresolved: unresolved.length },
  );
  return Object.freeze({
    settled,
    remoteSettled: !unresolved.some((u) => u.scope === 'remote'),
    localSettled: !unresolved.some((u) => u.scope === 'local'),
    unresolved: Object.freeze(unresolved),
  });
}

/** Run one scenario function against an already admitted composition; unconsumed arms or latches fail it. */
export async function runScenario({ run, ctx, controller }) {
  if (typeof run !== 'function')
    throw new TypeError('scenario function required');
  try {
    await run(ctx);
    controller.assertConsumed();
  } finally {
    controller.abort();
    await controller.drain();
  }
}

/** The only CLI-visible choice is the suite name; module paths come from the fixed table above. */
export function suiteModuleFor(suite) {
  if (!Object.hasOwn(SUITE_MODULES, suite))
    throw new TypeError('unknown suite');
  return SUITE_MODULES[suite];
}

const STATUS = Object.freeze({
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  TERMINATED: 'terminated',
  TIMED_OUT: 'timed-out',
  CONTINUED_AS_NEW: 'continued-as-new',
});

const FIRST_TYPE = 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED';
const toNum = (v) => Number(v?.toString?.() ?? v);
const text = (b) => (b ? Buffer.from(b).toString('utf8') : null);

/** Default raw start encoding: the SDK default data converter's single json/plain argument. */
export const encodeStartBytes = (args) =>
  Buffer.from(JSON.stringify(args), 'utf8');

/** Detached safe view of the first history event (no headers, no payload other than the raw start bytes). */
export function readFirstEvent(history) {
  const ev = history?.events?.[0];
  const a = ev?.workflowExecutionStartedEventAttributes;
  if (ev === undefined || a === undefined || a === null) return null;
  const payloads = a.input?.payloads ?? [];
  return Object.freeze({
    eventId: toNum(ev.eventId),
    started:
      ev.eventType === 1 ||
      ev.eventType === FIRST_TYPE ||
      ev.eventType === 'WorkflowExecutionStarted',
    workflowType: a.workflowType?.name ?? null,
    taskQueue: a.taskQueue?.name ?? null,
    firstExecutionRunId: a.firstExecutionRunId ?? null,
    originalExecutionRunId: a.originalExecutionRunId ?? null,
    continuedExecutionRunId: a.continuedExecutionRunId || null,
    payloadCount: payloads.length,
    encoding: text(payloads[0]?.metadata?.encoding),
    rawStartBytes:
      payloads.length === 1 && payloads[0]?.data
        ? Buffer.from(payloads[0].data)
        : null,
  });
}

/**
 * Verify an exact Run against its ORIGINAL journaled intent (CONSTRUCTION 5.3): descriptor type/queue, first-event
 * chain (event 1 STARTED, first and original Run equal the candidate, no continued/retry successor) and raw start
 * bytes equal to the retained original bytes. A known accepted Run ID must also match. Pure; returns a boolean.
 */
export function verifyAgainstIntent({ intent, workflowId, runId, first }) {
  if (!intent || intent.descriptor.workflowId !== workflowId) return false;
  if (intent.runId !== null && intent.runId !== runId) return false;
  if (first === null || first === undefined) return false;
  if (!Buffer.isBuffer(intent.startBytes)) return false;
  const d = intent.descriptor;
  return (
    first.eventId === 1 &&
    first.started === true &&
    first.workflowType === d.type &&
    first.taskQueue === d.queue &&
    first.firstExecutionRunId === runId &&
    first.originalExecutionRunId === runId &&
    first.continuedExecutionRunId === null &&
    first.payloadCount === 1 &&
    first.encoding === 'json/plain' &&
    first.rawStartBytes !== null &&
    Buffer.compare(first.rawStartBytes, intent.startBytes) === 0
  );
}

const FIRST_EVENT_FILTER = 1; // HISTORY_EVENT_FILTER_TYPE_ALL_EVENT, first page of one event only

/**
 * Real Temporal client adapter over an INJECTED @temporalio/client Client (opened only by the authorized runner) and
 * the SHARED trusted inventory. Exact handles only: followRuns false, no latest-Run ownership, no namespace-wide
 * operation, no history pagination (one bounded first-event read). Ownership comes only from inventory entries
 * (each recorded with its original intent and start bytes BEFORE the send) plus exact verification against them; a
 * caller-supplied descriptor or bytes may be compared with the trusted entry but never creates ownership. Nothing
 * connects here.
 */
export function createTemporalClientAdapter({
  client,
  inventory,
  namespace = null,
  namespaceId = null,
  encode = encodeStartBytes,
  now = Date.now,
  timers = REAL_TIMERS,
}) {
  if (inventory === undefined || inventory === null)
    throw new TypeError('adapter: the shared inventory is required');
  // ---- RPC budget: every SDK call is capped at RPC_CAP_MS clipped to the operation's ABSOLUTE deadline, carries the
  // SDK deadline and abort signal when the connection supports them, is refused once the deadline passed, and its
  // ACTUAL promise is tracked until it really settles (`settled()`), whatever the caller's raced view says.
  const actual = new Set();
  const track = (p) => {
    const t = p.then(
      () => undefined,
      () => undefined,
    );
    actual.add(t);
    void t.then(() => actual.delete(t));
  };
  const connection = client?.connection;
  async function rpc(deadlineAt, fn) {
    const left = Math.min(RPC_CAP_MS, deadlineAt - now());
    if (!(left > 0)) throw new Error('adapter: rpc budget expired');
    const ac = new globalThis.AbortController();
    let timer = null;
    const expiry = new Promise((_, reject) => {
      timer = timers.setTimer(() => {
        ac.abort();
        reject(new Error('adapter: rpc deadline'));
      }, left);
    });
    const call =
      typeof connection?.withAbortSignal === 'function' &&
      typeof connection?.withDeadline === 'function'
        ? connection.withDeadline(now() + left, () =>
            connection.withAbortSignal(ac.signal, fn),
          )
        : Promise.resolve().then(fn);
    track(call);
    try {
      return await Promise.race([call, expiry]);
    } finally {
      timers.clearTimer(timer);
    }
  }
  const deadlineOf = (budgetMs, deadlineAt) =>
    typeof deadlineAt === 'number'
      ? deadlineAt
      : now() + (Number.isFinite(budgetMs) ? budgetMs : RPC_CAP_MS);
  const handle = (workflowId, runId) =>
    client.workflow.getHandle(workflowId, runId, { followRuns: false });
  async function firstEventOf(workflowId, runId, deadlineAt) {
    if (typeof namespace !== 'string')
      throw new Error('adapter: namespace not configured');
    const res = await rpc(deadlineAt, () =>
      client.workflowService.getWorkflowExecutionHistory({
        namespace,
        execution: { workflowId, runId },
        maximumPageSize: 1,
        skipArchival: true,
        waitNewEvent: false,
        historyEventFilterType: FIRST_EVENT_FILTER,
      }),
    );
    if (res?.archived === true) return null;
    return readFirstEvent(res?.history);
  }
  const intentOf = (e) => ({
    descriptor: e.desc,
    runId: e.runId,
    startBytes: e.startBytes,
  });
  const namespaceOk = (e) =>
    namespaceId === null || e.desc.namespaceId === namespaceId;
  return Object.freeze({
    async start({ descriptor, args }) {
      // The trusted intent was recorded by the inventory owner before this call; refuse anything it does not match.
      const bytes = encode([...args]);
      const pendingEntry = inventory
        .entriesFor(descriptor.workflowId)
        .findLast((e) => e.outcome === null);
      if (
        pendingEntry === undefined ||
        pendingEntry.desc.type !== descriptor.type ||
        pendingEntry.desc.queue !== descriptor.queue ||
        !Buffer.isBuffer(pendingEntry.startBytes) ||
        Buffer.compare(pendingEntry.startBytes, bytes) !== 0
      )
        throw new Error('adapter: start does not match a recorded intent');
      try {
        const h = await client.workflow.start(descriptor.type, {
          workflowId: descriptor.workflowId,
          taskQueue: descriptor.queue,
          args: [args],
          workflowIdReusePolicy: 'REJECT_DUPLICATE',
          workflowIdConflictPolicy: 'FAIL',
          workflowExecutionTimeout: '600s',
          retry: { maximumAttempts: 1 },
        });
        return { kind: 'accepted', runId: h.firstExecutionRunId };
      } catch (error) {
        if (error?.name === 'WorkflowExecutionAlreadyStartedError')
          return { kind: 'duplicate' };
        throw error;
      }
    },
    async describe(workflowId, runId, budgetMs, deadlineAt) {
      const e = inventory.ownerOf(workflowId, runId);
      if (e === null) return { verified: false, status: 'unknown' };
      const end = deadlineOf(budgetMs, deadlineAt);
      const d = await rpc(end, () => handle(workflowId, runId).describe());
      const first = await firstEventOf(workflowId, runId, end);
      const verified =
        namespaceOk(e) &&
        d?.workflowId === workflowId &&
        d?.runId === runId &&
        d?.type === e.desc.type &&
        verifyAgainstIntent({ intent: intentOf(e), workflowId, runId, first });
      return {
        verified,
        status: STATUS[d?.status?.name] ?? 'unknown',
      };
    },
    /**
     * Bounded discovery for an unknown/duplicate submission: the ORIGINAL journaled Workflow ID inside the admitted
     * namespace only. The candidate must match the entry's type, queue, namespace, first-event chain and original
     * bytes; a continued-as-new, crossed, missing or unreadable candidate yields null (unresolved). Successor Runs
     * are never followed. Finding a candidate does not terminate anything: shutdown still verifies it exactly.
     */
    async discover(entry, deadlineAt) {
      if (!inventory.entries.includes(entry) || !namespaceOk(entry))
        return null;
      if (entry.runId !== null) return { runId: entry.runId };
      const end = deadlineOf(2 * RPC_CAP_MS, deadlineAt);
      let d;
      try {
        d = await rpc(end, () =>
          handle(entry.desc.workflowId, undefined).describe(),
        );
      } catch {
        return null; // not found or unavailable is never proof of absence
      }
      const runId = d?.runId;
      if (
        typeof runId !== 'string' ||
        d?.workflowId !== entry.desc.workflowId ||
        d?.type !== entry.desc.type ||
        STATUS[d?.status?.name] === 'continued-as-new'
      )
        return null;
      const first = await firstEventOf(entry.desc.workflowId, runId, end);
      return verifyAgainstIntent({
        intent: intentOf(entry),
        workflowId: entry.desc.workflowId,
        runId,
        first,
      })
        ? { runId }
        : null;
    },
    /** Owned exact Run's first event and original start bytes; refuses a Run that does not verify against them. */
    async history(workflowId, runId, supplied = null, deadlineAt) {
      const e = inventory.ownerOf(workflowId, runId);
      if (e === null || !namespaceOk(e))
        throw new Error('adapter: Run not owned');
      if (
        supplied !== null &&
        (supplied?.descriptor?.workflowId !== workflowId ||
          !Buffer.isBuffer(supplied?.startBytes) ||
          Buffer.compare(
            Buffer.from(supplied.startBytes),
            e.startBytes ?? Buffer.alloc(0),
          ) !== 0)
      )
        throw new Error(
          'adapter: supplied evidence disagrees with the trusted inventory',
        );
      const first = await firstEventOf(
        workflowId,
        runId,
        deadlineOf(RPC_CAP_MS, deadlineAt),
      );
      if (
        !verifyAgainstIntent({ intent: intentOf(e), workflowId, runId, first })
      )
        throw new Error('adapter: Run does not match its original intent');
      return Object.freeze({
        first,
        startBytes: Buffer.from(e.startBytes),
      });
    },
    /** Known DescribeNamespace control RPC through the same counted channel. */
    async describeNamespace(deadlineAt) {
      if (typeof namespace !== 'string')
        throw new Error('adapter: namespace not configured');
      const res = await rpc(deadlineOf(RPC_CAP_MS, deadlineAt), () =>
        client.workflowService.describeNamespace({ namespace }),
      );
      return Object.freeze({ namespaceId: res?.namespaceInfo?.id ?? null });
    },
    terminate: (workflowId, runId, deadlineAt) =>
      rpc(deadlineOf(RPC_CAP_MS, deadlineAt), () =>
        handle(workflowId, runId).terminate('fixture-qualification-cleanup'),
      ),
    cancel: (workflowId, runId, deadlineAt) =>
      rpc(deadlineOf(RPC_CAP_MS, deadlineAt), () =>
        handle(workflowId, runId).cancel(),
      ),
    /** Resolves when every ACTUAL SDK promise issued so far has settled (a raced timeout is not settlement). */
    async settled() {
      while (actual.size > 0) await Promise.all([...actual]);
    },
    pendingRpcs: () => actual.size,
  });
}

/**
 * Native-only scenario ctx members missing from createScenarioContext (kept out of composition.mjs): the control
 * DescribeNamespace, exact owned-Run history, repoRoot and sourceSha. All injected; nothing connects here.
 */
export function createNativeCtxExtras({ adapter, repoRoot, sourceSha }) {
  if (
    !path.isAbsolute(repoRoot ?? '') ||
    !/^[0-9a-f]{40}$/.test(sourceSha ?? '')
  )
    throw new TypeError('ctx extras: absolute repoRoot and source SHA');
  return Object.freeze({
    describeNamespace: () => adapter.describeNamespace(),
    nativeHistory: (workflowId, runId, supplied) =>
      adapter.history(workflowId, runId, supplied),
    repoRoot,
    sourceSha,
  });
}

/** Lease adapter: rewrites only the admitted owner record (temp + rename); unresolved is a tombstone. */
export function createLeaseAdapter({ leasePath, uid, fs = nodeFs }) {
  const write = (phase, extra) => {
    const cur = readLeaseRecord({ leasePath, uid, fs });
    const next = { ...cur, phase, ...extra };
    const file = path.join(leasePath, 'owner.json');
    const tmp = path.join(leasePath, `owner.${randomUUID()}.tmp`);
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      fs.writeSync(fd, `${JSON.stringify(next)}\n`);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  };
  return Object.freeze({
    markQuiescent: async () => write('quiescent', {}),
    markUnresolved: async (count) => write('unresolved', { unresolved: count }),
  });
}

/** Authorization gate: explicit CLI flag and, for native suites, the manifest native+owned-Run authorization. */
export function assertAuthorizedRun({ suite, authorizeDisposable, admission }) {
  suiteModuleFor(suite);
  if (authorizeDisposable !== true) throw new Error('runner: not authorized');
  const m = admission?.manifest;
  if (m?.suite !== suite) throw new Error('runner: admission suite mismatch');
  if (suite !== 'sql' && m?.authorization?.nativeNamespaceAndOwnedRuns !== true)
    throw new Error('runner: native authorization missing');
}

/**
 * The only real-resource entry. Everything is injected: the authorized admission, the scenario function selected
 * by the fixed suite table (never an import from here), and a factory that builds runDeps from the adapters.
 * Never invoked by construction or by the ordinary test glob.
 */
export async function runAuthorized({
  suite,
  authorizeDisposable,
  admission,
  run,
  buildScenario,
}) {
  assertAuthorizedRun({ suite, authorizeDisposable, admission });
  const built = await buildScenario({
    suite,
    admission,
    createTemporalClientAdapter,
    createLeaseAdapter,
  });
  const { controller, shutdown } = built;
  let ctx = built.ctx;
  if (built.extras !== undefined && built.extras !== null) {
    if (suite === 'sql') throw new Error('runner: native extras on sql suite');
    ctx = Object.freeze({
      ...ctx,
      ...createNativeCtxExtras({
        adapter: built.extras.adapter,
        repoRoot: built.extras.repoRoot,
        sourceSha: admission.manifest.sourceSha,
      }),
    });
  }
  let failure = null;
  try {
    await runScenario({ run, ctx, controller });
  } catch (error) {
    failure = error;
  }
  // SQL cell: `quiescent` (it owns and writes its own lease). Native custody: `settled` is a RESULT only; the outer
  // CLI owns the final lease disposition (next source increment), so nothing here marks a lease for native.
  const res = shutdown === null ? { settled: true } : await shutdown();
  if (failure !== null) throw failure;
  if (res.settled !== true && res.quiescent !== true)
    throw new Error('runner: unresolved custody');
}

// ---------------------------------------------------------------------------------------------------------------
// CLI (CONSTRUCTION 5.1). Everything below is inert on import. `runCli` receives every effectful seam as an
// explicit adapter set (see story-execution-fixture/cli-adapters.mjs for the real one, loaded only on direct run).
// ---------------------------------------------------------------------------------------------------------------

export class CliRefusal extends Error {
  constructor(code) {
    super(code);
    this.name = 'CliRefusal';
    this.code = code;
  }
}
const cliRefuse = (code) => {
  throw new CliRefusal(code);
};

/** The four required SQL scenarios, in their fixed order, with the declared gates each maintained module owns. */
export const SQL_SCENARIO_PLAN = Object.freeze(
  [
    ['sql-schema-outbox', 'D6-A2'],
    ['sql-dispatch', 'D6-A3'],
    ['sql-custody', 'D6-A4'],
    ['sql-publication', 'D6-A5'],
  ].map(([id, gate]) =>
    Object.freeze({ id, assertions: Object.freeze([gate]) }),
  ),
);
/** Fixed native plan: one isolated native fixture scenario per suite (NOT the product J1-J4 acceptance). */
export const NATIVE_SCENARIO_PLAN = Object.freeze({
  transport: Object.freeze([
    Object.freeze({
      id: 'native-transport',
      assertions: Object.freeze(['D6-A6']),
    }),
  ]),
  recovery: Object.freeze([
    Object.freeze({
      id: 'native-recovery',
      assertions: Object.freeze(['D6-A7']),
    }),
  ]),
  joint: Object.freeze([
    Object.freeze({ id: 'native-joint', assertions: Object.freeze(['D6-A8']) }),
  ]),
});
const safeLabel = (label) =>
  String(label)
    .replace(/[^A-Za-z0-9 .:_/()=<>+-]/g, '?')
    .slice(0, 120);

export const SUITE_CEILING_MS = 30 * 60_000;
export const SCENARIO_CEILING_MS = 12 * 60_000;
const MANIFEST_MAX_BYTES = 65_536;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA40 = /^[0-9a-f]{40}$/;
// Names that must never reach this process: provider credentials and ambient database coordinates.
const FORBIDDEN_ENV =
  /^(ANTHROPIC|OPENAI|GEMINI|GOOGLE_API|MISTRAL|COHERE|OPENROUTER|XAI|GROQ|DEEPSEEK|TOGETHER|FIREWORKS|REPLICATE|AZURE_OPENAI|DATABASE_URL|PG[A-Z]*)(_|$)/;

const VALUE_FLAGS = Object.freeze([
  ['--suite', 'suite'],
  ['--source-sha', 'sourceSha'],
  ['--run-id', 'runId'],
  ['--manifest', 'manifest'],
]);

/**
 * Strict parse of exactly `--suite S --authorize-disposable --source-sha H --run-id U --manifest P` (any order).
 * Missing, duplicate, unknown, positional, `--flag=value`, value-less or malformed arguments refuse. Pure.
 */
export function parseCliArgs(argv) {
  if (!Array.isArray(argv) || argv.some((a) => typeof a !== 'string'))
    cliRefuse('args-shape');
  const seen = new Map();
  let authorize = 0;
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--authorize-disposable') {
      authorize += 1;
      continue;
    }
    const entry = VALUE_FLAGS.find(([name]) => name === flag);
    if (entry === undefined) cliRefuse('args-unknown');
    if (seen.has(entry[1])) cliRefuse('args-duplicate');
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--') || value === '')
      cliRefuse('args-value-missing');
    seen.set(entry[1], value);
    i += 1;
  }
  if (authorize > 1) cliRefuse('args-duplicate');
  if (authorize !== 1) cliRefuse('args-missing-authorization');
  for (const [, key] of VALUE_FLAGS)
    if (!seen.has(key)) cliRefuse('args-missing');
  const out = Object.fromEntries(seen);
  if (!Object.hasOwn(SUITE_MODULES, out.suite)) cliRefuse('args-suite');
  if (!SHA40.test(out.sourceSha)) cliRefuse('args-source-sha');
  if (!UUID_V4.test(out.runId)) cliRefuse('args-run-id');
  if (
    !path.isAbsolute(out.manifest) ||
    path.normalize(out.manifest) !== out.manifest ||
    out.manifest.includes('\0')
  )
    cliRefuse('args-manifest-path');
  return Object.freeze({ ...out, authorizeDisposable: true });
}

/** True only when this very file is the Node entry script (never on import, never under the test runner). */
export function isDirectExecution({
  metaUrl = import.meta.url,
  argv1 = process.argv[1],
  realpath = nodeFs.realpathSync,
} = {}) {
  if (typeof argv1 !== 'string' || argv1 === '') return false;
  try {
    return realpath(argv1) === realpath(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}

/** Protected owner-only regular non-symlink manifest read; the parsed object is returned, never the path's content. */
export function readProtectedManifest({ fs, file, uid }) {
  let st;
  try {
    st = fs.lstatSync(file);
  } catch {
    return cliRefuse('manifest-unreadable');
  }
  if (st.isSymbolicLink() || !st.isFile()) cliRefuse('manifest-not-regular');
  if ((st.mode & 0o777) !== 0o600) cliRefuse('manifest-mode');
  if (st.uid !== uid) cliRefuse('manifest-owner');
  if (st.size > MANIFEST_MAX_BYTES) cliRefuse('manifest-size');
  let real;
  try {
    real = fs.realpathSync(file);
  } catch {
    return cliRefuse('manifest-unreadable');
  }
  if (real !== file) cliRefuse('manifest-symlink-path');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return cliRefuse('manifest-malformed');
  }
}

const IDENTITY_QUERY = `SELECT (SELECT system_identifier::text FROM pg_control_system()) AS "systemIdentifier",
  current_setting('server_version_num')::int AS "serverVersion",
  host(inet_server_addr()) AS "host", inet_server_port() AS "port",
  current_database() AS "database",
  (SELECT oid::int FROM pg_database WHERE datname = current_database()) AS "databaseOid",
  (SELECT oid::int FROM pg_roles WHERE rolname = current_user) AS "migrationRoleOid",
  (SELECT oid::int FROM pg_roles WHERE rolname = $1::text) AS "runtimeRoleOid",
  extract(epoch FROM pg_postmaster_start_time())::text AS "postmasterStart",
  (SELECT count(*)::int FROM pg_stat_activity
     WHERE datid = (SELECT oid FROM pg_database WHERE datname = current_database())
       AND pid <> pg_backend_pid()) AS "otherSessions"`;

/** Read-only catalog identity over the migration session, in the shape `admitTarget` compares. */
async function readDbIdentity(makeClient, runtimeRole) {
  const client = await makeClient('migration');
  try {
    const res = await client.query(IDENTITY_QUERY, [runtimeRole]);
    const row = res?.rows?.[0];
    if (row === undefined) return cliRefuse('db-identity-unreadable');
    return row;
  } finally {
    await client.end();
  }
}

function assertSourceEvidence(ev, sourceSha) {
  if (
    ev?.head !== sourceSha ||
    ev.clean !== true ||
    ev.installFrozen !== true ||
    typeof ev.node !== 'string' ||
    typeof ev.pg !== 'string' ||
    !/^[0-9a-f]{64}$/.test(ev.artifacts?.closureSha256 ?? '') ||
    !/^[0-9a-f]{64}$/.test(ev.artifacts?.lockSha256 ?? '')
  )
    cliRefuse('source-identity');
  return Object.freeze({
    head: ev.head,
    clean: true,
    installFrozen: true,
    node: ev.node,
    pg: ev.pg,
    closureSha256: ev.artifacts.closureSha256,
    lockSha256: ev.artifacts.lockSha256,
    workspacePackages: ev.artifacts.workspacePackages ?? 0,
    externalPackages: ev.artifacts.externalPackages ?? 0,
  });
}

/**
 * Admit, set up, compose and run ONE sql suite. Returns the safe receipt; throws on any refusal, scenario failure,
 * unresolved cleanup or a run that never invoked the fixed suite. Order (nothing mutates before the lease):
 * args -> native refusal -> protected manifest -> manifest/CLI agreement -> env + source identity -> fixed
 * module load -> admitTarget (files, DB identity, lease, journal) -> installDatabase -> runtime pool -> composition
 * -> fixed suite run -> tracked shutdown -> truthful lease phase.
 */
export async function runCli(argv, adapters) {
  if (adapters === null || typeof adapters !== 'object')
    throw new TypeError('runCli: adapters required');
  const args = parseCliArgs(argv);
  const native = args.suite !== 'sql';
  const plan = native ? NATIVE_SCENARIO_PLAN[args.suite] : SQL_SCENARIO_PLAN;
  const fs = adapters.fs;
  const proc = adapters.proc ?? defaultProc(fs);
  const uid = proc.uid();
  const manifestObject = readProtectedManifest({
    fs,
    file: args.manifest,
    uid,
  });
  if (manifestObject?.runId !== args.runId)
    cliRefuse('manifest-run-id-mismatch');
  if (manifestObject.sourceSha !== args.sourceSha)
    cliRefuse('manifest-source-sha-mismatch');
  if (manifestObject.suite !== args.suite) cliRefuse('manifest-suite-mismatch');
  validateManifest(manifestObject, {
    suite: args.suite,
    native,
    authorizeDisposable: args.authorizeDisposable,
    home: adapters.home,
    checkout: adapters.checkout,
  });
  for (const name of Object.keys(adapters.env ?? {}))
    if (FORBIDDEN_ENV.test(name)) cliRefuse('env-forbidden');
  const source = assertSourceEvidence(
    await adapters.verifySource({
      checkout: adapters.checkout,
      sourceSha: args.sourceSha,
      // A SQL-only receipt can never authorize native execution: the scope selects schema, closure and receipt file.
      scope: native ? 'native' : 'sql',
    }),
    args.sourceSha,
  );

  // Fixed dispatch: the module comes only from SUITE_MODULES; loading it is itself effect-free (nothing runs on import).
  const specifier = suiteModuleFor(args.suite);
  const suiteModule = await adapters.importModule(
    new URL(specifier, import.meta.url).href,
  );
  const scenarios = native
    ? suiteModule?.NATIVE_SCENARIOS?.[args.suite]
    : suiteModule?.SQL_SCENARIOS;
  if (!Array.isArray(scenarios)) cliRefuse('suite-run-missing');
  if (
    scenarios.length !== plan.length ||
    !plan.every((entry, i) => {
      const m = scenarios[i];
      return (
        m?.SCENARIO_ID === entry.id &&
        m.scenarioMetadata?.id === entry.id &&
        m.scenarioMetadata.suite === (native ? 'native' : 'sql') &&
        JSON.stringify(m.scenarioMetadata.assertions) ===
          JSON.stringify(entry.assertions) &&
        typeof m.run === 'function'
      );
    })
  )
    cliRefuse('suite-plan-mismatch');
  // Resolve the rest of the executable module graph (composition, faults, db) now: still no connection, lease or
  // mutation, so a module-graph failure can never surface after the database has been touched.
  await adapters.preloadModules();
  // Native adapters (namespace creation, Temporal client/host, bundle build) are resolved BEFORE admission: still no
  // connection, lease or mutation. A native run without them refuses here, never part-way.
  let nat = null;
  if (native) {
    if (typeof adapters.native?.load !== 'function')
      cliRefuse('native-adapters-missing');
    if (typeof adapters.verifyArtifact !== 'function')
      cliRefuse('native-artifact-recheck-missing');
    nat = await adapters.native.load();
    for (const member of [
      'baseRun',
      'assertPlatformTarget',
      'buildBundle',
      'createNamespace',
      'assertNamespace',
      'createClientConnection',
      'openTemporalHost',
      'hostApi',
      'createProofGenerationDeps',
      'createTransportCounter',
    ])
      if (nat?.[member] === undefined) cliRefuse('native-adapters-incomplete');
  }

  // ONE suite budget: it is never renewed per scenario and gates every setup stage and every scenario admission.
  const startedAt = adapters.now();
  const suiteRemaining = () => SUITE_CEILING_MS - (adapters.now() - startedAt);
  const assertBudget = () => {
    if (!(suiteRemaining() > 0)) cliRefuse('suite-budget-exhausted');
  };
  const pgm = manifestObject.postgres;
  // Credential custody (H03): each protected URL file is read once, here, and never reopened by path afterwards.
  const credentials = createCredentialSnapshot({
    fs,
    postgres: pgm,
    uid,
  });
  const cfs = credentials.fs;
  const makeClient = (role) => {
    if (role !== 'migration') throw new CliRefusal('client-role');
    return adapters.makeClient(role, {
      connectionString: credentials.connectionString('migration'),
    });
  };
  let admittedIdentity = null;
  const admission = await admitTarget({
    manifestObject,
    suite: args.suite,
    native,
    authorizeDisposable: args.authorizeDisposable,
    deps: {
      fs: cfs,
      proc,
      home: adapters.home,
      checkout: adapters.checkout,
      ...(native
        ? {
            baseRun: nat.baseRun,
            assertPlatformTarget: nat.assertPlatformTarget,
          }
        : {}),
      readDbIdentity: async () => {
        admittedIdentity = await readDbIdentity(makeClient, pgm.runtimeRole);
        return admittedIdentity;
      },
    },
  });
  const { journal } = admission;
  const lease = createLeaseAdapter({
    leasePath: admission.manifest.leasePath,
    uid,
    fs: cfs,
  });
  const background = [];
  const resources = {
    db: null,
    composition: null,
    // Native resources are recorded the instant each one exists (see acquireNativeResources `record`).
    nat: {},
    counter: null,
    clientAdapter: null,
  };
  const router = createScenarioRouter();
  const timers = {
    setTimer: adapters.setTimer,
    clearTimer: adapters.clearTimer,
  };
  // Outstanding actual work that cleanup must observe: setup, the running scenario, then the borrowers.
  const setup = {
    promise: null,
    settled: true,
    expired: false,
    cleanupDone: false,
  };
  const scenario = { promise: null, settled: true, abort: null };
  const executed = [];
  const cleanup = { end: null };
  const unresolved = new Set();
  let invoked = 0;

  // ONE cleanup observation window for the whole run, opened by the first bounded wait of any kind (the drain that
  // runAuthorized performs on every path, the deadline path, or shutdown): later waits only consume what is left.
  const openCleanup = () => {
    cleanup.end ??= adapters.now() + CLEANUP_DEADLINE_MS;
  };
  const remaining = () => {
    openCleanup();
    return Math.max(0, cleanup.end - adapters.now());
  };
  const bounded = async (name, fn) => {
    const r = await boundedCall(fn, remaining(), timers);
    if (r.state !== 'ok') unresolved.add(`${name}:${r.state}`);
    return r.state;
  };

  /**
   * Settle every owned local actor within ONE 60s observation bound. Each action is attempted independently of
   * the others; a timeout or failure is recorded as unresolved and is never reported as settlement.
   */
  async function settleOwned() {
    openCleanup();
    try {
      scenario.abort?.abort();
    } catch {
      unresolved.add('abort:failed');
    }
    try {
      router.facade.abort();
    } catch {
      unresolved.add('latch:failed');
    }
    if (!setup.settled) await bounded('setup', () => setup.promise);
    if (!scenario.settled) await bounded('scenario', () => scenario.promise);
    const borrowers = await bounded('borrowers', () => router.facade.drain());
    if (native) await settleNativeCustody();
    // ACTUAL settlement decides safety to close: neither an absent composition nor an elapsed timeout does. A
    // resource whose setup, scenario or borrowers did not truly settle stays open and unresolved; it is closed
    // exactly once, late, when those actual promises settle.
    const safe =
      setup.settled &&
      scenario.settled &&
      borrowers === 'ok' &&
      router.unsettledBorrowers() === 0;
    if (safe) {
      if (resources.composition)
        await bounded('composition', () => closeIfOpen('composition'));
      if (native) await closeNativeResources();
      if (resources.db) await bounded('database', () => closeIfOpen('db'));
    } else {
      unresolved.add('close-deferred:unsettled-borrowers');
      scheduleLateCleanup();
    }
    setup.cleanupDone = true; // a resource created after this point is closed by its own sequence
  }

  let lateStarted = false;
  /** Exactly-once late cleanup, only after the ACTUAL setup, scenario and borrowers settled. */
  function scheduleLateCleanup() {
    if (lateStarted) return;
    lateStarted = true;
    void (async () => {
      await Promise.allSettled([
        setup.promise,
        scenario.promise,
        router.facade.drain(),
      ]);
      lateSettled.state = 'settling';
      let failed = false;
      const attempt = async (fn) => {
        try {
          await fn();
        } catch {
          failed = true; // each late action is attempted independently, exactly once
        }
      };
      const comp = resources.composition;
      if (native && comp && typeof comp.shutdown === 'function')
        await attempt(async () => {
          nativeResult = await comp.shutdown({
            deadlineMs: CLEANUP_DEADLINE_MS,
          });
        });
      await attempt(() => closeIfOpen('composition'));
      if (native) await attempt(() => closeNativeResources(true));
      await attempt(() => closeIfOpen('db'));
      lateSettled.state = failed ? 'failed' : 'closed';
    })();
  }
  const lateSettled = { state: 'pending' };

  // ---- native combined cleanup (one absolute deadline shared with the custody; the outer CLI owns the lease) ----
  let nativeResult = null;
  /** Remote + local settlement of the owned Runs and Worker generation within the REMAINING shared budget. */
  async function settleNativeCustody() {
    if (resources.nat.nsFailed?.residual)
      unresolved.add('namespace:creation-uncertain'); // retained evidence: never blindly retried or deleted
    const comp = resources.composition;
    if (!comp || typeof comp.shutdown !== 'function') return;
    const r = await boundedCall(
      () => comp.shutdown({ deadlineMs: remaining() }),
      remaining(),
      timers,
    );
    if (r.state !== 'ok') {
      unresolved.add(`native-custody:${r.state}`);
      return;
    }
    nativeResult = r.value;
    if (r.value?.remoteSettled !== true) unresolved.add('native-remote');
    if (r.value?.localSettled !== true) unresolved.add('native-local');
    if (r.value?.settled !== true && r.value?.quiescent !== true)
      unresolved.add('native-unsettled');
  }
  const closedNative = new Set();
  const closeNativeOnce = async (kind, resource) => {
    if (resource === undefined || closedNative.has(kind)) return;
    closedNative.add(kind);
    await resource.close();
  };
  /**
   * Host, client connection and counter are each attempted independently, but never closed underneath a pending
   * borrower or a Worker generation that did not settle: that is left open, reported unresolved, never forced.
   */
  async function closeNativeResources(late = false) {
    const settledLocal =
      setup.settled &&
      (resources.composition === null || nativeResult?.localSettled === true);
    const n = resources.nat;
    if (n.host) {
      if (settledLocal)
        await (late
          ? closeNativeOnce('host', n.host)
          : bounded('host', () => closeNativeOnce('host', n.host)));
      else unresolved.add('host:left-open');
    }
    if (n['client-owner']) {
      if (settledLocal)
        await bounded('client-connection', () =>
          closeNativeOnce('owner', n['client-owner']),
        );
      else unresolved.add('client-connection:left-open');
    }
    if (resources.counter && !closedNative.has('counter')) {
      closedNative.add('counter');
      await bounded('counter', async () => resources.counter.end());
    }
    if (journal.latched) unresolved.add('journal:latched');
  }

  async function settleAfterSetupFailure() {
    await settleOwned();
    const open = Math.max(1, unresolved.size);
    try {
      // A failed setup is never quiescent; a journal failure here must not stop the lease being marked.
      journal.outcome(
        journal.intent('shutdown', { owned: 4, setup: 'failed' }),
        'shutdown',
        { quiescent: false, unresolved: open },
      );
    } catch {
      /* latched or unwritable journal: lease marking below still runs */
    }
    try {
      await lease.markUnresolved(open);
    } catch {
      /* lease stays 'admitted': never reusable either way */
    }
  }

  async function verifyRuntimeIdentity(db) {
    let rt;
    try {
      rt = await adapters.readRuntimeIdentity(db);
    } catch {
      return cliRefuse('runtime-identity-unavailable');
    }
    if (rt === null || typeof rt !== 'object')
      return cliRefuse('runtime-identity-unavailable');
    const want = {
      database: pgm.database,
      user: pgm.runtimeRole,
      databaseOid: pgm.databaseOid,
      runtimeRoleOid: pgm.runtimeRoleOid,
      host: pgm.host,
      port: pgm.port,
      serverVersion: pgm.serverVersion,
      postmasterStart: admittedIdentity?.postmasterStart,
    };
    if (
      typeof want.postmasterStart !== 'string' ||
      admittedIdentity.databaseOid !== pgm.databaseOid ||
      JSON.stringify(
        Object.fromEntries(Object.keys(want).map((k) => [k, rt[k]])),
      ) !== JSON.stringify(want)
    )
      cliRefuse('runtime-identity-mismatch');
    journal.outcome(
      journal.intent('runtime-identity', {
        databaseOid: want.databaseOid,
        runtimeRoleOid: want.runtimeRoleOid,
        port: want.port,
        serverVersion: want.serverVersion,
      }),
      'runtime-identity',
      { ok: true },
    );
  }

  const closedOnce = { composition: false, db: false };
  const closeIfOpen = async (kind) => {
    const resource = resources[kind === 'db' ? 'db' : 'composition'];
    if (!resource || closedOnce[kind]) return;
    closedOnce[kind] = true;
    await resource.close();
  };

  /**
   * ALL of setup — migration, pool creation, runtime identity and composition — is one tracked sequence under the
   * suite budget. Every resource is recorded the instant it exists; each stage re-checks the budget and the expiry
   * latch before it begins; a resource that arrives after cleanup already gave up on this sequence is closed by the
   * sequence itself, so late creation never lingers and never authorizes later setup or scenario work.
   */
  async function setupSequence() {
    const gate = () => {
      if (setup.expired) cliRefuse('suite-budget-exhausted');
      assertBudget();
    };
    try {
      gate();
      const installed = await installDatabase({
        admission,
        deps: {
          makeClient,
          applyMigrations: adapters.applyMigrations,
          migrationsFolder: adapters.migrationsFolder,
          fs: cfs,
          beforeStage: gate,
        },
      });
      gate();
      const db = await adapters.createDatabase(
        installed.runtimeConfig(),
        (error) => background.push(String(error?.name ?? 'Error')),
      );
      resources.db = db;
      gate();
      await verifyRuntimeIdentity(db);
      gate();
      // ONE composition per suite over the router's stable facade; each scenario gets its own cell/controller.
      if (!native) {
        const composition = await adapters.composeFixture({
          admission,
          db,
          journal,
          controller: router.facade,
          scenarioId: `sql-${args.runId}`,
          namespaceAdmission: null,
          bundleReceipt: null,
        });
        resources.composition = composition;
        gate();
      } else {
        await nativeSetup(db, gate);
      }
    } finally {
      if (setup.cleanupDone) {
        try {
          await closeIfOpen('composition');
        } catch {
          /* best effort: cleanup already reported this sequence unresolved */
        }
        if (native) {
          try {
            await closeNativeResources();
          } catch {
            /* same */
          }
        }
        try {
          await closeIfOpen('db');
        } catch {
          /* same */
        }
      }
    }
  }

  /** Authority boundaries rechecked before every native stage and every Worker generation (sync, fail closed). */
  const recheckAuthority = () => {
    admission.recheckNative(); // lease record, forward incarnation, target and service
    const issued = resources.nat.namespace;
    if (issued) nat.assertNamespace(issued, { run: admission.run });
  };

  /** Namespace, client, host, composition (one inventory, one client, one host), normal Worker and counter. */
  async function nativeSetup(db, gate) {
    const nativeGate = () => {
      gate();
      recheckAuthority();
    };
    // Subscribed before ANY client connection is created in this process.
    const counter = nat.createTransportCounter();
    counter.begin();
    resources.counter = counter;
    const acquired = await acquireNativeResources({
      admission,
      runId: args.runId,
      sourceSha: args.sourceSha,
      checkout: adapters.checkout,
      nat,
      gate: nativeGate,
      record: (kind, value) => {
        if (kind === 'namespace-failed') resources.nat.nsFailed = value;
        else resources.nat[kind] = value;
      },
    });
    nativeGate();
    const namespaceBinding = Object.freeze({
      id: acquired.issued.id,
      name: acquired.issued.name,
      owner: acquired.owner,
      host: acquired.host,
    });
    const bundleReceipt = Object.freeze({
      bundleSha256: acquired.bundle.bundleSha256,
    });
    const adapterOf = createTemporalClientAdapter;
    const composition = await adapters.composeFixture({
      admission,
      db,
      journal,
      controller: router.facade,
      scenarioId: `native-${args.runId}`,
      namespaceAdmission: namespaceBinding,
      bundleReceipt,
      runDeps: {
        normalBundle: acquired.bundle,
        // The artifact identity is recomputed before every Worker generation (start and replacement).
        hostApi: Object.freeze({
          startNormalGeneration: async (input) => {
            adapters.verifyArtifact({
              checkout: adapters.checkout,
              sourceSha: args.sourceSha,
              scope: 'native',
            });
            return nat.hostApi.startNormalGeneration(input);
          },
        }),
        recheck: recheckAuthority,
        now: adapters.now,
        timers,
        pause: (ms) => new Promise((resolve) => adapters.setTimer(resolve, ms)),
        canTerminate: true,
        // ONE strict binding to the composition's own inventory and wrapped registration.
        bind: ({ inventory, registration }) => {
          const clientAdapter = adapterOf({
            client: acquired.client,
            inventory,
            namespace: acquired.issued.name,
            namespaceId: acquired.issued.id,
          });
          resources.clientAdapter = clientAdapter;
          const proof = nat.createProofGenerationDeps({
            host: acquired.host,
            registration,
          });
          return {
            client: clientAdapter,
            verifyProof: proof.verifyProof,
            startProofWorker: proof.startProofWorker,
          };
        },
      },
    });
    resources.composition = composition;
    nativeGate();
    await composition.startNormalGeneration(); // the verified normal Worker is live before any scenario
    nativeGate();
    // Calibrate the observer against an actual DescribeNamespace, then reset only once the observed calls settled.
    await counter.calibrate(
      () => resources.clientAdapter.describeNamespace(),
      true,
    );
    nativeGate();
  }

  async function trackedSetup() {
    const sequence = setupSequence();
    setup.settled = false;
    setup.promise = sequence.then(
      () => {
        setup.settled = true;
      },
      () => {
        setup.settled = true;
      },
    );
    let timer = null;
    const expiry = new Promise((_, reject) => {
      timer = adapters.setTimer(
        () => {
          setup.expired = true; // later stages of this very sequence refuse; the live one is observed in cleanup
          reject(new CliRefusal('suite-budget-exhausted'));
        },
        Math.max(0, suiteRemaining()),
      );
    });
    try {
      await Promise.race([sequence, expiry]);
    } finally {
      adapters.clearTimer(timer);
    }
  }

  async function buildScenario() {
    try {
      journal.outcome(
        journal.intent('source-identity', source),
        'source-identity',
        {
          ok: true,
        },
      );
      await trackedSetup();
      // runAuthorized drains through this facade: observed within the cleanup bound, never indefinite.
      const facade = Object.freeze({
        assertConsumed: () => {
          if (executed.length !== plan.length || router.openCount() !== 0)
            throw new Error('runner: scenario plan incomplete');
        },
        abort: () => router.facade.abort(),
        drain: async () => {
          await bounded('borrowers', () => router.facade.drain());
        },
      });
      return {
        ctx: Object.freeze({ composition: resources.composition }),
        controller: facade,
        extras: null,
        shutdown: shutdownOwned,
      };
    } catch (error) {
      await settleAfterSetupFailure();
      throw error;
    }
  }

  /** Quiescent only if the actual scenario and every owned borrower settled; journal and lease say the same thing. */
  async function shutdownOwned() {
    await settleOwned();
    const quiescent = unresolved.size === 0;
    try {
      journal.outcome(journal.intent('shutdown', { owned: 4 }), 'shutdown', {
        quiescent,
        unresolved: unresolved.size,
      });
    } catch {
      return markLease(false);
    }
    return markLease(quiescent);
  }
  async function markLease(quiescent) {
    try {
      if (quiescent) await lease.markQuiescent();
      else await lease.markUnresolved(Math.max(1, unresolved.size));
    } catch {
      return { quiescent: false };
    }
    return { quiescent };
  }

  /**
   * Native-only ctx members: the control DescribeNamespace, exact owned-Run history, repoRoot/sourceSha, the
   * suite-owned stream counter, and the relay entry that first returns the EXACT held leases through the real managed
   * defer path (never clearing lease fields, selecting a notice or faking a relay result).
   */
  function nativeContextExtras(base) {
    const held = new Set();
    const extras = createNativeCtxExtras({
      adapter: resources.clientAdapter,
      repoRoot: adapters.checkout,
      sourceSha: args.sourceSha,
    });
    const relayOnce = async () => {
      let relinquished = false;
      for (const notice of [...held]) {
        held.delete(notice);
        await base.custody.dispatch.defer(notice, 0); // 'deferred' or 'stale': either way it is no longer held
        relinquished = true;
      }
      let outcome = await base.relayOnce();
      // Bounded wait for eligibility after a relinquish (real elapsed time, never a retry of a start).
      for (let n = 0; relinquished && outcome === 'idle' && n < 20; n += 1) {
        await new Promise((resolve) => adapters.setTimer(resolve, 250));
        outcome = await base.relayOnce();
      }
      return outcome;
    };
    return {
      ...extras,
      counter: resources.counter,
      heldNotices: held,
      relayOnce,
    };
  }

  /** One fixed scenario in its own cell. Throws on any failure; nothing after a failed scenario ever starts. */
  async function runOne(i) {
    const planned = plan[i];
    const mod = scenarios[i];
    if (journal.latched) throw new Error('runner: journal latched');
    assertBudget();
    const scenarioMs = Math.min(SCENARIO_CEILING_MS, suiteRemaining());
    const t0 = adapters.now();
    const deadlineMs = t0 + scenarioMs;
    const controller = await adapters.createFaultController({
      journal,
      scenarioId: planned.id,
      deadlineMs,
      suite: args.suite,
      now: adapters.now,
    });
    const cell = router.openCell({
      scenarioId: planned.id,
      controller,
      deadlineMs,
    });
    const abort = new globalThis.AbortController();
    scenario.abort = abort;
    const seq = journal.intent('scenario', {
      scenarioId: planned.id,
      ordinal: i + 1,
      gates: [...planned.assertions],
      budgetMs: scenarioMs,
    });
    let checks = 0;
    let failedChecks = 0;
    const finish = (completed, reason) => {
      try {
        journal.outcome(seq, 'scenario', {
          scenarioId: planned.id,
          completed,
          checks,
          failed: failedChecks,
          elapsedMs: adapters.now() - t0,
          ...(completed ? {} : { reason }),
        });
      } catch {
        /* a latched journal already fails the run; the original failure keeps priority */
      }
    };
    const fail = (reason) => {
      abort.abort();
      cell.fail();
      finish(false, reason);
    };
    // The scenario's deadline is ABSOLUTE: whatever happened since admission (async setup, a long settle, a slow
    // close), a scenario that is not completely done by it has failed, whether or not any timer callback ever ran.
    const assertWithinDeadline = () => {
      if (adapters.now() >= deadlineMs) {
        openCleanup();
        fail('deadline');
        throw new Error('runner: scenario deadline');
      }
    };
    // Actual executed assertions: counted and journaled as they run, never taken from an expected number.
    const check = (label, condition) => {
      const ok = condition === true;
      checks += 1;
      if (!ok) failedChecks += 1;
      journal.outcome(seq, 'check', {
        scenarioId: planned.id,
        n: checks,
        label: safeLabel(label),
        ok,
      });
      if (!ok) throw new Error(`scenario check failed: ${safeLabel(label)}`);
    };
    // Native authority boundary before the scenario is admitted: lease, forward, service, namespace, artifact identity
    // and the actual runtime role are all rechecked, and the budget/latch is checked again after every await.
    if (native) {
      recheckAuthority();
      adapters.verifyArtifact({
        checkout: adapters.checkout,
        sourceSha: args.sourceSha,
        scope: 'native',
      });
      await verifyRuntimeIdentity(resources.db);
      assertWithinDeadline();
    }
    const base = await adapters.createScenarioContext({
      composition: resources.composition,
      suite: args.suite,
      scenarioId: planned.id,
      deadlineMs,
      signal: abort.signal,
      // The composition itself carries the owned Run custody (start/stop generations, owned Runs, terminal waits).
      custody: native ? resources.composition : null,
    });
    const nativeExtras = native ? nativeContextExtras(base) : {};
    const ctx = Object.freeze({ ...base, ...nativeExtras, check });
    assertWithinDeadline(); // admission: asynchronous setup above may already have spent the whole budget

    const running = cell.run(async () => mod.run(ctx));
    scenario.settled = false;
    scenario.promise = running.then(
      () => {
        scenario.settled = true;
      },
      () => {
        scenario.settled = true;
      },
    );
    let timer = null;
    const deadline = new Promise((resolve) => {
      // the ACTUAL time left, not the budget computed before the asynchronous admission work above
      timer = adapters.setTimer(
        () => resolve('deadline'),
        Math.max(0, deadlineMs - adapters.now()),
      );
    });
    let outcome;
    try {
      outcome = await Promise.race([running.then(() => 'done'), deadline]);
    } catch (error) {
      fail('scenario-failed');
      throw error;
    } finally {
      adapters.clearTimer(timer);
    }
    if (outcome === 'deadline') {
      openCleanup();
      fail('deadline');
      throw new Error('runner: scenario deadline');
    }
    assertWithinDeadline(); // the run returned: but was it in time?
    try {
      cell.retire(); // arms consumed, no new work admitted
    } catch (error) {
      fail('arms-unconsumed');
      throw error;
    }
    const left = Math.max(0, deadlineMs - adapters.now());
    const settled = await boundedCall(
      () => cell.settleBorrowers(),
      left,
      timers,
    );
    if (settled.state !== 'ok') {
      unresolved.add(`borrowers:${settled.state}`);
      fail('borrowers-unsettled');
      throw new Error('runner: scenario borrowers unsettled');
    }
    assertWithinDeadline(); // after borrower settlement
    if (journal.latched) {
      fail('journal');
      throw new Error('runner: journal latched');
    }
    if (checks === 0 || failedChecks !== 0) {
      fail('no-assertions');
      throw new Error('runner: scenario executed no passing assertions');
    }
    const closed = await boundedCall(
      () => cell.close(),
      Math.max(0, deadlineMs - adapters.now()),
      timers,
    );
    if (closed.state !== 'ok') {
      unresolved.add(`cell:${closed.state}`);
      fail('close-failed');
      throw new Error('runner: scenario cell did not close');
    }
    assertWithinDeadline(); // after cell closure, immediately before completion is recorded
    finish(true);
    if (journal.latched) throw new Error('runner: journal latched');
    executed.push(
      Object.freeze({
        id: planned.id,
        assertions: [...planned.assertions],
        checks,
        failed: 0,
        elapsedMs: adapters.now() - t0,
        completed: true,
      }),
    );
  }

  const runAll = async () => {
    invoked += 1;
    for (let i = 0; i < plan.length; i += 1) await runOne(i);
  };

  try {
    await runAuthorized({
      suite: args.suite,
      authorizeDisposable: args.authorizeDisposable,
      admission,
      run: runAll,
      buildScenario,
    });
    if (invoked !== 1) cliRefuse('suite-not-invoked');
    if (background.length > 0)
      throw new Error('runner: background database error');
    // The receipt is built from what actually ran, in order; a skipped, missing or empty scenario cannot succeed.
    if (
      executed.length !== plan.length ||
      !executed.every(
        (e, i) => e.id === plan[i].id && e.completed && e.checks > 0,
      )
    )
      cliRefuse('suite-incomplete');
    return Object.freeze({
      ok: true,
      suite: args.suite,
      runId: args.runId,
      sourceSha: args.sourceSha,
      artifactClosureSha256: source.closureSha256,
      scenarios: Object.freeze([...executed]),
      checksExecuted: executed.reduce((n, e) => n + e.checks, 0),
      journalLastHash: journal.lastHash,
      claims: native
        ? `Native ${args.suite} fixture-suite evidence on a fresh disposable namespace and database only: product J1-J4, the other native suites, owner acceptance and every non-listed A-gate are NOT RUN`
        : 'SQL scenario evidence only on a disposable database: no native, no A-gate is complete, A1-A8 NOT RUN',
    });
  } finally {
    journal.close();
  }
}

const redact = (text) =>
  String(text)
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>')
    .slice(0, 300);

/** Direct-execution wrapper: exit code is the only success signal; errors print a redacted one-line reason. */
export async function main(argv, adapterFactory, io = process) {
  try {
    parseCliArgs(argv); // refuse a bad command line before any adapter module is even loaded
    const receipt = await runCli(argv, await adapterFactory());
    io.stdout.write(`${JSON.stringify(receipt)}\n`);
    return 0;
  } catch (error) {
    const code =
      /Refusal$/.test(error?.name ?? '') && typeof error.code === 'string'
        ? `${error.name}:${error.code}`
        : `${error?.name ?? 'Error'}: ${redact(error?.message)}`;
    io.stderr.write(`story-execution-qualification FAILED: ${code}\n`);
    // Diagnostic only: the first stack frames (URLs redacted) so a live failure is attributable to a stage.
    const frames = String(error?.stack ?? '')
      .split('\n')
      .slice(1, 7)
      .map((l) => redact(l.trim()).replaceAll(process.env.HOME ?? '\0', '~'));
    if (frames.length > 0) io.stderr.write(`  stack: ${frames.join(' | ')}\n`);
    return 1;
  }
}

/**
 * Direct-entry bootstrap. Deliberately NOT a top-level await: the real adapters load composition.mjs, which imports
 * this module back; an entry module that awaited them while still evaluating could never finish (ESM cycle through a
 * pending top-level await). The caller attaches this non-awaited continuation instead. Exit status is set explicitly;
 * a forced, unref'd exit follows so a failed or unresolved cleanup that left live handles can neither hang nor pass.
 */
export function startDirect({
  argv,
  adapterFactory,
  io = process,
  exit = (code) => process.exit(code),
  forceExitMs = 5000,
  setTimer = nodeSetTimeout,
}) {
  // Failure is the default: only a run that completed AND settled may promote the status to zero.
  io.exitCode = 1;
  const finish = (code) => {
    io.exitCode = code;
    setTimer(() => exit(code), forceExitMs).unref?.();
    return code;
  };
  return main(argv, adapterFactory, io).then(finish, (error) => {
    try {
      io.stderr.write(
        `story-execution-qualification FAILED: bootstrap ${redact(error?.message)}\n`,
      );
    } catch {
      /* nothing left to report to; the exit status still says failed */
    }
    return finish(1);
  });
}

if (isDirectExecution()) {
  void startDirect({
    argv: process.argv.slice(2),
    adapterFactory: async () => {
      const mod = await import('./story-execution-fixture/cli-adapters.mjs');
      return mod.createDefaultAdapters({
        checkout: path.resolve(
          path.dirname(fileURLToPath(import.meta.url)),
          '../../..',
        ),
        home: os.homedir(),
      });
    },
  });
}
