// D06 E1 fixed qualification runner (14 T03; CONSTRUCTION 5.1, 5.2, 5.3). Not a test file: nothing runs on import and
// the ordinary test glob never matches it. The runner accepts an injected scenario function (offline harness
// tests); a real CLI would dynamically import only the fixed suite module after strict authorization, which is not
// implemented here (15/16 own those modules, absent until landed). No module path is accepted from the CLI.
import { randomUUID } from 'node:crypto';
import * as nodeFs from 'node:fs';
import * as path from 'node:path';
import { readLeaseRecord } from './story-execution-fixture/target.mjs';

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

/** Owned remote Run inventory: one entry per physical start; unknown stays unresolved until exact verification. */
export function createInventory(journal) {
  const entries = [];
  return {
    entries,
    /** Journal the exact intent BEFORE the actual start is sent. */
    recordIntent(desc) {
      const seq = journal.intent('start', desc);
      const e = { seq, desc, outcome: null, runId: null };
      entries.push(e);
      return e;
    },
    settle(e, outcome, runId = null) {
      if (!['accepted', 'duplicate', 'not-sent', 'unknown'].includes(outcome))
        throw new TypeError('outcome invalid');
      e.outcome = outcome;
      e.runId = outcome === 'accepted' ? runId : null;
      journal.outcome(e.seq, 'start', { outcome, runId: e.runId });
    },
  };
}

/**
 * Tracked shutdown. `ops` is injected: describe(workflowId,runId,ms)->{status,verified}, terminate(workflowId,runId),
 * stopLocal() (worker generation + borrowers), closeLocal(). Remote unresolved => unresolved result even if local
 * resources settled; foreign/continued-as-new/unverified Runs are never terminated.
 */
export async function trackedShutdown({
  inventory,
  ops,
  journal,
  now = Date.now,
  deadlineMs = CLEANUP_DEADLINE_MS,
  canTerminate = false,
  lease = null,
}) {
  const end = now() + deadlineMs;
  const unresolved = [];
  await ops.latchNoNewWork();
  await ops.awaitBorrowers?.();
  for (const e of inventory.entries) {
    if (e.outcome === 'not-sent') continue;
    if (e.runId === null) {
      unresolved.push({ seq: e.seq, why: 'no-known-run' }); // unknown/duplicate: not dismissed
      continue;
    }
    let state = await ops.describe(
      e.desc.workflowId,
      e.runId,
      Math.min(RPC_CAP_MS, end - now()),
    );
    if (
      state?.verified === true &&
      state.status === 'running' &&
      canTerminate
    ) {
      const seq = journal.intent('terminate', {
        workflowId: e.desc.workflowId,
        runId: e.runId,
      });
      await ops.terminate(e.desc.workflowId, e.runId); // at most once
      journal.outcome(seq, 'terminate', {});
      while (now() < end && state?.status === 'running') {
        await ops.pause?.(250);
        state = await ops.describe(
          e.desc.workflowId,
          e.runId,
          Math.min(RPC_CAP_MS, end - now()),
        );
      }
    }
    if (!(state?.verified === true && TERMINAL.has(state.status)))
      unresolved.push({ seq: e.seq, why: 'not-terminal' });
  }
  await ops.stopLocal();
  await ops.closeLocal();
  const quiescent = unresolved.length === 0;
  if (lease !== null) {
    if (quiescent) await lease.markQuiescent();
    else await lease.markUnresolved(unresolved.length);
  }
  journal.outcome(
    journal.intent('shutdown', { count: inventory.entries.length }),
    'shutdown',
    {
      quiescent,
      unresolved: unresolved.length,
    },
  );
  return Object.freeze({ quiescent, unresolved });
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

/**
 * Real Temporal client adapter over an INJECTED @temporalio/client Client (opened only by the authorized runner).
 * Exact handles only: followRuns false, no latest-Run lookup, no namespace-wide operation. Nothing connects here.
 */
export function createTemporalClientAdapter({ client }) {
  const handle = (workflowId, runId) =>
    client.workflow.getHandle(workflowId, runId, { followRuns: false });
  return Object.freeze({
    async start({ descriptor, args }) {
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
    async describe(workflowId, runId) {
      const d = await handle(workflowId, runId).describe();
      const verified =
        d?.workflowId === workflowId &&
        d?.runId === runId &&
        d?.type !== undefined;
      return {
        verified,
        status: STATUS[d?.status?.name] ?? 'unknown',
      };
    },
    terminate: (workflowId, runId) =>
      handle(workflowId, runId).terminate('fixture-qualification-cleanup'),
    cancel: (workflowId, runId) => handle(workflowId, runId).cancel(),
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
  const { ctx, controller, shutdown } = await buildScenario({
    suite,
    admission,
    createTemporalClientAdapter,
    createLeaseAdapter,
  });
  let failure = null;
  try {
    await runScenario({ run, ctx, controller });
  } catch (error) {
    failure = error;
  }
  const res = shutdown === null ? { quiescent: true } : await shutdown();
  if (failure !== null) throw failure;
  if (res.quiescent !== true) throw new Error('runner: unresolved remote Run');
}
