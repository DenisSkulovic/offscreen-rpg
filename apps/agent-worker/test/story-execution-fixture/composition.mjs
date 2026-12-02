// D06 E1 qualification composition (14 T03; CONSTRUCTION 5.2, 5.2.1, 7.2). Test-only: constructs exactly one
// custody per admitted suite over the wrapped managed database and the real fixture authority. No origin switch,
// hook or route lives in host.ts, activities.ts, server or Workflow code. Nothing here connects on import.
import { TextDecoder } from 'node:util';
import { URL } from 'node:url';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  CustodyRefusal,
  createExecutionCustody,
  diagnosticPolicy,
  storyExecutionPolicies,
} from '@offscreen/story-execution/server';
import { admit as admitFixture } from './admission.mjs';
import { createFixtureAuthority } from './authority.mjs';
import {
  createInvocationScope,
  wrapOwnerWithStartBoundary,
} from './start-boundary.mjs';
import {
  CLEANUP_DEADLINE_MS,
  REAL_TIMERS,
  createInventory,
  encodeStartBytes,
  trackedShutdown,
} from '../story-execution-qualification.mjs';

export const SQL_ROUTE = Object.freeze({
  namespaceId: '00000000-0000-4000-8000-000000000001',
  namespaceName: 'offscreen-agent-poc-00000000000040008000000000000001',
  bundleSha: 'e007a70298efb87bbf91c57a6ab927809b4658019406db419b9b485cf2b8bb1a',
});

export const CROSS_FIELDS = Object.freeze([
  'namespaceId',
  'namespaceName',
  'workflowId',
  'runId',
  'workflowType',
  'activityId',
  'activityType',
  'isLocal',
]);
export const ACTIVITY_METHODS = Object.freeze([
  'gate',
  'prepare',
  'read',
  'stage',
  'freezeTerminal',
  'buildBody',
  'seal',
  'saveResult',
  'publish',
]);
const ARITY = Object.freeze({
  gate: 1,
  prepare: 1,
  read: 1,
  stage: 2,
  freezeTerminal: 3,
  buildBody: 1,
  seal: 1,
  saveResult: 1,
  publish: 1,
});
const NS_ALT = '00000000-0000-4000-8000-000000000002';
const NS_ALT3 = '00000000-0000-4000-8000-000000000003';
const NAME_ALT = 'offscreen-agent-poc-00000000000040008000000000000002';
const WF_ALT = `story-execution-fixture-e1-${NS_ALT}`;
const WF_ALT3 = `story-execution-fixture-e1-${NS_ALT3}`;
const OPTION_KEYS = ['snapshot', 'runId', 'method', 'cross'];
const FIXTURE_TYPE = 'storyExecutionFixtureV1';
const WRONG_TYPE = 'storyExecutionFixtureWrongTypeV1';

export function baseOrigin(snapshot, runId, method) {
  return {
    namespaceId: SQL_ROUTE.namespaceId,
    namespaceName: SQL_ROUTE.namespaceName,
    workflowId: snapshot.route[2],
    runId,
    workflowType: FIXTURE_TYPE,
    activityId: `fixture.${method}.v1`,
    activityType: method,
    isLocal: false,
  };
}

/** Replace exactly one selected field (5.2.1); no validation of the crossed origin here. */
export function crossOrigin(base, cross) {
  if (cross === null) return Object.freeze({ ...base });
  if (!CROSS_FIELDS.includes(cross)) throw new TypeError('cross invalid');
  const o = { ...base };
  switch (cross) {
    case 'namespaceId':
      o.namespaceId = base.namespaceId === NS_ALT ? NS_ALT3 : NS_ALT;
      break;
    case 'runId':
      o.runId = base.runId === NS_ALT ? NS_ALT3 : NS_ALT;
      break;
    case 'namespaceName':
      o.namespaceName = NAME_ALT;
      break;
    case 'workflowId':
      o.workflowId = base.workflowId === WF_ALT ? WF_ALT3 : WF_ALT;
      break;
    case 'workflowType':
      o.workflowType = WRONG_TYPE;
      break;
    case 'activityId':
      o.activityId =
        base.activityId === 'fixture.gate.v1'
          ? 'fixture.prepare.v1'
          : 'fixture.gate.v1';
      break;
    case 'activityType':
      o.activityType = base.activityType === 'gate' ? 'prepare' : 'gate';
      break;
    case 'isLocal':
      o.isLocal = true;
      break;
  }
  return Object.freeze(o);
}

/**
 * Wrap only `transaction`; every other public Database member is forwarded unchanged. When the controller can track
 * (the scenario-router facade) the ACTUAL transaction promise is registered as a borrower of the invoking scenario's
 * own cell, so work left pending after a sibling rejection stays visible to settlement.
 */
export function wrapDatabase(db, controller) {
  const wrapped = Object.create(db);
  wrapped.transaction = function transaction(policy, run) {
    const exec = async () => {
      const scope = controller.currentScope();
      if (scope === null) return db.transaction(policy, run); // unknown op: no fault, no match
      const ordinal = controller.nextOrdinal();
      const at = { operationId: scope.operationId, ordinal };
      await controller.beforeTx(policy.name, at);
      // The barrier may have outlived this invocation's scenario: re-check admission right before the actual borrow.
      controller.assertAdmitted?.('transaction');
      const result = await db.transaction(policy, run);
      controller.afterCommit(policy.name, at);
      return result;
    };
    const p = exec();
    return typeof controller.track === 'function' ? controller.track(p) : p;
  };
  return wrapped;
}

export function sqlActivityFor({ custody, controller, scenarioId, sqlRoute }) {
  const originStorage = new AsyncLocalStorage();
  const readActivityOrigin = () => {
    const cell = originStorage.getStore();
    if (cell === undefined || cell.active !== true)
      throw new CustodyRefusal('provenance');
    return Object.freeze({ ...cell.origin });
  };
  const sqlActivity = async (opts, ...args) => {
    if (
      typeof opts !== 'object' ||
      opts === null ||
      Object.keys(opts).some((k) => !OPTION_KEYS.includes(k)) ||
      !OPTION_KEYS.every((k) => k in opts)
    )
      throw new TypeError('sqlActivity options invalid');
    const { snapshot, runId, method, cross } = opts;
    if (!ACTIVITY_METHODS.includes(method))
      throw new TypeError('method invalid');
    if (cross !== null && !CROSS_FIELDS.includes(cross))
      throw new TypeError('cross invalid');
    if (args.length !== ARITY[method]) throw new TypeError('arity invalid');
    if (originStorage.getStore()?.active === true)
      throw new TypeError('nested origin scope');
    const first = args[0];
    if (
      first?.operationId !== snapshot?.scope?.operationId ||
      first?.missionId !== snapshot?.scope?.missionId
    )
      throw new TypeError('argument scope mismatch');
    const route = snapshot.route;
    if (
      route[0] !== sqlRoute.namespaceId ||
      route[1] !== sqlRoute.namespaceName ||
      route[5] !== sqlRoute.bundleSha ||
      route[3] !== FIXTURE_TYPE ||
      route[2] !== `story-execution-fixture-e1-${snapshot.scope.missionId}`
    )
      throw new TypeError('snapshot route mismatch');
    const expected = snapshot.runId ?? snapshot.candidateRunId;
    if (expected !== null && expected !== runId)
      throw new TypeError('runId mismatch');
    const cell = {
      origin: crossOrigin(baseOrigin(snapshot, runId, method), cross),
      active: true,
    };
    // The identity is the invoking scenario's OWN cell when `scenarioId` is a supplier (router facade); a string
    // keeps the single-controller behaviour of the offline helpers.
    const ownScenarioId =
      typeof scenarioId === 'function' ? scenarioId() : scenarioId;
    return controller.withScenarioOperation(
      {
        scenarioId: ownScenarioId,
        operationId: snapshot.scope.operationId,
        method,
      },
      () =>
        originStorage.run(cell, async () => {
          try {
            return await custody.activities[method](...args);
          } finally {
            cell.active = false;
          }
        }),
    );
  };
  return { sqlActivity, readActivityOrigin };
}

/** Native registration wrapper: actual SDK context; attempt hooks around the real Activity. */
export function wrapNativeActivities({
  inner,
  controller,
  translateFailure,
  Context,
  inventory,
}) {
  const out = {};
  for (const name of ACTIVITY_METHODS) {
    const body = async (...args) => {
      const i = Context.current().info;
      const info = {
        operationId: args[0]?.operationId,
        workflowId: i.workflowExecution?.workflowId,
        runId: i.workflowExecution?.runId,
        activityId: i.activityId,
        activityType: i.activityType,
        attempt: i.attempt,
      };
      await controller.beforeActivity(info);
      let result;
      try {
        result = await inner[name](...args);
      } catch (error) {
        throw translateFailure(error, name);
      }
      controller.afterActivity(info);
      return result;
    };
    // SDK callbacks do not inherit a scenario's async context. When the controller is the scenario router, enter the
    // cell that OWNS this exact Run (trusted inventory evidence); a stale, retired or unowned callback refuses.
    out[name] = async (...args) => {
      if (typeof controller.runInCell !== 'function') return body(...args);
      const i = Context.current().info;
      const entry = inventory.ownerOf(
        i.workflowExecution?.workflowId,
        i.workflowExecution?.runId,
      );
      const scenarioId = entry?.desc?.scenarioId;
      if (typeof scenarioId !== 'string')
        throw new Error('activity: Run not owned by a cell');
      return controller.runInCell(scenarioId, () => body(...args));
    };
  }
  return Object.freeze(out);
}

export async function composeFixture({
  admission,
  db,
  namespaceAdmission = null,
  bundleReceipt = null,
  journal,
  controller,
  scenarioId = 'composition',
  runDeps = null,
}) {
  const suite = admission?.manifest?.suite;
  if (!['sql', 'transport', 'recovery', 'joint'].includes(suite))
    throw new TypeError('unrecognized admission');
  const native = suite !== 'sql';
  if (
    native !== (namespaceAdmission !== null) ||
    native !== (bundleReceipt !== null)
  )
    throw new TypeError('mixed or missing native inputs');
  if (db === null || typeof db !== 'object') throw new TypeError('db required');

  const database = wrapDatabase(db, controller);
  const authority = createFixtureAuthority({
    afterSceneInsert: controller.afterSceneInsert,
  });

  let route;
  let readActivityOrigin;
  let sqlActivity = null;
  let nativeParts = null;
  let custodyRef = null;
  if (!native) {
    route = SQL_ROUTE;
    const lazyCustody = {
      get activities() {
        return custodyRef.activities;
      },
    };
    const s = sqlActivityFor({
      custody: lazyCustody,
      controller,
      scenarioId:
        typeof controller.currentScenarioId === 'function'
          ? () => controller.currentScenarioId()
          : scenarioId,
      sqlRoute: SQL_ROUTE,
    });
    sqlActivity = s.sqlActivity;
    readActivityOrigin = s.readActivityOrigin;
  } else {
    const dist = new URL('../../dist/workloads/narrative/', import.meta.url);
    const act = await import(new URL('activities.js', dist));
    const tr = await import(new URL('transport.js', dist));
    const { Context } = await import('@temporalio/activity');
    route = Object.freeze({
      namespaceId: namespaceAdmission.id,
      namespaceName: namespaceAdmission.name,
      bundleSha: bundleReceipt.bundleSha256,
    });
    readActivityOrigin = () => act.readNativeOrigin(route);
    nativeParts = { act, tr, Context };
  }

  const custody = createExecutionCustody({
    database,
    authority,
    route,
    readActivityOrigin,
  });
  custodyRef = custody;

  let transport = null;
  let registration = null;
  // ONE suite-owned inventory and no-new-work gate shared by relay, direct and proof-only starts.
  const inventory = createInventory(journal);
  const gate = { latched: false };
  if (native) {
    const { act, tr, Context } = nativeParts;
    const scope = createInvocationScope();
    const currentScenario = () =>
      typeof controller.currentScenarioId === 'function'
        ? controller.currentScenarioId()
        : scenarioId;
    // The production transport is unchanged; only the injected connection owner's start boundary is intercepted.
    const actual = tr.createNativeTransport(
      wrapOwnerWithStartBoundary({
        owner: namespaceAdmission.owner,
        inventory,
        scope,
        isOpen: () => !gate.latched,
        recheck: runDeps?.recheck ?? (() => {}),
        scenarioId: currentScenario,
        namespace: { id: namespaceAdmission.id, name: namespaceAdmission.name },
      }),
      {
        name: namespaceAdmission.name,
        id: namespaceAdmission.id,
      },
    );
    transport = Object.freeze({
      discover: (s, b) => actual.discover(s, b),
      verify: (s, b) => actual.verify(s, b),
      submit: async (s, b) => {
        // The accepted Run ID is retained by the start boundary before this suppression point.
        const observation = await scope.run(s, () => actual.submit(s, b));
        return controller.afterAcceptedStart(s, observation);
      },
      observeBound: (s, b) =>
        controller.observeBound(s, b, (x, y) => actual.observeBound(x, y)),
      drain: () => actual.drain(),
    });
    registration = wrapNativeActivities({
      inner: custody.activities,
      controller,
      translateFailure: act.translateFailure,
      Context,
      inventory,
    });
  }

  const relay = native
    ? await import('../../dist/workloads/narrative/relay.js')
    : null;
  const reconcile = native
    ? await import('../../dist/workloads/narrative/reconcile.js')
    : null;

  // On the scenario-router path every composition transaction goes through the tracked wrapper (so a stale or
  // context-less call is refused and a pending one stays a visible borrower); other controllers keep the raw database.
  const compositionDb = typeof controller.track === 'function' ? database : db;

  async function admit(capture) {
    return compositionDb.transaction(storyExecutionPolicies.init, (tx) =>
      admitFixture(tx, capture),
    );
  }

  async function inspect(operationId) {
    return compositionDb.transaction(diagnosticPolicy, async (tx) => {
      const out = {};
      for (const table of [
        'fixture_operation',
        'story_execution',
        'story_execution_invocation',
        'story_execution_delivery',
      ]) {
        const res = await tx.execute(
          sql`SELECT * FROM ${sql.identifier(table)} WHERE operation_id = ${operationId}`,
        );
        out[table] = (res.rows ?? res).map((r) => ({ ...r }));
      }
      return Object.freeze(out);
    });
  }

  const composition = {
    database,
    authority,
    custody,
    admit,
    relayOnce: native
      ? () => relay.runRelayOnce(custody.dispatch, transport)
      : null,
    reconcileOnce: native
      ? () => reconcile.runReconcileOnce(custody.recovery, transport)
      : null,
    host: native ? (namespaceAdmission.host ?? null) : null,
    transport,
    registration,
    controller,
    inspect,
    inventory,
    close: async () => {
      controller.abort();
      await controller.drain();
      if (transport !== null) await transport.drain();
    },
    sqlRoute: native ? null : SQL_ROUTE,
    sqlActivity,
    ...(native && runDeps !== null
      ? createRunCustody({
          ...runDeps,
          // ONE strict binding of the inventory-dependent adapters: the composition's own inventory and its own
          // wrapped registration (proof generation included), never a second inventory/client/host.
          ...(typeof runDeps.bind === 'function'
            ? runDeps.bind({ inventory, registration })
            : {}),
          journal,
          scenarioId,
          scenarioOf: () =>
            typeof controller.currentScenarioId === 'function'
              ? controller.currentScenarioId()
              : scenarioId,
          namespace: namespaceAdmission,
          registration,
          bundleSha: bundleReceipt.bundleSha256,
          host: namespaceAdmission.host,
          inventory,
          gate,
        })
      : {}),
  };
  return Object.freeze(composition);
}

const PROOF_TYPES = [FIXTURE_TYPE, WRONG_TYPE];
const PROOF_COORDS = ['exact', 'wrong-id'];
const PROOF_QUEUE = 'story-execution-fixture-proof-e1-v1';
const TERMINAL = new Set([
  'completed',
  'failed',
  'cancelled',
  'terminated',
  'timed-out',
]);

/**
 * Owned native Run custody and generations (5.3, 7.2). Every dependency is injected (fakes offline):
 * hostApi.startNormalGeneration (host.ts), verifyProof(token) / startProofWorker(token) (proof-only, test
 * composition), client.{start,describe,terminate,cancel}, recheck(), timers (injected clock/timer for the cleanup
 * deadline). The custody reports a settlement RESULT from shutdown(); it never writes the lease (the outer CLI owns
 * the final disposition over every local and remote resource).
 * Every actual start journals its exact intent BEFORE the client call; no caller selects a profile.
 */
function decodeStartTuple(start) {
  const bytes = start?.bytes;
  if (!(bytes instanceof Uint8Array))
    throw new TypeError('direct run needs exact start bytes');
  const tuple = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(bytes),
  );
  if (!Array.isArray(tuple))
    throw new TypeError('start tuple must be an array');
  return tuple;
}

export function createRunCustody({
  journal,
  scenarioId,
  scenarioOf = () => scenarioId,
  namespace,
  registration,
  bundleSha,
  host,
  inventory = createInventory(journal),
  gate = { latched: false },
  normalBundle,
  hostApi,
  verifyProof,
  startProofWorker,
  client,
  recheck = () => {},
  now = Date.now,
  timers = REAL_TIMERS,
  pause = null,
  canTerminate = false,
}) {
  const borrowers = new Set(); // pending RPC / start borrowers
  const acquisitions = new Set(); // pending asynchronous generation acquisitions
  const stopping = new WeakMap(); // generation -> its single stop promise (exactly-once)
  let generation = null; // { profile, stop }
  const isLatched = () => gate.latched || inventory.latched;
  let busy = null; // serialises generation transitions

  const track = (set, p) => {
    const t = p.then(
      () => undefined,
      () => undefined,
    );
    set.add(t);
    void t.then(() => set.delete(t));
    return p;
  };
  const borrow = (p) => track(borrowers, p);
  const guard = () => {
    if (isLatched()) throw new Error('custody: no new work (latched)');
  };
  const transition = async (fn) => {
    if (busy !== null)
      throw new Error('custody: generation transition in progress');
    busy = fn();
    try {
      return await busy;
    } finally {
      busy = null;
    }
  };

  // Stop the exact owned generation once, and only after the borrowers truly settled (never underneath one).
  function stopOwned() {
    const g = generation;
    if (g === null) return Promise.resolve();
    if (!stopping.has(g)) {
      stopping.set(
        g,
        (async () => {
          while (borrowers.size > 0) await Promise.all([...borrowers]);
          await g.stop();
          if (generation === g) generation = null;
        })(),
      );
      stopping.get(g).catch(() => {}); // observed here; shutdown reports a failure from the same promise
    }
    return stopping.get(g);
  }

  // Register the acquired generation BEFORE checking the latch, so a late acquisition is owned and stopped once.
  async function acquire(profile, make) {
    const g = await track(acquisitions, make());
    generation = { profile, stop: () => g.stop() };
    if (isLatched()) {
      void stopOwned().catch(() => {});
      throw new Error('custody: no new work (latched)');
    }
  }

  async function startNormalGeneration() {
    guard();
    return transition(async () => {
      if (generation !== null) throw new Error('custody: generation overlap');
      recheck();
      await acquire('normal', () =>
        Promise.resolve().then(() =>
          hostApi.startNormalGeneration({
            host,
            bundle: normalBundle,
            activities: registration,
          }),
        ),
      );
    });
  }

  async function stopGeneration() {
    return transition(async () => {
      if (generation === null) return;
      const g = generation;
      await borrow(stopOwned()); // actual termination awaited before the slot frees
      if (generation === g) generation = null;
    });
  }

  async function startProofGeneration(verifiedProof) {
    guard();
    return transition(async () => {
      if (generation !== null)
        throw new Error('custody: old generation not stopped (overlap)');
      verifyProof(verifiedProof); // throws on wrong/tampered/unissued artifact
      recheck();
      await acquire('proof', () =>
        Promise.resolve().then(() => startProofWorker(verifiedProof)),
      );
    });
  }

  async function replaceWorker() {
    guard();
    if (generation !== null && generation.profile !== 'normal')
      throw new Error('custody: only a normal generation is replaced');
    await stopGeneration();
    await startNormalGeneration();
  }

  async function startRun(kind, descriptor, args, startBytes) {
    guard();
    recheck(); // admission immediately before the start
    // Durable intent BEFORE the send; a journal failure throws here and nothing is sent.
    const entry = inventory.recordIntent(
      { scenarioId: scenarioOf(), kind, ...descriptor },
      { startBytes },
    );
    let result;
    try {
      result = await borrow(client.start({ kind, descriptor, args }));
    } catch {
      inventory.settle(entry, 'unknown');
      throw new Error('custody: start outcome unknown');
    }
    if (result?.kind === 'accepted' && typeof result.runId === 'string') {
      inventory.settle(entry, 'accepted', result.runId);
      return Object.freeze({
        workflowId: descriptor.workflowId,
        runId: result.runId,
      });
    }
    inventory.settle(
      entry,
      result?.kind === 'not-sent' ? 'not-sent' : 'duplicate',
    );
    throw new Error('custody: start not accepted');
  }

  function startDirectTestRun({ snapshot }) {
    if (snapshot?.count !== 0 || snapshot?.runId !== null)
      throw new TypeError('direct run needs an initialized unbound snapshot');
    const r = snapshot.route;
    return startRun(
      'direct',
      {
        operationId: snapshot.scope.operationId,
        namespaceId: namespace.id,
        workflowId: r[2],
        type: r[3],
        queue: r[4],
        bundleSha,
        reservationId: null,
      },
      // snapshot.start is ExactBytes {bytes, sha256}; the transport sends the
      // decoded start tuple as the sole json/plain argument.
      [...decodeStartTuple(snapshot.start)],
      snapshot.start.bytes,
    );
  }

  function startProofRun({ result, workflowType, activityCoordinate }) {
    if (
      !PROOF_TYPES.includes(workflowType) ||
      !PROOF_COORDS.includes(activityCoordinate)
    )
      throw new TypeError('proof selector invalid');
    if (generation?.profile !== 'proof')
      throw new Error('custody: proof generation not live');
    const workflowId = `story-execution-proof-e1-${randomUUID()}`;
    const args = [
      result.operationId,
      result.missionId,
      result.prepareSha,
      result.deliveryId,
      result.deliverySha,
      result.bodySha,
      result.sealSha,
      result.resultSha,
      activityCoordinate,
    ];
    return startRun(
      'proof',
      {
        operationId: result.operationId,
        namespaceId: namespace.id,
        workflowId,
        type: workflowType,
        queue: PROOF_QUEUE,
        bundleSha,
        reservationId: null,
      },
      args,
      encodeStartBytes([...args]),
    );
  }

  const owned = (workflowId, runId) =>
    inventory.entries.some(
      (e) => e.runId === runId && e.desc.workflowId === workflowId,
    );

  async function awaitExactTerminal(
    workflowId,
    runId,
    { timeoutMs = 60_000 } = {},
  ) {
    if (!owned(workflowId, runId)) throw new Error('custody: Run not owned');
    const end = now() + timeoutMs;
    for (;;) {
      const s = await borrow(client.describe(workflowId, runId, 5000));
      if (s?.verified === true && TERMINAL.has(s.status)) return s.status;
      if (now() >= end) throw new Error('custody: terminal wait deadline');
      await pause?.(250);
    }
  }

  async function interruptOwnedRun(workflowId, runId, kind) {
    guard();
    if (!['cancel', 'terminate'].includes(kind))
      throw new TypeError('kind invalid');
    if (!owned(workflowId, runId)) throw new Error('custody: Run not owned');
    // Inventory membership alone is not authority: recheck admission and independently verify the exact Run.
    recheck();
    const seen = await borrow(client.describe(workflowId, runId, 5000));
    if (seen?.verified !== true || seen.status !== 'running')
      throw new Error('custody: Run not verified as running');
    const seq = journal.intent('interrupt', { workflowId, runId, kind });
    await borrow(
      kind === 'cancel'
        ? client.cancel(workflowId, runId)
        : client.terminate(workflowId, runId),
    );
    journal.outcome(seq, 'interrupt', {});
    return awaitExactTerminal(workflowId, runId);
  }

  // `deadlineMs` is the REMAINING budget of the one absolute cleanup deadline shared with the outer CLI.
  async function shutdown({ deadlineMs = CLEANUP_DEADLINE_MS } = {}) {
    gate.latched = true;
    const result = await trackedShutdown({
      inventory,
      journal,
      now,
      timers,
      canTerminate,
      deadlineMs,
      ops: {
        latchNoNewWork: async () => {},
        awaitBorrowers: async () => {
          while (borrowers.size > 0 || inventory.pending.size > 0)
            await Promise.all([...borrowers, ...inventory.pending]);
          // A raced RPC timeout is not settlement: the ACTUAL SDK promises must have settled too.
          await client.settled?.();
        },
        discover:
          typeof client.discover === 'function'
            ? (entry, end) => borrow(client.discover(entry, end))
            : undefined,
        awaitGeneration: async () => {
          while (acquisitions.size > 0) await Promise.all([...acquisitions]);
        },
        pause,
        describe: (w, r, ms, end) => borrow(client.describe(w, r, ms, end)),
        // Admission is rechecked before every cleanup mutation; a lost admission leaves the Run unresolved.
        terminate: (w, r, end) => {
          recheck();
          return borrow(client.terminate(w, r, end));
        },
        stopLocal: () => stopOwned(),
        closeLocal: async () => {},
      },
    });
    // A timed-out borrower or acquisition is not settlement and the result stays failed, but the owned generation is
    // still stopped exactly once after its borrowers truly settle (late completion is observed, never abandoned).
    if (!result.localSettled) void stopOwned().catch(() => {});
    return result;
  }

  return {
    startNormalGeneration,
    startProofGeneration,
    stopGeneration,
    replaceWorker,
    startDirectTestRun,
    startProofRun,
    awaitExactTerminal,
    interruptOwnedRun,
    shutdown,
    inventory,
  };
}

/** Scenario ctx (5.2): admitted composition plus the specified members; native members null on the SQL suite. */
export function createScenarioContext({
  composition,
  suite,
  scenarioId,
  deadlineMs,
  signal,
  custody = null,
}) {
  const native = suite !== 'sql';
  const c = composition;
  const own = native && custody !== null ? custody : null;
  const nativeOnly = (fn) => (own === null ? null : fn);
  return Object.freeze({
    ...c,
    suite,
    scenarioId,
    deadlineMs,
    signal,
    check(label, condition) {
      if (condition !== true)
        throw new Error(`scenario check failed: ${String(label)}`);
    },
    withOperation: (opId, method, fn) =>
      c.controller.withScenarioOperation(
        { scenarioId, operationId: opId, method },
        fn,
      ),
    startProofGeneration: nativeOnly((p) => own.startProofGeneration(p)),
    stopProofGeneration: nativeOnly(() => own.stopGeneration()),
    startProofRun: nativeOnly((spec) => own.startProofRun(spec)),
    startDirectTestRun: nativeOnly((spec) => own.startDirectTestRun(spec)),
    awaitExactTerminal: nativeOnly((w, r) => own.awaitExactTerminal(w, r)),
    interruptOwnedRun: nativeOnly((w, r, k) => own.interruptOwnedRun(w, r, k)),
    replaceWorker: nativeOnly(() => own.replaceWorker()),
  });
}
