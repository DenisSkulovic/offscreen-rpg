// IF-E1-16 T03: native typed-inference fixture cases (construction only; inert on import).
// No dependency is loaded, connected, spawned or created at module evaluation. Everything live is resolved
// lazily inside createNativeFixture (after runner admission) or inside a case run.
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const WORKFLOW_PATH = fileURLToPath(
  new URL('../../../../../packages/ai/inference/test/native/typed-inference.workflow.ts', import.meta.url),
);
const PLUGIN_URL = new URL('../../../../../packages/ai/inference/dist/plugin.js', import.meta.url).href;
const importFixed = (rel) => import(new URL(rel, import.meta.url).href);

export const NATIVE_QUEUE = 'if-e1-typed-fixture';
export const NATIVE_WORKFLOW_TYPE = 'typedInferenceMission';
export const RUN_CEILING_MS = 150_000;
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
  const qual = deps.qualification ?? await importFixed('../../../../../packages/platform/temporal-runtime/test/qualification.mjs');
  const runtime = deps.runtime ?? await import('@offscreen/temporal-runtime');
  const worker = deps.worker ?? await import('@temporalio/worker');
  const clientMod = deps.clientModule ?? await import('@temporalio/client');

  const custody = qual.createCustody(admission.recordCustody, 'inference-native', {});
  const name = `offscreen-agent-poc-${randomUUID().replaceAll('-', '')}`;
  const intentOp = custody.intent('namespace-intent', { profileId: 'dev', namespace: name, retentionDays: 1 });
  let nsAdmission;
  try {
    nsAdmission = ns.createQualificationNamespace('dev', name, {
      authorized: true, retentionDays: 1, expectedTarget: commands.assertPlatformTarget('dev'),
    });
  } catch (error) {
    custody.best('namespace-refused', intentOp, { namespace: name, reason: String(error?.code ?? 'refused'), residualName: error?.residualName ?? undefined });
    throw error;
  }
  ns.assertQualificationNamespaceAdmission(nsAdmission);
  custody.result('namespace-admitted', intentOp, { namespace: nsAdmission.name, namespaceId: nsAdmission.id, retentionDays: 1, ok: true });
  const scoped = qual.createCustody(admission.recordCustody, 'inference-native', { namespaceId: nsAdmission.id });
  const host = await runtime.openTemporalHost({ address: admission.address, namespace: nsAdmission.name });
  const owned = [];
  let generation = 0;
  let closed = false;
  let bundle = null;
  try {
    await qual.verifyEndpointNamespace(host.client, nsAdmission);
  } catch (error) {
    await host.close().catch(() => {});
    throw error;
  }
  const getBundle = async () => (bundle ??= await bundleTypedFixture(worker.bundleWorkflowCode));

  return Object.freeze({
    admission: nsAdmission, host, client: host.client, custody: scoped, queue: NATIVE_QUEUE, owned, clientModule: clientMod,
    workflowBundle: getBundle,
    async startWorker({ plugin, activities }) {
      if (ns.assertQualificationNamespaceAdmission(nsAdmission) !== nsAdmission) throw fail('admission-refused');
      generation += 1;
      const op = scoped.intent('worker-start-intent', { queue: NATIVE_QUEUE, generation });
      try {
        const running = await host.startWorker({ taskQueue: NATIVE_QUEUE, workflowBundle: await getBundle(), plugins: [plugin], activities });
        scoped.result('worker-start-result', op, { queue: NATIVE_QUEUE, generation, outcome: 'started' });
        return running;
      } catch (error) {
        scoped.best('worker-start-result', op, { queue: NATIVE_QUEUE, generation, outcome: 'failed' });
        throw error;
      }
    },
    stopWorker: () => host.stopWorker(),
    /** Cleanup only owned acknowledged runs; any non-terminal remainder is ambiguous (never PASS). */
    async cleanup() {
      const unresolved = [];
      for (const run of owned) {
        const handle = host.client.workflow.getHandle(run.workflowId, run.runId, { followRuns: false });
        const op = scoped.intent('cleanup-intent', { workflowId: run.workflowId, runId: run.runId, kind: 'owned-run' }, true);
        let outcome = 'failed';
        try {
          let d = await handle.describe();
          if (!TERMINAL_ALLOWLIST.includes(statusName(d))) {
            await handle.terminate('if-e1 owned cleanup');
            d = await handle.describe();
          }
          outcome = TERMINAL_ALLOWLIST.includes(statusName(d)) ? 'cleaned' : 'uncertain';
        } catch { outcome = 'uncertain'; }
        scoped.best('cleanup-result', op, { workflowId: run.workflowId, runId: run.runId, outcome });
        if (outcome !== 'cleaned') unresolved.push(run.runId);
      }
      return { ok: unresolved.length === 0, unresolved };
    },
    async close() {
      if (closed) return;
      closed = true;
      const cleaned = await this.cleanup();
      await host.stopWorker().catch(() => {});
      await host.close().catch(() => {});
      if (!cleaned.ok) throw fail('cleanup-ambiguous');
    },
  });
}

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

async function until(fn, ms, code) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw fail(code);
    await sleep(250);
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

function readActivities(counter) {
  return { dispatchRead: async (request) => { counter.n += 1; return `pinned-source:${request?.input?.id ?? ''}`; } };
}

async function startRun(ctx, { recipeId, control, readCounter }) {
  const { native } = ctx;
  const mod = native.clientModule;
  const { typedMissionWorkflowId } = await import('@offscreen/agent-core');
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
  const s = await ctx.harness.newScenario(recipeId === 'direct.v1' ? { recipeId } : {});
  s.native = {
    namespaceId: ctx.native.admission.id, namespaceName: ctx.native.admission.name,
    workflowId: run.workflowId, runNativeId: run.runId, workflowType: NATIVE_WORKFLOW_TYPE, taskQueue: NATIVE_QUEUE,
  };
  const opened = await ctx.harness.open(s, { recipeId });
  must(opened?.kind === 'ok', 'open-refused');
  // Open operation exists only for that exact Run.
  const bound = await ctx.harness.operationNative(s.operationId);
  must(bound?.workflowId === run.workflowId && bound.runNativeId === run.runId && bound.namespaceId === ctx.native.admission.id, 'operation-native-mismatch');
  return s;
}

async function dbReceipts(ctx, s) {
  const a = [await ctx.harness.attemptCounts(s.operationId)];
  const f = await ctx.sql.q('SELECT settled_microusd::text s, reserved_microusd::text r FROM storyteller_funding WHERE id=$1', [s.accountId]);
  return { attempts: a[0].attempts, settled: a[0].settled, fundingSettled: Number(f[0].s), fundingReserved: Number(f[0].r) };
}

const history = async (run) => summarizeHistory(await run.handle.fetchHistory());

async function withWorker(ctx, readCounter, fn) {
  await ctx.native.startWorker({ plugin: await makePlugin(ctx), activities: readActivities(readCounter) });
  return fn();
}

async function finish(ctx, run, s) {
  const outcome = await run.handle.result();
  const d = await run.handle.describe();
  must(statusName(d) === 'COMPLETED', 'not-completed');
  must(outcome?.status === 'completed', 'outcome-not-completed');
  return outcome;
}

async function successCase(ctx, recipeId) {
  const reads = { n: 0 };
  const expectedFetch = recipeId === 'direct.v1' ? 1 : 2;
  const before = ctx.fake.count();
  const run = await startRun(ctx, { recipeId, readCounter: reads });
  const s = await openFor(ctx, run, recipeId);
  await withWorker(ctx, reads, async () => {
    const early = await dbReceipts(ctx, s);
    must(early.settled === 0 && ctx.fake.count() === before, 'effect-before-release');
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
  must(db.fundingSettled === 12000 * expectedFetch && db.fundingReserved === 0, 'settled-amount');
  must(outcome.value && typeof outcome.value.answer === 'string', 'valid-result');
  await ctx.native.stopWorker();
  await ctx.harness.close(s, { reason: 'terminal' });
  const closed = await dbReceipts(ctx, s);
  must(closed.fundingSettled === 12000 * expectedFetch && closed.fundingReserved === 0, 'close-no-second-debit');
  return { workflowId: run.workflowId, runId: run.runId, physical, db: closed };
}

async function unboundCase(ctx) {
  const reads = { n: 0 };
  const before = ctx.fake.count();
  const run = await startRun(ctx, { recipeId: 'read-then-result.v1', readCounter: reads });
  // Deliberately no operation open/bind for this Run.
  await withWorker(ctx, reads, async () => { await run.handle.signal('if-e1-release'); await run.handle.result().catch(() => {}); });
  const d = await run.handle.describe();
  const h = await history(run);
  await ctx.native.stopWorker();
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
  const reads = { n: 0 };
  const before = ctx.fake.count();
  const run = await startRun(ctx, { recipeId: 'read-then-result.v1', control: 'hold-after-tool', readCounter: reads });
  const s = await openFor(ctx, run);
  await withWorker(ctx, reads, async () => { await run.handle.signal('if-e1-release'); });
  await until(async () => { const h = await history(run); return h.completedCount('dispatchRead') === 1 && h.workflowTasksCompleted > 0; }, 60_000, 'tool-not-settled');
  const mid = await history(run);
  must(ctx.fake.count() - before === 1 && mid.count('invokeModel') === 1, 'pre-replacement-count');
  const midDb = await dbReceipts(ctx, s);
  await ctx.native.stopWorker();
  // Replacement: same namespace/queue/fake guard, same Run; no resend.
  await withWorker(ctx, reads, async () => {
    const d = await run.handle.describe();
    must(d.runId === run.runId && statusName(d) === 'RUNNING', 'replacement-run');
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
  await ctx.native.stopWorker();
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
  await ctx.harness.close(s, { reason: 'terminal' });
  return { workflowId: run.workflowId, runId: run.runId, replayEvents: hist.events.length };
}

async function cancelCase(ctx, known) {
  const reads = { n: 0 };
  const before = ctx.fake.count();
  ctx.fake.setMode(known ? 'hold-known' : 'hold-unknown');
  const run = await startRun(ctx, { recipeId: 'read-then-result.v1', readCounter: reads });
  const s = await openFor(ctx, run);
  try {
    await withWorker(ctx, reads, async () => {
      await run.handle.signal('if-e1-release');
      await Promise.race([ctx.fake.arrived(), sleep(60_000).then(() => { throw fail('transport-not-reached'); })]);
      const dispatched = await ctx.sql.q(`SELECT count(*)::int c FROM inference_attempt WHERE operation_id=$1 AND state IN ('dispatched','uncertain','settled')`, [s.operationId]);
      must(dispatched[0].c === 1, 'not-after-durable-dispatch');
      const op = ctx.native.custody.intent('cleanup-intent', { workflowId: run.workflowId, runId: run.runId, kind: 'cancel' });
      await run.handle.cancel();
      ctx.native.custody.result('cleanup-result', op, { workflowId: run.workflowId, runId: run.runId, outcome: 'cancel-requested' });
      ctx.fake.releaseHold();
      await run.handle.result().catch(() => {});
    });
  } finally { ctx.fake.setMode('normal'); await ctx.native.stopWorker().catch(() => {}); }
  const d = await run.handle.describe();
  must(TERMINAL_ALLOWLIST.includes(statusName(d)) && statusName(d) !== 'COMPLETED', 'cancel-terminal');
  const rows = await ctx.sql.q(`SELECT state FROM inference_attempt WHERE operation_id=$1`, [s.operationId]);
  const db = await dbReceipts(ctx, s);
  must(ctx.fake.count() - before === 1, 'cancel-duplicate-fetch');
  if (known) {
    must(rows.length === 1 && rows[0].state === 'settled' && db.fundingSettled === 12000, 'known-not-settled');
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
