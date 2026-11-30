/**
 * Combined Worker + API optional-role admission (API-E1-13 T01).
 *
 * Scope of T01 only: one shared capacity predicate, deterministic Worker-then-API
 * placement simulation, fresh/retained lane proof, header-first journal
 * initialization and the single paired prepare CAS that binds both prepare
 * intents, the journal attemptId and the header-only checkpoint BEFORE any
 * build or create. The API create/ack state machine is a later task.
 *
 * Contracts: work/changes/open/api-foundation/CAPACITY.md section 1 and
 * JOURNAL-CUSTODY.md section 1. Everything here runs under the caller-held
 * slot operation lock; nothing async runs inside the registry transaction.
 */

import { isDeepStrictEqual } from 'node:util';
import {
  API_DEPLOYMENT,
  API_REPLICAS,
  admitAgentWorker,
  buildAgentPrepareRecord,
  buildCombinedAdmit,
  checkCapacity,
} from './dev-agent-startup.mjs';
import {
  initializeFreshApiJournal,
  verifyApiJournal,
} from './dev-api-foundation-journal.mjs';
import {
  assertApiFoundationWorkerCompatible,
  isCanonicalUuid,
  validateApiFoundationRecord,
} from '../domain/dev-api-foundation.mjs';
import { validateAgentWorkerRecord } from '../domain/dev-agent-worker.mjs';

const WORKER_DEPLOYMENT = 'agent-worker';

const refuse = (id, detail, extra = {}) => ({ ok: false, refusals: [{ id, detail }], ...extra });

/** Validate the explicit API selection `{enabled:true, replicas:1|3}`. */
export function planApiFoundationSelection(selection) {
  if (selection === undefined || selection === null) return { mode: 'none' };
  if (selection.enabled !== true || !API_REPLICAS.includes(selection.replicas)) {
    return { mode: 'refused', refusal: { id: 'api-foundation-selection', detail: 'api-foundation selection is not valid' } };
  }
  return { mode: 'select', selection: { enabled: true, replicas: selection.replicas } };
}

function labelsOwned(item, slotId) {
  const l = item?.metadata?.labels ?? {};
  return l['offscreen.dev/slot'] === slotId && l['offscreen.dev/owner'] === 'offscreen-dev';
}

function absentInventory(obs) {
  return obs?.ok === true && obs.deployment === null && Array.isArray(obs.pods) && obs.pods.length === 0;
}

function exactZeroRole(obs, name, uid, ctx) {
  const d = obs?.deployment;
  return (
    obs?.ok === true &&
    d &&
    d.metadata?.name === name &&
    d.metadata?.uid === uid &&
    (d.metadata?.namespace === undefined || d.metadata.namespace === ctx.record.namespace) &&
    labelsOwned(d, ctx.record.slotId) &&
    d.spec?.replicas === 0 &&
    Array.isArray(obs.pods) &&
    obs.pods.length === 0
  );
}

async function observe(fn, namespace) {
  try {
    return await fn(namespace);
  } catch {
    return { ok: false };
  }
}

/**
 * Read both current optional records synchronously from the registry. Any read
 * or validation failure is unknown freshness and refuses.
 */
function readRoles(deps) {
  try {
    const roles = deps.readRoleRecords();
    if (roles === null || typeof roles !== 'object' || roles.agentWorker === undefined || roles.apiFoundation === undefined) {
      return null;
    }
    if (roles.agentWorker !== null) validateAgentWorkerRecord(roles.agentWorker);
    if (roles.apiFoundation !== null) validateApiFoundationRecord(roles.apiFoundation);
    return roles;
  } catch {
    return null;
  }
}

/**
 * Classify the lane before any mutation.
 *   fresh    both records absent; actual role inventory absent; no prior Worker
 *            binding or submission receipts; unknown freshness refuses.
 *   retained both records parked with the same exact Worker binding; journal
 *            checkpoint exactly verified; both Deployments exact UID at zero.
 */
async function classifyLane(ctx, deps, plan) {
  const roles = readRoles(deps);
  if (!roles) return refuse('api-lane-unknown', 'optional role records are unreadable; freshness is unknown');
  const { agentWorker: worker, apiFoundation: api } = roles;
  const namespace = ctx.record.namespace;

  if (worker === null && api === null) {
    if (plan.retained) return refuse('api-lane-stale', 'a retained Worker plan disagrees with the absent registry record');
    const [w, a] = [
      await observe((n) => deps.observeOptional(n), namespace),
      await observe((n) => deps.observeApiOptional(n), namespace),
    ];
    if (!absentInventory(w) || !absentInventory(a)) {
      return refuse('api-lane-not-fresh', 'a named optional role resource exists or inventory is unreadable; no adoption');
    }
    let receipts;
    try {
      receipts = await deps.observeWorkerSubmissionReceipts(ctx.record.slotId);
    } catch {
      receipts = null;
    }
    if (receipts?.ok !== true || receipts.count !== 0) {
      return refuse('api-lane-not-fresh', 'prior Worker submission receipts exist or could not be read');
    }
    return { ok: true, mode: 'fresh', worker, api };
  }

  if (worker === null || api === null) {
    return refuse('api-lane-mixed', 'an existing Worker-only or API-only lane cannot be paired; no lane migration');
  }
  if (worker.phase !== 'parked' || api.phase !== 'parked') {
    return refuse('api-lane-custody', 'retained optional roles are not both parked; operator recovery required');
  }
  if (!plan.retained || !isDeepStrictEqual(plan.retained, worker)) {
    return refuse('api-lane-stale', 'the Worker plan does not carry the exact retained parked record');
  }
  try {
    assertApiFoundationWorkerCompatible(api, worker);
  } catch {
    return refuse('api-lane-binding', 'API and Worker bindings are not the same exact parked pair');
  }
  if (api.workerBinding === null || api.deploymentUid === null || api.binding === null) {
    return refuse('api-lane-binding', 'retained API record lacks its exact bindings');
  }
  // Exact checkpoint before any mutation (JOURNAL-CUSTODY section 3).
  try {
    (deps.verifyJournal ?? verifyApiJournal)({
      registryRoot: deps.registryRoot,
      slotId: ctx.record.slotId,
      slotLock: deps.slotLock,
      ...(deps.journalFs ? { fs: deps.journalFs } : {}),
    });
  } catch (error) {
    return refuse('api-journal', `retained journal continuity failed: ${error?.id ?? 'refused'}`);
  }
  const [w, a] = [
    await observe((n) => deps.observeOptional(n), namespace),
    await observe((n) => deps.observeApiOptional(n), namespace),
  ];
  if (!exactZeroRole(w, WORKER_DEPLOYMENT, worker.deploymentUid, ctx) || !exactZeroRole(a, API_DEPLOYMENT, api.deploymentUid, ctx)) {
    return refuse('api-lane-retained', 'a retained role Deployment is missing, replaced, scaled or has Pods; unknown refuses');
  }
  return { ok: true, mode: 'retained', worker, api };
}

/**
 * Reserve both optional roles together. Order: validate -> classify lane ->
 * pre-reservation combined capacity check -> (fresh) initialize or reuse the
 * header-only journal -> ONE synchronous paired CAS under the held slot lock
 * (admit judges the current locked snapshot with the shared predicate) that
 * binds Worker prepare-pending, API prepare-pending, attemptId and checkpoint.
 * No build, create or dispatch has happened when this returns.
 *
 * @returns {Promise<{ok:true,mode:string,agentWorker:object,apiFoundation:object,journal:object}|{ok:false,refusals:object[]}>}
 */
export async function reserveOptionalRolePair(plan, apiSelection, ctx, deps) {
  const { selection, retained } = plan;
  if (plan.mode !== 'select' || !selection) return refuse('agent-worker-selection', 'paired admission requires an explicit Worker selection');
  const api = planApiFoundationSelection(apiSelection);
  if (api.mode !== 'select') return refuse(api.refusal?.id ?? 'api-foundation-selection', api.refusal?.detail ?? 'api-foundation is not selected');
  const apiReplicas = api.selection.replicas;
  const slotId = ctx?.record?.slotId;
  if (
    typeof slotId !== 'string' ||
    slotId !== deps.slotId ||
    typeof ctx.record.worktreePath !== 'string' ||
    ctx.record.worktreePath.length === 0 ||
    typeof ctx.record.namespace !== 'string'
  ) {
    return refuse('api-slot', 'the owner-selected attached slot is not verified');
  }
  if (deps.lockHeld() !== true) return refuse('agent-worker-lock', 'slot operation lock is not held');
  const namespaceUid = ctx.projected?.namespaceUid;
  const temporalNamespaceId = ctx.temporal?.id;
  if (!isCanonicalUuid(namespaceUid)) return refuse('agent-namespace-uid', 'owned namespace UID was not observed');
  if (!isCanonicalUuid(temporalNamespaceId)) return refuse('agent-namespace', 'Temporal namespace UUID was not observed');
  if (retained && (retained.namespaceUid !== namespaceUid || retained.temporalNamespaceId !== temporalNamespaceId)) {
    return refuse('agent-namespace-drift', 'namespace identity differs from the retained record');
  }

  const lane = await classifyLane(ctx, deps, plan);
  if (!lane.ok) return lane;

  // Pre-reservation: the full selected set (Worker + API), observed capacity.
  const pre = await checkCapacity(deps, selection, { apiReplicas });
  if (!pre.ok) return refuse(pre.id, pre.detail);
  if (deps.lockHeld() !== true) return refuse('agent-worker-lock', 'slot operation lock was lost');

  let journal;
  let attemptId;
  let nextApi;
  if (lane.mode === 'fresh') {
    try {
      const init = (deps.initializeJournal ?? initializeFreshApiJournal)({
        registryRoot: deps.registryRoot,
        slotId,
        slotLock: deps.slotLock,
        namespaceUid,
        temporalNamespaceId,
        createAttemptId: deps.newId(),
        ...(deps.journalFs ? { fs: deps.journalFs } : {}),
      });
      journal = init.journal;
      attemptId = init.createAttemptId;
    } catch (error) {
      return refuse('api-journal', `journal header was not established: ${error?.id ?? 'refused'}`);
    }
    nextApi = {
      version: 1,
      namespaceUid,
      temporalNamespaceId,
      deploymentUid: null,
      createAttemptId: attemptId,
      phase: 'prepare-pending',
      binding: null,
      desiredReplicas: apiReplicas,
      journal: { ...journal },
      manifestSha256: null,
      workerBinding: null,
    };
  } else {
    nextApi = { ...lane.api, phase: 'prepare-pending', desiredReplicas: apiReplicas };
  }
  const nextWorker = buildAgentPrepareRecord({
    namespaceUid,
    temporalNamespaceId,
    selection,
    retained,
    createAttemptId: deps.newId(),
  });

  // The ONLY writer of both first intents. Synchronous: no await from here to
  // the end of the transaction.
  const admit = buildCombinedAdmit(deps, slotId, selection, { apiReplicas });
  try {
    deps.casPaired({
      expectedAgent: lane.worker,
      expectedApi: lane.api,
      nextAgent: nextWorker,
      nextApi,
      admit,
    });
  } catch (error) {
    const capacity = error?.id === 'api-foundation-capacity';
    return refuse(
      capacity ? 'agent-worker-capacity' : 'api-journal',
      capacity
        ? error.message
        : `paired prepare intent was not persisted: ${error?.id ?? 'refused'}; no build or create occurred, any header is retained`,
    );
  }
  return {
    ok: true,
    mode: lane.mode,
    agentWorker: nextWorker,
    apiFoundation: nextApi,
    journal: nextApi.journal,
    apiReplicas,
  };
}

/**
 * Combined admission entry: reserve both roles, then run the ordinary Worker
 * admission with the EXACT reserved Worker predecessor (it never reserves
 * again). The returned outcome carries the reserved API record for the API
 * create/ack state machine. A failure after reservation retains both pending
 * records and says so; nothing is rolled back here.
 */
export async function admitOptionalRolePair(plan, apiSelection, ctx, deps) {
  const reservation = await reserveOptionalRolePair(plan, apiSelection, ctx, deps);
  if (!reservation.ok) return reservation;
  const outcome = await admitAgentWorker(plan, ctx, deps, {
    reservedWorker: reservation.agentWorker,
    apiReplicas: reservation.apiReplicas,
  });
  if (!outcome.ok) return { ...outcome, reserved: reservation };
  return { ...outcome, apiFoundation: reservation.apiFoundation, reserved: reservation, mode: reservation.mode };
}
