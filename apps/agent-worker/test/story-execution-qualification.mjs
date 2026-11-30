// D06 E1 fixed qualification runner (14 T03; CONSTRUCTION 5.1, 5.2, 5.3). Not a test file: nothing runs on import and
// the ordinary test glob never matches it. The runner accepts an injected scenario function (offline harness
// tests); a real CLI would dynamically import only the fixed suite module after strict authorization, which is not
// implemented here (15/16 own those modules, absent until landed). No module path is accepted from the CLI.
import { Buffer } from 'node:buffer';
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
 * bytes equal to the journaled bytes. A known accepted Run ID must also match. Pure; returns a boolean.
 */
export function verifyAgainstIntent({ intent, workflowId, runId, first }) {
  if (!intent || intent.descriptor.workflowId !== workflowId) return false;
  if (intent.runId !== null && intent.runId !== runId) return false;
  if (first === null || first === undefined) return false;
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

/**
 * Real Temporal client adapter over an INJECTED @temporalio/client Client (opened only by the authorized runner).
 * Exact handles only: followRuns false, no latest-Run lookup, no namespace-wide operation. Nothing connects here.
 * Every start records its original intent (descriptor + raw start bytes) privately BEFORE the send; describe and
 * history only verify Runs against that intent (a foreign Run, or a Run of an unknown workflowId, is refused).
 */
export function createTemporalClientAdapter({
  client,
  namespace = null,
  encode = encodeStartBytes,
}) {
  const intents = new Map(); // workflowId -> { descriptor, startBytes, runId }
  const handle = (workflowId, runId) =>
    client.workflow.getHandle(workflowId, runId, { followRuns: false });
  async function firstEventOf(workflowId, runId) {
    return readFirstEvent(await handle(workflowId, runId).fetchHistory());
  }
  return Object.freeze({
    async start({ descriptor, args }) {
      intents.set(descriptor.workflowId, {
        descriptor: Object.freeze({ ...descriptor }),
        startBytes: encode([...args]),
        runId: null,
      });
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
        intents.get(descriptor.workflowId).runId = h.firstExecutionRunId;
        return { kind: 'accepted', runId: h.firstExecutionRunId };
      } catch (error) {
        if (error?.name === 'WorkflowExecutionAlreadyStartedError')
          return { kind: 'duplicate' };
        throw error;
      }
    },
    async describe(workflowId, runId) {
      const intent = intents.get(workflowId);
      if (intent === undefined) return { verified: false, status: 'unknown' };
      const d = await handle(workflowId, runId).describe();
      const first = await firstEventOf(workflowId, runId);
      const verified =
        d?.workflowId === workflowId &&
        d?.runId === runId &&
        d?.type === intent.descriptor.type &&
        verifyAgainstIntent({ intent, workflowId, runId, first });
      return {
        verified,
        status: STATUS[d?.status?.name] ?? 'unknown',
      };
    },
    /** Owned exact Run's first event and raw start bytes; refuses a Run that does not verify against its intent. */
    async history(workflowId, runId, supplied = null) {
      // Own start: stored intent. Relay start (made by the actual transport): the caller supplies the ORIGINAL
      // journaled descriptor + start bytes; verification is identical and grants no ownership.
      let intent = intents.get(workflowId);
      if (
        intent === undefined &&
        supplied?.descriptor?.workflowId === workflowId
      )
        intent = {
          descriptor: Object.freeze({ ...supplied.descriptor }),
          startBytes: Buffer.from(supplied.startBytes),
          runId: null,
        };
      if (intent === undefined) throw new Error('adapter: Run not owned');
      const first = await firstEventOf(workflowId, runId);
      if (!verifyAgainstIntent({ intent, workflowId, runId, first }))
        throw new Error('adapter: Run does not match its original intent');
      return Object.freeze({
        first,
        startBytes: Buffer.from(intent.startBytes),
      });
    },
    /** Known DescribeNamespace control RPC through the same counted channel. */
    async describeNamespace() {
      if (typeof namespace !== 'string')
        throw new Error('adapter: namespace not configured');
      const res = await client.workflowService.describeNamespace({
        namespace,
      });
      return Object.freeze({ namespaceId: res?.namespaceInfo?.id ?? null });
    },
    terminate: (workflowId, runId) =>
      handle(workflowId, runId).terminate('fixture-qualification-cleanup'),
    cancel: (workflowId, runId) => handle(workflowId, runId).cancel(),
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
  const res = shutdown === null ? { quiescent: true } : await shutdown();
  if (failure !== null) throw failure;
  if (res.quiescent !== true) throw new Error('runner: unresolved remote Run');
}
