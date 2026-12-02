// D06 E1 qualification fault controller (14 T03; CONSTRUCTION 5.2, 5.2.2). Test-only: nothing here is imported by
// the default Worker, host.ts, activities.ts or the D06 production package.
// Closed edges, exact coordinates, one-shot synchronous consume at match, no wildcard, no before-start edge.
import { clearTimeout, setTimeout } from 'node:timers';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseTransactionError } from '@offscreen/db';
import { ApplicationFailure } from '@temporalio/common';

export class FixtureRollback extends Error {
  constructor() {
    super('fixture rollback');
    this.name = 'FixtureRollback';
  }
}

export class FaultFailure extends Error {
  constructor(reason) {
    super(`fault-controller: ${reason}`);
    this.name = 'FaultFailure';
  }
}

const LOCAL_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{64}$/;
const POLICY = /^story-execution\.[a-z-]+$/;

const TX_FIELDS = ['policyName', 'ordinal'];
const ACTIVITY_FIELDS = [
  'workflowId',
  'runId',
  'activityId',
  'activityType',
  'attempt',
];
/** Closed edge table: required fields beyond edge/operationId/action, and the single allowed action. */
const EDGES = Object.freeze({
  'before-tx': { fields: TX_FIELDS, action: 'pause' },
  'after-commit': { fields: TX_FIELDS, action: 'suppress-ack' },
  'after-scene-insert': {
    fields: ['sceneId', 'resultSha'],
    action: 'rollback',
  },
  'before-activity': { fields: ACTIVITY_FIELDS, action: 'pause' },
  'after-activity': { fields: ACTIVITY_FIELDS, action: 'suppress-ack' },
  'after-accepted-start': {
    fields: ['reservationId', 'workflowId'],
    action: 'suppress-ack',
  },
  'observe-bound-unavailable': {
    fields: ['workflowId', 'runId', 'snapshotVersion'],
    action: 'substitute-unavailable',
  },
});
const TX_BARRIER_MS = 15_000;
const ACTIVITY_BARRIER_MS = 8_000;

function validField(name, value) {
  switch (name) {
    case 'operationId':
    case 'sceneId':
    case 'reservationId':
    case 'runId':
      return typeof value === 'string' && LOCAL_ID.test(value);
    case 'resultSha':
      return typeof value === 'string' && SHA.test(value);
    case 'policyName':
      return typeof value === 'string' && POLICY.test(value);
    case 'ordinal':
    case 'attempt':
    case 'snapshotVersion':
      return Number.isSafeInteger(value) && value > 0;
    default:
      return (
        typeof value === 'string' && value.length > 0 && value.length < 256
      );
  }
}

/**
 * `deadlineMs` is an absolute `now()` epoch. `suite` is the verified admitted suite; the observe edge arms only in
 * 'recovery'. Barriers are bounded by min(scenario remaining, 8s Activity / 15s other).
 */
export function createFaultController({
  journal,
  scenarioId,
  deadlineMs,
  suite = null,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  if (typeof scenarioId !== 'string' || scenarioId === '')
    throw new TypeError('scenarioId required');
  if (!Number.isFinite(deadlineMs)) throw new TypeError('deadlineMs required');
  const storage = new AsyncLocalStorage();
  const armed = new Map();
  const pending = new Set();
  let failed = null;
  let aborted = false;

  const latch = (reason) => {
    failed ??= new FaultFailure(reason);
    return failed;
  };
  const key = (spec) =>
    JSON.stringify(
      Object.keys(spec)
        .sort()
        .map((k) => [k, spec[k]]),
    );
  const track = (p) => {
    const t = p.then(
      () => undefined,
      () => undefined,
    );
    pending.add(t);
    void t.then(() => pending.delete(t));
    return p;
  };
  const coordinates = (spec) => ({ ...spec, scenarioId });

  function arm(spec) {
    if (failed) throw failed;
    if (aborted) throw new FaultFailure('aborted');
    if (typeof spec !== 'object' || spec === null || Array.isArray(spec))
      throw new FaultFailure('spec invalid');
    const def = Object.hasOwn(EDGES, spec.edge) ? EDGES[spec.edge] : null;
    if (def === null) throw new FaultFailure('unknown edge'); // includes before-start
    if (spec.action !== def.action) throw new FaultFailure('action invalid');
    if (spec.edge === 'observe-bound-unavailable' && suite !== 'recovery')
      throw new FaultFailure('observe edge only in recovery suite');
    const allowed = new Set(['edge', 'operationId', 'action', ...def.fields]);
    for (const k of Object.keys(spec)) {
      if (!allowed.has(k)) throw new FaultFailure('field not allowed');
    }
    for (const k of allowed) {
      if (k === 'edge' || k === 'action') continue;
      if (!validField(k, spec[k])) throw new FaultFailure('field invalid');
    }
    const clean = Object.freeze({ ...spec });
    const k = key(clean);
    if (armed.has(k)) throw new FaultFailure('duplicate arm');
    let resolveArrived;
    const arrived = new Promise((resolve) => {
      resolveArrived = resolve;
    });
    const entry = {
      spec: clean,
      resolveArrived,
      released: false,
      onRelease: null,
      onAbort: null,
      release() {
        this.released = true;
        this.onRelease?.();
      },
    };
    journal.intent('fault-arm', coordinates(clean));
    armed.set(k, entry);
    return Object.freeze({ arrived, release: () => entry.release() });
  }

  /** Synchronous exact match; consumes before any await. */
  function consume(edge, coords) {
    if (failed) return null;
    for (const [k, entry] of armed) {
      const s = entry.spec;
      if (s.edge !== edge) continue;
      let same = true;
      for (const f of Object.keys(s)) {
        if (f === 'action' || f === 'edge') continue;
        if (s[f] !== coords[f]) {
          same = false;
          break;
        }
      }
      if (!same) continue;
      armed.delete(k);
      entry.resolveArrived(Object.freeze(coordinates(s)));
      journal.intent('fault-consume', coordinates(s));
      return entry;
    }
    return null;
  }

  /** Bounded pause outside SQL; timeout/abort latch failure and reject. */
  async function pause(entry, capMs) {
    const limit = Math.min(deadlineMs - now(), capMs);
    if (!(limit > 0)) throw latch('barrier deadline exceeded');
    await track(
      new Promise((resolve, reject) => {
        const timer = setTimer(() => reject(latch('barrier timeout')), limit);
        entry.onRelease = () => {
          clearTimer(timer);
          resolve();
        };
        entry.onAbort = () => {
          clearTimer(timer);
          reject(latch('aborted'));
        };
        if (entry.released) entry.onRelease();
        if (aborted) entry.onAbort();
      }),
    );
  }

  async function beforeTx(policyName, scope) {
    const entry = consume('before-tx', {
      operationId: scope?.operationId,
      policyName,
      ordinal: scope?.ordinal,
    });
    if (entry !== null) await pause(entry, TX_BARRIER_MS);
  }

  function afterCommit(policyName, scope) {
    const entry = consume('after-commit', {
      operationId: scope?.operationId,
      policyName,
      ordinal: scope?.ordinal,
    });
    if (entry !== null)
      throw new DatabaseTransactionError(
        'commit-unknown',
        'fixture caller acknowledgement suppressed',
      );
  }

  function afterSceneInsert(event) {
    const entry = consume('after-scene-insert', {
      operationId: event?.operationId,
      sceneId: event?.sceneId,
      resultSha: event?.resultSha,
    });
    if (entry !== null) throw new FixtureRollback();
    return undefined;
  }

  const actCoords = (info) => ({
    operationId: info?.operationId,
    workflowId: info?.workflowId,
    runId: info?.runId,
    activityId: info?.activityId,
    activityType: info?.activityType,
    attempt: info?.attempt,
  });
  async function beforeActivity(info) {
    const entry = consume('before-activity', actCoords(info));
    if (entry !== null) await pause(entry, ACTIVITY_BARRIER_MS);
  }
  /** Called only after the real Activity promise resolved. */
  function afterActivity(info) {
    const entry = consume('after-activity', actCoords(info));
    if (entry !== null) {
      throw ApplicationFailure.create({
        message: 'db-transient',
        type: 'D6:db-transient',
        nonRetryable: false,
        details: [],
      });
    }
  }

  /** Lost start ACK: only on an actual positive candidate; journals it, then suppresses the response. */
  async function afterAcceptedStart(snapshot, observation) {
    const evidence = observation?.evidence;
    const positive =
      observation?.kind === 'start' &&
      evidence?.kind === 'positive' &&
      typeof evidence.candidateRunId === 'string';
    if (!positive) return observation;
    const entry = consume('after-accepted-start', {
      operationId: snapshot?.scope?.operationId,
      reservationId: snapshot?.reservationId,
      workflowId: snapshot?.route?.[2],
    });
    if (entry === null) return observation;
    journal.intent('accepted-start-suppressed', {
      scenarioId,
      operationId: snapshot.scope.operationId,
      candidateRunId: evidence.candidateRunId,
    });
    return {
      snapshot: observation.snapshot,
      kind: 'start',
      evidence: { kind: 'unavailable' },
    };
  }

  /** Exact one-shot substitution of the actual observeBound result (5.2.2). */
  async function observeBound(snapshot, budgetMs, observe) {
    const eligible =
      Number.isFinite(budgetMs) && budgetMs > 0 && now() < deadlineMs;
    const entry = eligible
      ? consume('observe-bound-unavailable', {
          operationId: snapshot?.scope?.operationId,
          workflowId: snapshot?.route?.[2],
          runId: snapshot?.runId,
          snapshotVersion: snapshot?.version,
        })
      : null;
    if (entry === null) return track(observe(snapshot, budgetMs));
    journal.intent('injected-observe-unavailable', {
      scenarioId,
      operationId: snapshot.scope.operationId,
      workflowId: snapshot.route[2],
      runId: snapshot.runId,
      snapshotVersion: snapshot.version,
    });
    return { snapshot, kind: 'unavailable' };
  }

  function withScenarioOperation(scope, fn) {
    if (
      scope?.scenarioId !== scenarioId ||
      !validField('operationId', scope?.operationId) ||
      typeof scope?.method !== 'string'
    )
      throw new FaultFailure('scenario scope invalid');
    return storage.run(
      {
        scenarioId,
        operationId: scope.operationId,
        method: scope.method,
        ordinal: 0,
      },
      fn,
    );
  }

  function assertConsumed() {
    if (failed) throw failed;
    if (armed.size !== 0) throw new FaultFailure('armed edge not consumed');
  }
  function abort() {
    aborted = true;
    latch('aborted');
    for (const entry of armed.values()) entry.onAbort?.();
  }
  async function drain() {
    while (pending.size > 0) await Promise.all([...pending]);
  }

  return Object.freeze({
    arm,
    beforeTx,
    afterCommit,
    withScenarioOperation,
    afterSceneInsert,
    beforeActivity,
    afterActivity,
    observeBound,
    afterAcceptedStart,
    assertConsumed,
    abort,
    drain,
    /** Composition-internal: detached current invocation scope and its per-method ordinal. */
    currentScope() {
      const s = storage.getStore();
      return s === undefined ? null : Object.freeze({ ...s });
    },
    nextOrdinal() {
      const s = storage.getStore();
      if (s === undefined) return null;
      s.ordinal += 1;
      return s.ordinal;
    },
  });
}
