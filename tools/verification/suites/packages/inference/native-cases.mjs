// IF-E1-16 T03: native typed-inference fixture cases (construction only; inert on import).
// No dependency is loaded, connected, spawned or created at module evaluation. Everything live is resolved
// lazily inside createNativeFixture (after runner admission) or inside a case run.
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDisposalRegistry, synthesizeCompletionBody } from './fixture-db.mjs';
import { checkDeadline, deriveCleanupControl } from './deadline-control.mjs';

const WORKFLOW_PATH = fileURLToPath(
  new URL('../../../../../packages/ai/inference/test/native/typed-inference.workflow.ts', import.meta.url),
);
const PLUGIN_URL = new URL('../../../../../packages/ai/inference/dist/plugin.js', import.meta.url).href;
const importFixed = (rel) => import(new URL(rel, import.meta.url).href);

export const NATIVE_QUEUE = 'if-e1-typed-fixture';
export const NATIVE_WORKFLOW_TYPE = 'typedInferenceMission';
export const RUN_CEILING_MS = 150_000;
export const NATIVE_CLEANUP_MS = 60_000; // cap of a derived fresh cleanup control when the runner granted none
/** Terminal statuses accepted for owned cleanup; continued-as-new is deliberately absent. */
export const TERMINAL_ALLOWLIST = Object.freeze(['COMPLETED', 'FAILED', 'CANCELLED', 'TERMINATED', 'TIMED_OUT']);
export const NATIVE_CASE_IDS = Object.freeze([
  'native-direct', 'native-read', 'native-unbound', 'native-replacement-replay', 'native-cancel',
]);

const fail = (code) => Object.assign(new Error(code), { code });
const must = (cond, code) => { if (!cond) throw fail(code); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const statusName = (d) => String(d?.status?.name ?? '');

/** Offline SDK bundle for the exact fixture Workflow. Uses the injected bundler; no resource use. */
export async function bundleTypedFixture(bundleWorkflowCode) {
  must(typeof bundleWorkflowCode === 'function', 'adapter-missing');
  return bundleWorkflowCode({ workflowsPath: WORKFLOW_PATH });
}

/**
 * Admitted native fixture. `admission` is the runner admission `{address, recordCustody, attemptId}` (already
 * verified by the runner). deps may override any lazily resolved piece (tests); live defaults load only here.
 */
export async function createNativeFixture(admission, deps = {}) {
  must(admission && typeof admission.address === 'string' && admission.address !== '', 'admission-required');
  must(typeof admission.recordCustody === 'function' && typeof admission.attemptId === 'string', 'admission-required');
  const ns = deps.namespaces ?? await importFixed('../../../../../infra/platform/temporal/namespaces.mjs');
  const commands = deps.commands ?? await importFixed('../../../../../infra/platform/common/commands.mjs');
  const qual = deps.qualification ?? await importFixed('../../../../../packages/foundation/temporal-runtime/verification/qualification.mjs');
  const runtime = deps.runtime ?? await import('@offscreen/temporal-runtime');
  const worker = deps.worker ?? await import('@temporalio/worker');
  const clientMod = deps.clientModule ?? await import('@temporalio/client');

  // Disposal registry (shared with the SQL fixture when the runner composes them) and runner journal facade (optional).
  const registry = deps.registry ?? admission.registry ?? createDisposalRegistry({ journal: admission.journal ?? null });
  const rjournal = admission.journal ?? null;
  // IF-E1-22 3: the WHOLE phase control {signal,deadlineMs,now,cleanupDeadlineMs,owns} (isolated callers may supply only a signal).
  const mkControl = (c) => ({ signal: c?.signal ?? null, deadlineMs: c?.deadlineMs ?? null, now: c?.now ?? null, cleanupDeadlineMs: c?.cleanupDeadlineMs ?? null, owns: c?.owns ?? null });
  let control = mkControl(admission);
  const isBounded = (c) => c !== null && typeof c === 'object' && (c.deadlineMs !== null || typeof c.owns === 'function');
  const checkpoint = () => { checkDeadline(control); };
  // Namespace owner commands use the runner's guarded rich command (existing `{run}` injection); absent only for isolated fixtures.
  const nsOpts = typeof admission.run === 'function' ? { run: admission.run } : {};
  const custody = qual.createCustody(admission.recordCustody, 'inference-native', {});
  const name = `offscreen-agent-poc-${randomUUID().replaceAll('-', '')}`;
  checkpoint(); // nothing is journaled or issued once the phase is expired/aborted/fenced
  const intentOp = custody.intent('namespace-intent', { profileId: 'dev', namespace: name, retentionDays: 1 });
  // Resource intent is journaled BEFORE the namespace is admitted/created; acknowledgement (id) follows below.
  rjournal?.append({ event: 'resource-intent', kind: 'temporal-namespace', plannedName: name });
  let nsAdmission;
  try {
    nsAdmission = ns.createQualificationNamespace('dev', name, {
      authorized: true, retentionDays: 1, expectedTarget: commands.assertPlatformTarget('dev', nsOpts), ...nsOpts,
    });
  } catch (error) {
    custody.best('namespace-refused', intentOp, { namespace: name, reason: String(error?.code ?? 'refused'), residualName: error?.residualName ?? undefined });
    throw error;
  }
  // The created namespace's exact ID is acknowledged in custody BEFORE any further deadline check or re-verification command.
  custody.result('namespace-admitted', intentOp, { namespace: nsAdmission.name, namespaceId: nsAdmission.id, retentionDays: 1, ok: true });
  rjournal?.append({ event: 'resource-acquired', ownerReceiptId: String(nsAdmission.id), kind: 'temporal-namespace' });
  checkpoint();
  ns.assertQualificationNamespaceAdmission(nsAdmission, nsOpts);
  checkpoint();
  const scoped = qual.createCustody(admission.recordCustody, 'inference-native', { namespaceId: nsAdmission.id });
  const host = await runtime.openTemporalHost({ address: admission.address, namespace: nsAdmission.name });
  const owned = [];
  // The acknowledged host/worker handles are registered before any later check can refuse.
  registry.register('temporal-host', 'host-and-client', () => host.close());
  registry.register('temporal-worker', 'fixture-worker', () => host.stopWorker());
  checkpoint();
  let generation = 0;
  let closeP = null;
  let bundle = null;
  // IF-E1-23 T02: a refusal propagates to the composed acquisition owner, which already registered host and worker, derives the bounded
  // cleanup control and withholds disposal after the fence. No direct close here (it would bypass the registry and the deadline gate).
  await qual.verifyEndpointNamespace(host.client, nsAdmission);
  const getBundle = async () => (bundle ??= await bundleTypedFixture(worker.bundleWorkflowCode));
  /** Fresh bounded cleanup control: the runner-granted one, else derived from the phase (capped, inside absolute grace); null only for isolated fixtures. */
  const cleanupControl = (given) => {
    if (given !== undefined && given !== null) return given;
    return isBounded(control) ? deriveCleanupControl(control, NATIVE_CLEANUP_MS).control : null;
  };

  const api = {
    admission: nsAdmission, host, client: host.client, custody: scoped, queue: NATIVE_QUEUE, owned, clientModule: clientMod,
    workflowBundle: getBundle,
    async startWorker({ plugin, activities }) {
      checkpoint();
      if (ns.assertQualificationNamespaceAdmission(nsAdmission, nsOpts) !== nsAdmission) throw fail('admission-refused');
      checkpoint();
      generation += 1;
      const op = scoped.intent('worker-start-intent', { queue: NATIVE_QUEUE, generation });
      try {
        const workflowBundle = await getBundle();
        checkpoint(); // after bundling/namespace verification, before the new Worker starts
        const running = await host.startWorker({ taskQueue: NATIVE_QUEUE, workflowBundle, plugins: [plugin], activities });
        scoped.result('worker-start-result', op, { queue: NATIVE_QUEUE, generation, outcome: 'started' });
        return running;
      } catch (error) {
        scoped.best('worker-start-result', op, { queue: NATIVE_QUEUE, generation, outcome: 'failed' });
        throw error;
      }
    },
    /**
     * IF-E1-23 T02: the new host stop is admitted immediately before invocation, with NO await between check and call. Ordinary stops use the
     * phase checkpoint; `{cleanup:true}` (cancellation `finally`) derives a fresh bounded cleanup control from the attached phase (same owns/G,
     * fresh signal, NATIVE_CLEANUP_MS cap) so an expired ordinary phase inside grace may still stop, never at/after G or after lost ownership.
     * A refusal is a rejection. The host's actual result is returned and an already-started stop is never interrupted. Isolated fixtures
     * without a bounded control stay supported (no check).
     */
    async stopWorker({ cleanup = false } = {}) {
      if (cleanup) { const cc = cleanupControl(); if (cc !== null) checkDeadline(cc); } else checkpoint();
      return host.stopWorker();
    },
    registry, checkpoint,
    remainingMs: () => { checkpoint(); return control.deadlineMs === null ? Infinity : Math.max(1, Math.floor(control.deadlineMs - control.now())); },
    attach: (next = {}) => { control = mkControl(next); },
    /** Cleanup only owned acknowledged runs; any non-terminal remainder is ambiguous (never PASS). `ctl` is the fresh bounded cleanup control. */
    async cleanup(given) {
      const unresolved = [];
      let cc = null; let authority = true;
      try { cc = cleanupControl(given); } catch { authority = false; }
      const may = () => { if (!authority) return false; try { checkDeadline(cc); return true; } catch { return false; } };
      for (const run of owned) {
        const handle = host.client.workflow.getHandle(run.workflowId, run.runId, { followRuns: false });
        const op = scoped.intent('cleanup-intent', { workflowId: run.workflowId, runId: run.runId, kind: 'owned-run' }, true);
        let outcome = 'failed';
        try {
          // Every NEW describe/terminate is checked first; a crossed deadline records uncertainty and never starts the next effect.
          if (!may()) throw fail('cleanup-expired');
          let d = await handle.describe();
          if (!TERMINAL_ALLOWLIST.includes(statusName(d))) {
            if (!may()) throw fail('cleanup-expired');
            await handle.terminate('if-e1 owned cleanup');
            if (!may()) throw fail('cleanup-expired');
            d = await handle.describe();
          }
          outcome = TERMINAL_ALLOWLIST.includes(statusName(d)) ? 'cleaned' : 'uncertain';
        } catch { outcome = 'uncertain'; }
        scoped.best('cleanup-result', op, { workflowId: run.workflowId, runId: run.runId, outcome });
        if (outcome !== 'cleaned') unresolved.push(run.runId);
      }
      return { ok: unresolved.length === 0, unresolved };
    },
    /** Disposal covers owned Runs, worker, host/client (and every other registered handle); any failure is ambiguous. */
    close(given) {
      if (closeP !== null) return closeP; // actual outcome memoized (a failed disposal is never later reported as success)
      let cc;
      try { cc = cleanupControl(given); } catch { return Promise.reject(fail('cleanup-ambiguous')); } // no authority: nothing disposed, not memoized
      closeP = (async () => {
        await registry.disposeAll(cc ?? undefined);
        try { rjournal?.append({ event: registry.failed ? 'resource-unresolved' : 'resource-released', kind: 'temporal-namespace', retained: true }); } catch { /* journal-only */ }
        if (registry.failed) throw fail('cleanup-ambiguous');
      })();
      return closeP;
    },
  };
  // A fulfilled `{ok:false}` cleanup result is a failed disposal (the registry treats fulfillment as success), so it must throw here.
  registry.register('owned-runs', 'owned-workflow-runs', async (ctl) => { const c = await api.cleanup(ctl); if (c?.ok !== true) throw fail('cleanup-ambiguous'); });
  return Object.freeze(api);
}

/**
 * Real native custody adapters for createSqlHarness({native}). verifyAdmission queries the live Temporal service
 * (namespace identity + exact RUNNING Run of the fixture Workflow type/queue); verifyTerminal is the compiled
 * verifyNativeTerminal bound to the fixture client. Nothing is queried at construction.
 */
export async function createNativeCustodyAdapters(native, deps = {}) {
  must(native?.client?.workflowService && native.client.workflow && native.admission?.id && native.admission?.name, 'adapter-missing');
  const evidence = deps.nativeEvidence ?? await importFixed('../../../../../tools/inference-custody/dist/src/native-evidence.js');
  const verifyNativeTerminal = evidence.verifyNativeTerminal ?? evidence.default?.verifyNativeTerminal;
  must(typeof verifyNativeTerminal === 'function', 'adapter-missing');
  const { client, admission } = native;
  return Object.freeze({
    namespaceId: admission.id,
    namespaceName: admission.name,
    async verifyAdmission(intent) {
      const n = intent?.native;
      must(n && n.namespaceId === admission.id && n.namespaceName === admission.name, 'admission-namespace-binding');
      must(typeof n.workflowId === 'string' && n.workflowId !== '' && typeof n.runNativeId === 'string' && n.runNativeId !== '', 'admission-run-binding');
      must(n.workflowType === NATIVE_WORKFLOW_TYPE && n.taskQueue === NATIVE_QUEUE, 'admission-type-queue');
      const ns = await client.workflowService.describeNamespace({ namespace: admission.name });
      must(ns?.namespaceInfo?.name === admission.name && ns.namespaceInfo.id === admission.id, 'admission-namespace-live');
      const d = await client.workflow.getHandle(n.workflowId, n.runNativeId, { followRuns: false }).describe();
      must(d.workflowId === n.workflowId && d.runId === n.runNativeId, 'admission-run-live');
      must(statusName(d) === 'RUNNING', 'admission-not-running');
      must(d.type === NATIVE_WORKFLOW_TYPE && d.taskQueue === NATIVE_QUEUE, 'admission-live-type-queue');
      return Object.freeze({ namespaceId: admission.id, workflowId: n.workflowId, runNativeId: n.runNativeId, observed: 'running' });
    },
    verifyTerminal: (binding) => verifyNativeTerminal(client, binding),
  });
}

/**
 * Offline fake provider transport. fetch(url, init) returns a real Response shaped for the real OpenRouter
 * normalizer. Phase derives from the request body (`tools` present => tool phase). Modes: normal | hold-known
 * (resolves its body after releaseHold()) | hold-unknown (rejects on abort; never resolves otherwise).
 */
export function createFakeProvider({ counter = { n: 0 }, checkpoint = null } = {}) {
  let mode = 'normal';
  let gate = null;
  let inFlight = 0;
  const waiters = [];
  const newGate = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
  const bodyFor = (init) => {
    let request;
    try { request = JSON.parse(String(init?.body ?? '')); } catch { throw fail('fake-request-invalid'); }
    must(request !== null && typeof request === 'object', 'fake-request-invalid');
    const phase = Object.hasOwn(request, 'tools') ? 'tool' : 'terminal';
    return synthesizeCompletionBody({ phase, id: `gen-${randomUUID()}`, input: 78000, output: 500, charge: 12000 });
  };
  const response = (text) => new Response(text, { status: 200, headers: { 'content-type': 'application/json' } });
  const settleFlight = () => { inFlight -= 1; };
  return {
    counter,
    count: () => counter.n,
    mode: () => mode,
    setMode(next) {
      must(['normal', 'hold-known', 'hold-unknown'].includes(next), 'fake-mode-invalid');
      mode = next;
      gate = next === 'normal' ? null : newGate();
    },
    arrived: () => (inFlight > 0 ? Promise.resolve() : new Promise((resolve) => { waiters.push(resolve); })),
    releaseHold() { gate?.resolve(); },
    async fetch(_url, init) {
      checkpoint?.(); // refused BEFORE a new fetch is counted; an already in-flight response keeps the existing guard/settlement semantics
      counter.n += 1;
      const text = bodyFor(init);
      if (mode === 'normal') return response(text);
      inFlight += 1;
      for (const w of waiters.splice(0)) w();
      if (mode === 'hold-known') {
        try { await gate.promise; } finally { settleFlight(); }
        return response(text);
      }
      return new Promise((_resolve, reject) => {
        const signal = init?.signal;
        const abort = () => { settleFlight(); reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); };
        if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
      });
    },
  };
}

/** True while an operation of this fixture still carries a dispatched/uncertain attempt that is not closed. */
export async function unresolvedExposure(ctx) {
  const r = await ctx.sql.q(`SELECT count(*)::int c FROM inference_attempt a JOIN inference_operation o ON o.id=a.operation_id WHERE a.state IN ('dispatched','uncertain') AND o.state <> 'closed'`);
  return r[0].c;
}
const assertNoPriorExposure = async (ctx) => { must((await unresolvedExposure(ctx)) === 0, 'prior-exposure-unresolved'); };

// ---------------------------------------------------------------------------------------------------------------
// History helpers (field-presence based; no enum dependency)
// ---------------------------------------------------------------------------------------------------------------
export function summarizeHistory(history) {
  const out = { scheduled: [], completed: [], workflowTasksCompleted: 0, events: history?.events?.length ?? 0 };
  for (const e of history?.events ?? []) {
    const s = e.activityTaskScheduledEventAttributes;
    if (s) out.scheduled.push({ eventId: String(e.eventId), type: s.activityType?.name });
    const c = e.activityTaskCompletedEventAttributes;
    if (c) out.completed.push({ eventId: String(e.eventId), scheduledEventId: String(c.scheduledEventId) });
    if (e.workflowTaskCompletedEventAttributes) out.workflowTasksCompleted += 1;
  }
  out.count = (type) => out.scheduled.filter((x) => x.type === type).length;
  out.completedCount = (type) => {
    const ids = new Set(out.scheduled.filter((x) => x.type === type).map((x) => x.eventId));
    return out.completed.filter((x) => ids.has(x.scheduledEventId)).length;
  };
  return out;
}

/** Bounded poll on the local MONOTONIC clock; the phase checkpoint precedes every predicate and sleep, and the sleep never exceeds the remaining phase time. */
async function until(fn, ms, code, ctx = {}) {
  const start = performance.now();
  for (;;) {
    ctx.checkpoint?.();
    const v = await fn();
    if (v) return v;
    if (performance.now() - start > ms) throw fail(code);
    ctx.checkpoint?.();
    const left = ctx.remainingMs?.() ?? Infinity;
    await sleep(Math.max(1, Math.min(250, left)));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Case machinery
// ---------------------------------------------------------------------------------------------------------------
/**
 * ctx: { native: createNativeFixture result, sql: fixture-db ctx, harness: createSqlHarness(...)(sql) result,
 *        fake: {fetch, count(), setMode('hold-known'|'hold-unknown'|'normal'), arrived(): Promise, releaseHold()} }
 */
async function makePlugin(ctx, { inert = false } = {}) {
  const { createFixtureGuardedPlugin } = await import(PLUGIN_URL);
  const ports = await ctx.harness.ports();
  const refuse = () => { throw fail('replay-effect'); };
  return createFixtureGuardedPlugin({
    custody: inert ? new Proxy({}, { get: refuse }) : ports.runtime,
    namespaceId: ctx.native.admission.id,
    namespaceName: ctx.native.admission.name,
    fakeFetch: inert ? refuse : ctx.fake.fetch,
    clock: { wallMs: () => Date.now(), monotonicMs: () => performance.now() },
  });
}

function readActivities(counter, checkpoint = null) {
  return { dispatchRead: async (request) => { checkpoint?.(); counter.n += 1; return `pinned-source:${request?.input?.id ?? ''}`; } };
}

async function startRun(ctx, { recipeId, control, readCounter }) {
  const { native } = ctx;
  const mod = native.clientModule;
  const { typedMissionWorkflowId } = await import('@offscreen/agent-core');
  ctx.checkpoint?.(); // immediately before the intent and the new Workflow start (no await in between)
  const missionId = randomUUID();
  const workflowId = typedMissionWorkflowId(missionId);
  const mission = { version: 1, missionId, recipeId, input: 'e1 fixture input' };
  const op = native.custody.intent('workflow-start-intent', { workflowId, queue: NATIVE_QUEUE });
  let handle;
  try {
    handle = await native.client.workflow.start(NATIVE_WORKFLOW_TYPE, {
      taskQueue: NATIVE_QUEUE, workflowId, args: control ? [mission, control] : [mission],
      workflowIdConflictPolicy: mod.WorkflowIdConflictPolicy?.FAIL ?? 1,
      workflowIdReusePolicy: mod.WorkflowIdReusePolicy.REJECT_DUPLICATE,
      workflowExecutionTimeout: '150s',
    });
  } catch (error) {
    native.custody.best('workflow-start-result', op, { workflowId, outcome: 'uncertain' });
    throw fail('ambiguous-start');
  }
  const runId = handle.firstExecutionRunId;
  must(typeof runId === 'string' && runId !== '', 'no-first-run-id');
  native.owned.push({ workflowId, runId });
  native.custody.result('workflow-start-result', op, { workflowId, runId, outcome: 'acknowledged' });
  const exact = native.client.workflow.getHandle(workflowId, runId, { followRuns: false });
  const d = await exact.describe();
  must(d.workflowId === workflowId && d.runId === runId, 'describe-identity');
  must(d.taskQueue === NATIVE_QUEUE && d.type === NATIVE_WORKFLOW_TYPE, 'describe-queue-type');
  must(statusName(d) === 'RUNNING', 'not-running-before-release');
  return { mission, workflowId, runId, handle: exact, readCounter };
}

async function openFor(ctx, run, recipeId = 'read-then-result.v1') {
  ctx.checkpoint?.();
  const s = await ctx.harness.newScenario(recipeId === 'direct.v1' ? { recipeId } : {});
  // Real admission: the harness verifies the exact acknowledged Run live before the operation opens.
  const opened = await ctx.harness.open(s, { recipeId, nativeRun: { workflowId: run.workflowId, runId: run.runId } });
  must(opened?.kind === 'ok', 'open-refused');
  // Open operation exists only for that exact Run.
  const bound = await ctx.harness.operationNative(s.operationId);
  must(bound?.workflowId === run.workflowId && bound.runNativeId === run.runId && bound.namespaceId === ctx.native.admission.id, 'operation-native-mismatch');
  return s;
}

async function dbReceipts(ctx, s) {
  const a = [await ctx.harness.attemptCounts(s.operationId)];
  const f = await ctx.sql.q('SELECT settled_microusd::text s, reserved_microusd::text r FROM storyteller_funding WHERE id=$1', [s.accountId]);
  const r = await ctx.sql.q('SELECT settled_microusd::text s, reserved_microusd::text r FROM storyteller_run WHERE id=$1', [s.runId]);
  const charges = (await ctx.sql.q(`SELECT actual_microusd::text a FROM inference_attempt WHERE operation_id=$1 AND state='settled' ORDER BY dispatch_at, id`, [s.operationId])).map((x) => Number(x.a));
  return { attempts: a[0].attempts, settled: a[0].settled, fundingSettled: Number(f[0].s), fundingReserved: Number(f[0].r), runSettled: Number(r[0].s), runReserved: Number(r[0].r), charges };
}

const history = async (run) => summarizeHistory(await run.handle.fetchHistory());

async function withWorker(ctx, readCounter, fn) {
  ctx.checkpoint?.();
  await ctx.native.startWorker({ plugin: await makePlugin(ctx), activities: readActivities(readCounter, ctx.checkpoint) });
  return fn();
}

async function finish(ctx, run, s) {
  ctx.checkpoint?.();
  const outcome = await run.handle.result();
  const d = await run.handle.describe();
  must(statusName(d) === 'COMPLETED', 'not-completed');
  must(outcome?.status === 'completed', 'outcome-not-completed');
  return outcome;
}

async function successCase(ctx, recipeId) {
  await assertNoPriorExposure(ctx);
  const reads = { n: 0 };
  const expectedFetch = recipeId === 'direct.v1' ? 1 : 2;
  const envelope = recipeId === 'direct.v1' ? 19815 : 39630;
  const charged = 12000 * expectedFetch;
  const remainder = envelope - charged; // 15630 (two-round) / 7815 (direct): stays reserved until closure
  const before = ctx.fake.count();
  const run = await startRun(ctx, { recipeId, readCounter: reads });
  const s = await openFor(ctx, run, recipeId);
  await withWorker(ctx, reads, async () => {
    const early = await dbReceipts(ctx, s);
    must(early.settled === 0 && ctx.fake.count() === before, 'effect-before-release');
    must(early.fundingReserved === envelope && early.runReserved === envelope, 'envelope-not-reserved');
    ctx.checkpoint?.();
    await run.handle.signal('if-e1-release');
    await run.handle.result();
  });
  const outcome = await finish(ctx, run, s);
  const h = await history(run);
  const physical = ctx.fake.count() - before;
  const db = await dbReceipts(ctx, s);
  must(physical === expectedFetch, 'physical-fetch-count');
  must(h.count('invokeModel') === expectedFetch, 'history-model-count');
  must(h.completedCount('invokeModel') === expectedFetch, 'history-model-completed');
  must(h.count('dispatchRead') === (recipeId === 'direct.v1' ? 0 : 1) && reads.n === h.count('dispatchRead'), 'history-read-count');
  must(db.attempts === expectedFetch && db.settled === expectedFetch, 'db-receipts-vs-history');
  // Per round and in total: 12000 per charge; the unused envelope remainder stays reserved until closure.
  must(db.charges.length === expectedFetch && db.charges.every((c) => c === 12000), 'settled-amount-per-round');
  must(db.fundingSettled === charged && db.runSettled === charged, 'settled-amount');
  must(db.fundingReserved === remainder && db.runReserved === remainder, 'remainder-before-close');
  must(outcome.value && typeof outcome.value.answer === 'string', 'valid-result');
  await ctx.native.stopWorker(); ctx.checkpoint?.(); // after an ordinary stop, before the next ordinary effect
  // Real terminal path: runtime closeOperation verifies the actual COMPLETED Run via verifyNativeTerminal (no synthetic registry).
  const closed = await ctx.harness.closeOperation(s, { reason: 'terminal' });
  must(closed?.kind === 'ok', 'close-refused');
  const after = await dbReceipts(ctx, s);
  must(after.fundingSettled === charged && after.runSettled === charged, 'close-no-second-debit');
  must(after.fundingReserved === 0 && after.runReserved === 0, 'reserve-not-released-on-close');
  return { workflowId: run.workflowId, runId: run.runId, physical, remainderBeforeClose: remainder, db: after };
}

async function unboundCase(ctx) {
  await assertNoPriorExposure(ctx);
  const reads = { n: 0 };
  const before = ctx.fake.count();
  const run = await startRun(ctx, { recipeId: 'read-then-result.v1', readCounter: reads });
  // Deliberately no operation open/bind for this Run.
  await withWorker(ctx, reads, async () => { ctx.checkpoint?.(); await run.handle.signal('if-e1-release'); await run.handle.result().catch(() => {}); });
  const d = await run.handle.describe();
  const h = await history(run);
  await ctx.native.stopWorker(); ctx.checkpoint?.(); // after an ordinary stop, before the next ordinary effect
  must(ctx.fake.count() === before, 'unbound-fetch');
  must(reads.n === 0 && h.count('dispatchRead') === 0, 'unbound-read');
  let outcome = null;
  try { outcome = await run.handle.result(); } catch { outcome = null; }
  must(!(outcome?.status === 'completed'), 'unbound-success');
  must(statusName(d) !== 'CONTINUED_AS_NEW', 'continued-as-new');
  const rows = await ctx.sql.q(`SELECT count(*)::int c FROM inference_attempt a JOIN inference_operation o ON o.id=a.operation_id WHERE convert_from(o.run_native_id,'UTF8') = $1`, [run.runId]);
  must(rows[0].c === 0, 'unbound-attempt');
  return { workflowId: run.workflowId, runId: run.runId, fetches: 0 };
}

async function replacementReplayCase(ctx) {
  await assertNoPriorExposure(ctx);
  const reads = { n: 0 };
  const before = ctx.fake.count();
  const run = await startRun(ctx, { recipeId: 'read-then-result.v1', control: 'hold-after-tool', readCounter: reads });
  const s = await openFor(ctx, run);
  await withWorker(ctx, reads, async () => { ctx.checkpoint?.(); await run.handle.signal('if-e1-release'); });
  await until(async () => { const h = await history(run); return h.completedCount('dispatchRead') === 1 && h.workflowTasksCompleted > 0; }, 60_000, 'tool-not-settled', ctx);
  const mid = await history(run);
  must(ctx.fake.count() - before === 1 && mid.count('invokeModel') === 1, 'pre-replacement-count');
  const midDb = await dbReceipts(ctx, s);
  await ctx.native.stopWorker(); ctx.checkpoint?.(); // after an ordinary stop, before the next ordinary effect
  // Replacement: same namespace/queue/fake guard, same Run; no resend.
  await withWorker(ctx, reads, async () => {
    const d = await run.handle.describe();
    must(d.runId === run.runId && statusName(d) === 'RUNNING', 'replacement-run');
    ctx.checkpoint?.();
    await run.handle.signal('if-e1-continue');
    await run.handle.result();
  });
  const outcome = await finish(ctx, run, s);
  const h = await history(run);
  const db = await dbReceipts(ctx, s);
  must(ctx.fake.count() - before === 2, 'post-replacement-fetch');
  must(h.count('invokeModel') === 2 && h.count('dispatchRead') === 1 && reads.n === 1, 'history-no-resend');
  must(db.attempts === 2 && db.settled === 2 && db.fundingSettled === 24000 && midDb.attempts === 1, 'db-no-second-grant');
  must(outcome.status === 'completed', 'replacement-outcome');
  await ctx.native.stopWorker(); ctx.checkpoint?.(); // after an ordinary stop, before the next ordinary effect
  // Replay of completed exact history with inert guard: zero provider/DB effects.
  const { Worker } = ctx.workerModule ?? await import('@temporalio/worker');
  const fetchBefore = ctx.fake.count();
  const dbBefore = await dbReceipts(ctx, s);
  const hist = await run.handle.fetchHistory();
  await Worker.runReplayHistory(
    { workflowBundle: await ctx.native.workflowBundle(), plugins: [await makePlugin(ctx, { inert: true })] },
    hist, run.workflowId,
  );
  const dbAfter = await dbReceipts(ctx, s);
  must(ctx.fake.count() === fetchBefore && JSON.stringify(dbAfter) === JSON.stringify(dbBefore), 'replay-effect');
  const closed = await ctx.harness.closeOperation(s, { reason: 'terminal' });
  must(closed?.kind === 'ok', 'close-refused');
  return { workflowId: run.workflowId, runId: run.runId, replayEvents: hist.events.length };
}

async function cancelCase(ctx, known) {
  ctx.checkpoint?.();
  await assertNoPriorExposure(ctx);
  const reads = { n: 0 };
  const before = ctx.fake.count();
  ctx.fake.setMode(known ? 'hold-known' : 'hold-unknown');
  const run = await startRun(ctx, { recipeId: 'read-then-result.v1', readCounter: reads });
  const s = await openFor(ctx, run);
  try {
    await withWorker(ctx, reads, async () => {
      ctx.checkpoint?.();
      await run.handle.signal('if-e1-release');
      await Promise.race([ctx.fake.arrived(), sleep(60_000).then(() => { throw fail('transport-not-reached'); })]);
      const dispatched = await ctx.sql.q(`SELECT count(*)::int c FROM inference_attempt WHERE operation_id=$1 AND state IN ('dispatched','uncertain','settled')`, [s.operationId]);
      must(dispatched[0].c === 1, 'not-after-durable-dispatch');
      ctx.checkpoint?.(); // after the await-bearing reads above, immediately before the new cancel intent and request
      const op = ctx.native.custody.intent('cleanup-intent', { workflowId: run.workflowId, runId: run.runId, kind: 'cancel' });
      await run.handle.cancel();
      ctx.native.custody.result('cleanup-result', op, { workflowId: run.workflowId, runId: run.runId, outcome: 'cancel-requested' });
      ctx.fake.releaseHold();
      await run.handle.result().catch(() => {});
    });
  } finally {
    ctx.fake.setMode('normal');
    // IF-E1-23 T02: bounded cleanup stop; a refusal/failure fails the case (never swallowed) and cannot flow into ordinary effects below.
    await ctx.native.stopWorker({ cleanup: true });
  }
  ctx.checkpoint?.();
  const d = await run.handle.describe();
  must(TERMINAL_ALLOWLIST.includes(statusName(d)) && statusName(d) !== 'COMPLETED', 'cancel-terminal');
  const rows = await ctx.sql.q(`SELECT state FROM inference_attempt WHERE operation_id=$1`, [s.operationId]);
  const db = await dbReceipts(ctx, s);
  must(ctx.fake.count() - before === 1, 'cancel-duplicate-fetch');
  if (known) {
    must(rows.length === 1 && rows[0].state === 'settled' && db.fundingSettled === 12000, 'known-not-settled');
    // The Run is verified terminal and its attempt settled: close through the ACTUAL native terminal verification path so no
    // reservation or open operation remains before the unknown-cancellation Run starts.
    // (no second stop: the cancellation `finally` stop above must already have succeeded to reach this point)
    ctx.checkpoint?.();
    const closed = await ctx.harness.closeOperation(s, { reason: 'terminal' });
    must(closed?.kind === 'ok', 'known-close-refused');
    const after = await dbReceipts(ctx, s);
    must(after.fundingSettled === 12000 && after.runSettled === 12000, 'known-close-changed-settlement');
    must(after.fundingReserved === 0 && after.runReserved === 0, 'known-reserve-not-released');
    const opState = await ctx.sql.q('SELECT state FROM inference_operation WHERE id=$1', [s.operationId]);
    must(opState.length === 1 && opState[0].state === 'closed', 'known-operation-not-closed');
  } else {
    must(rows.length === 1 && rows[0].state !== 'settled', 'unknown-settled');
    must(db.fundingSettled === 0 && db.fundingReserved > 0, 'unknown-liability-released');
  }
  return { workflowId: run.workflowId, runId: run.runId, known, state: rows[0]?.state };
}

/** Frozen ordered `{id, run}` descriptors; nothing is invoked until run(ctx) after admission. */
export function createNativeCases(_deps = {}) {
  const run = {
    'native-direct': (ctx) => successCase(ctx, 'direct.v1'),
    'native-read': (ctx) => successCase(ctx, 'read-then-result.v1'),
    'native-unbound': (ctx) => unboundCase(ctx),
    'native-replacement-replay': (ctx) => replacementReplayCase(ctx),
    'native-cancel': async (ctx) => ({ known: await cancelCase(ctx, true), unknown: await cancelCase(ctx, false) }),
  };
  return Object.freeze(NATIVE_CASE_IDS.map((id) => Object.freeze({ id, run: run[id] })));
}
