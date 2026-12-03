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

import { createHash } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
  isHeaderOnlyJournal,
  validateApiFoundationBinding,
  validateApiFoundationRecord,
} from '../domain/dev-api-foundation.mjs';
import { validateAgentWorkerRecord } from '../domain/dev-agent-worker.mjs';
import { environmentSessionRoot } from '../domain/dev-environment-session.mjs';
import { API_FOUNDATION_TILT_ENV, renderDevSlotAppGraph } from '../rendering/dev-slot-app-graph.mjs';

const WORKER_DEPLOYMENT = 'agent-worker';
const DEV_CLUSTER = 'kind-offscreen-dev';

const refuse = (id, detail, extra = {}) => ({ ok: false, refusals: [{ id, detail }], ...extra });

/** Validate the explicit API selection `{enabled:true, replicas:1|3}`. */
export function planApiFoundationSelection(selection) {
  if (selection === undefined || selection === null) return { mode: 'none' };
  if (selection.enabled === true) {
    return {
      mode: 'refused',
      refusal: {
        id: 'api-foundation-retired',
        detail:
          'the private API foundation experiment is retired; optional activation is unavailable until a new API role contract is designed',
      },
    };
  }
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

/**
 * Live default for the Worker submission receipts proof (dev-agent-client.mjs
 * receiptPath). Absent file or absent directory is a clean zero; a symlink,
 * non-regular, hardlinked, group/other-accessible or unparsable entry is
 * unknown (`ok:false`); otherwise the number of non-empty receipt lines.
 */
export function defaultObserveWorkerSubmissionReceipts(registryRoot, io = {}) {
  const lstat = io.lstatSync ?? lstatSync;
  const read = io.readFileSync ?? readFileSync;
  return (slotId) => {
    try {
      const dir = join(environmentSessionRoot(registryRoot), 'agent-worker-receipts');
      const file = join(dir, `${slotId}.jsonl`);
      let dst;
      try {
        dst = lstat(dir);
      } catch (error) {
        if (error?.code === 'ENOENT') return { ok: true, count: 0 };
        return { ok: false };
      }
      if (!dst.isDirectory() || dst.isSymbolicLink()) return { ok: false };
      let st;
      try {
        st = lstat(file);
      } catch (error) {
        if (error?.code === 'ENOENT') return { ok: true, count: 0 };
        return { ok: false };
      }
      if (st.isSymbolicLink() || !st.isFile() || st.nlink !== 1 || (st.mode & 0o077) !== 0) return { ok: false };
      const lines = read(file, 'utf8').split('\n').filter(Boolean);
      for (const line of lines) JSON.parse(line);
      return { ok: true, count: lines.length };
    } catch {
      return { ok: false };
    }
  };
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
      receipts = await (deps.observeWorkerSubmissionReceipts ?? defaultObserveWorkerSubmissionReceipts(deps.registryRoot))(
        ctx.record.slotId,
      );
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

// ---- API create/ack state machine (API-E1-13 T02) -------------------------

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

function pendingFailure(id, detail, phase, extra = {}) {
  // The Worker is already acknowledged; the pending API custody is never forgotten.
  return refuse(id, detail, { workloadsTouched: true, apiPending: phase, ...extra });
}

function validateApiCreated(text, ctx) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const m = value?.metadata;
  const ok =
    value?.kind === 'Deployment' &&
    value.apiVersion === 'apps/v1' &&
    m?.name === API_DEPLOYMENT &&
    m.namespace === ctx.record.namespace &&
    labelsOwned(value, ctx.record.slotId) &&
    isCanonicalUuid(m.uid) &&
    value.spec?.replicas === 0;
  return ok ? m.uid : null;
}

/** Same UID, name, namespace, owner labels and `app` label, at zero with no Pods. */
function exactZeroApi(obs, uid, ctx) {
  return exactZeroRole(obs, API_DEPLOYMENT, uid, ctx) && obs.deployment.metadata?.labels?.app === API_DEPLOYMENT;
}

/** Private, atomic, mode 0600 frozen manifest `<sessionRoot>/api-foundation/<slot>.json`. */
export function writeFrozenApiFoundationManifest({ registryRoot, slotId, manifest, io = {} }) {
  if (sha256(manifest.json) !== manifest.sha256) throw new Error('manifest hash differs from its bytes');
  const dir = join(environmentSessionRoot(registryRoot), 'api-foundation');
  (io.mkdirSync ?? mkdirSync)(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${slotId}.json`);
  const tmp = `${path}.${process.pid}.tmp`;
  (io.writeFileSync ?? writeFileSync)(tmp, manifest.json, { mode: 0o600, flag: 'w' });
  (io.chmodSync ?? chmodSync)(tmp, 0o600);
  (io.renameSync ?? renameSync)(tmp, path);
  if (sha256((io.readFileSync ?? readFileSync)(path, 'utf8')) !== manifest.sha256) throw new Error('manifest readback mismatch');
  return path;
}

async function defaultCasApi(deps) {
  const registry = await import('../domain/dev-worktree-registry.mjs');
  return (args) =>
    registry.compareAndWriteApiFoundation({
      registryRoot: deps.registryRoot,
      slotId: deps.slotId,
      slotLock: deps.slotLock,
      ...args,
    });
}

async function liveApiDeps(deps, ctx) {
  const needsLive = !deps.buildApiArtifact || !deps.createApiDeployment;
  const spawnSync = needsLive ? (await import('node:child_process')).spawnSync : null;
  return {
    casApi: deps.casApi ?? (await defaultCasApi(deps)),
    buildApiArtifact:
      deps.buildApiArtifact ??
      (() => {
        const built = spawnSync('bash', ['infra/images/development/load-dev-slot-image.sh', '--api-foundation-artifact', ctx.record.slotId], {
          cwd: ctx.record.worktreePath,
          encoding: 'utf8',
          timeout: 1_800_000,
        });
        if (built.status !== 0) throw new Error('api-foundation artifact build failed');
        return JSON.parse(built.stdout.trim().split('\n').at(-1));
      }),
    createApiDeployment:
      deps.createApiDeployment ??
      ((namespace, document) =>
        spawnSync('kubectl', ['--context', DEV_CLUSTER, '-n', namespace, 'create', '-f', '-', '-o', 'json'], {
          encoding: 'utf8',
          timeout: 60_000,
          input: JSON.stringify(document),
        })),
    renderApiDocument:
      deps.renderApiDocument ??
      (({ record, worker, namespaceId, binding, replicas }) =>
        renderDevSlotAppGraph(
          record.slotId,
          { schemaReady: true, ports: record.ports },
          {
            agentWorker: {
              ref: worker.binding.ref,
              bundleSha256: worker.binding.bundleSha256,
              namespaceId,
              replicas: worker.replicas,
              memoryProfile: worker.memoryProfile,
            },
            apiFoundation: { ref: binding.ref, namespaceId, replicas },
          },
        ).documents.find((d) => d.kind === 'Deployment' && d.metadata.name === API_DEPLOYMENT)),
    writeManifest: deps.writeApiManifest ?? ((manifest) => writeFrozenApiFoundationManifest({ registryRoot: deps.registryRoot, slotId: ctx.record.slotId, manifest })),
  };
}

async function strictNamespace(deps, temporal) {
  let r;
  try {
    r = await deps.observeNamespace(temporal.namespace, temporal.id);
  } catch {
    r = { ok: false };
  }
  return r?.ok === true && r.namespace === temporal.namespace && r.id === temporal.id;
}

function exactBoundCheckpoint(deps, ctx, record) {
  try {
    const v = (deps.verifyJournal ?? verifyApiJournal)({
      registryRoot: deps.registryRoot,
      slotId: ctx.record.slotId,
      slotLock: deps.slotLock,
      ...(deps.journalFs ? { fs: deps.journalFs } : {}),
    });
    return ['device', 'inode', 'records', 'bytes', 'sha256'].every((k) => v.checkpoint?.[k] === record.journal[k]);
  } catch {
    return false;
  }
}

/**
 * Create/ack the zero-replica API Deployment after Worker admission succeeded.
 * `pair` is the successful result of {@link admitOptionalRolePair} (exact Worker
 * handoff and reserved API prepare record). Fresh lane: workerBinding + binding
 * persisted with create-pending BEFORE the single create (one CAS; the domain
 * has no prepare-pending -> prepare-pending transition); a lost/malformed create
 * response or readback leaves create-pending (no retry/adopt/scale). Retained
 * verified-zero lane skips create and accepts the same artifact only. Both end
 * with the frozen manifest file and activation-pending carrying the exact UID.
 */
export async function admitApiFoundation(plan, ctx, deps, pair) {
  if (!pair?.ok || !pair.agentWorker || !pair.apiFoundation) return refuse('api-foundation-pair', 'API admission requires the successful paired Worker admission');
  const { selection } = plan;
  const worker = pair.agentWorker;
  const apiReplicas = pair.reserved?.apiReplicas ?? pair.apiFoundation.desiredReplicas;
  const slotId = ctx.record.slotId;
  const held = () => deps.lockHeld() === true;
  const pend = (id, detail, phase, extra) => pendingFailure(id, detail, phase, extra);
  if (!held()) return pend('agent-worker-lock', 'slot operation lock is not held', 'prepare-pending');
  const reserved = pair.apiFoundation;

  // The registry, not memory, is the authority for both predecessors.
  const roles = readRoles(deps);
  if (
    !roles ||
    !isDeepStrictEqual(roles.apiFoundation, reserved) ||
    !isDeepStrictEqual(roles.agentWorker, worker.record) ||
    worker.record.phase !== 'activation-pending' ||
    !isCanonicalUuid(worker.deploymentUid) ||
    worker.record.deploymentUid !== worker.deploymentUid ||
    reserved.phase !== 'prepare-pending'
  ) {
    return pend('api-lane-stale', 'registry no longer holds the exact acknowledged Worker and reserved API prepare record', 'prepare-pending');
  }
  const workerBinding = {
    deploymentUid: worker.deploymentUid,
    ref: worker.binding.ref,
    digest: worker.binding.digest,
    bundleSha256: worker.binding.bundleSha256,
    temporalNamespaceId: worker.temporalNamespaceId,
  };
  const retained = reserved.deploymentUid !== null;
  if (retained && !isDeepStrictEqual(reserved.workerBinding, workerBinding)) {
    return pend('api-lane-binding', 'retained API workerBinding differs from the acknowledged Worker', 'prepare-pending');
  }
  const live = await liveApiDeps(deps, ctx);

  // Observe before any costly work.
  const before = await observe((n) => deps.observeApiOptional(n), ctx.record.namespace);
  if (retained ? !exactZeroApi(before, reserved.deploymentUid, ctx) : !absentInventory(before)) {
    return pend('api-lane-retained', 'API role inventory is not the expected exact state; no adoption', 'prepare-pending');
  }
  if (!exactBoundCheckpoint(deps, ctx, reserved)) {
    return pend('api-journal', 'journal does not match the exact bound checkpoint', 'prepare-pending');
  }
  const recheck = await checkCapacity(deps, selection, { apiReplicas });
  if (!recheck.ok) return pend(recheck.id, recheck.detail, 'prepare-pending');

  let binding;
  try {
    const nodes = recheck.cluster.nodes.map((n) => n.metadata?.name);
    binding = validateApiFoundationBinding(await live.buildApiArtifact(), { admittedNodes: nodes });
  } catch (error) {
    return pend('api-artifact', `API artifact was not admitted: ${error?.id ?? 'failed'}`, 'prepare-pending');
  }
  if (retained && !isDeepStrictEqual(JSON.parse(JSON.stringify(binding)), JSON.parse(JSON.stringify(reserved.binding)))) {
    return pend('api-artifact-changed', 'changed API artifact needs the separate compatibility route; frozen binding retained', 'prepare-pending');
  }
  if (!(await strictNamespace(deps, ctx.temporal))) return pend('agent-namespace', 'refreshed namespace observation failed', 'prepare-pending');
  if (!held()) return pend('agent-worker-lock', 'slot operation lock was lost', 'prepare-pending');
  const render = (replicas) =>
    live.renderApiDocument({ record: ctx.record, worker, namespaceId: ctx.temporal.id, binding, replicas });

  const freeze = (uid) => {
    const json = JSON.stringify(render(apiReplicas));
    const manifest = { json, sha256: sha256(json) };
    const tiltBinding = {
      deploymentUid: uid,
      namespace: ctx.record.namespace,
      namespaceId: ctx.temporal.id,
      namespaceUid: reserved.namespaceUid,
      ref: binding.ref,
      replicas: apiReplicas,
      slotId,
    };
    return { manifest, tiltBinding };
  };
  const finish = async (current, uid) => {
    let frozen;
    let manifestPath;
    try {
      frozen = freeze(uid);
      manifestPath = live.writeManifest(frozen.manifest);
    } catch {
      return pend('api-manifest', 'active manifest could not be frozen; no activation', current.phase);
    }
    const ack = { ...current, deploymentUid: uid, phase: 'activation-pending', manifestSha256: frozen.manifest.sha256 };
    try {
      live.casApi({ expected: current, next: ack });
    } catch (error) {
      return pend('api-journal', `activation-pending was not persisted: ${error?.id ?? 'refused'}`, current.phase);
    }
    return {
      ok: true,
      workloadsTouched: true,
      apiFoundation: Object.freeze({
        record: ack,
        binding,
        deploymentUid: uid,
        replicas: apiReplicas,
        namespaceUid: reserved.namespaceUid,
        temporalNamespaceId: ctx.temporal.id,
        manifest: Object.freeze({ json: frozen.manifest.json, sha256: frozen.manifest.sha256 }),
        tiltBinding: frozen.tiltBinding,
        manifestPath,
        manifestSha256: frozen.manifest.sha256,
        tiltEnv: Object.freeze({
          [API_FOUNDATION_TILT_ENV.binding]: JSON.stringify(frozen.tiltBinding),
          [API_FOUNDATION_TILT_ENV.manifest]: manifestPath,
          [API_FOUNDATION_TILT_ENV.manifestSha256]: frozen.manifest.sha256,
        }),
      }),
    };
  };

  if (retained) {
    const again = await observe((n) => deps.observeApiOptional(n), ctx.record.namespace);
    if (!exactZeroApi(again, reserved.deploymentUid, ctx)) {
      return pend('api-lane-retained', 'retained API Deployment changed during admission', 'prepare-pending');
    }
    return finish(reserved, reserved.deploymentUid);
  }

  const createPending = { ...reserved, phase: 'create-pending', binding, workerBinding };
  try {
    live.casApi({ expected: reserved, next: createPending });
  } catch (error) {
    return pend('api-journal', `create-pending was not persisted: ${error?.id ?? 'refused'}; no API resource was created`, 'prepare-pending');
  }
  let created;
  try {
    created = await live.createApiDeployment(ctx.record.namespace, render(0));
  } catch {
    created = null;
  }
  // Lost, failed or malformed create stays pending: no retry, adopt or scale.
  if (!created || created.error || created.signal || created.status !== 0) {
    return pend('api-create-ambiguous', 'API create outcome is unknown; create-pending retained', 'create-pending');
  }
  const uid = validateApiCreated(created.stdout ?? '', ctx);
  if (!uid) return pend('api-create-ambiguous', 'API create result is malformed; create-pending retained', 'create-pending');
  const readback = await observe((n) => deps.observeApiOptional(n), ctx.record.namespace);
  if (!exactZeroApi(readback, uid, ctx)) {
    return pend('api-create-ambiguous', 'created API Deployment could not be re-read as the same UID at zero; create-pending retained', 'create-pending');
  }
  return finish(createPending, uid);
}

/**
 * Proven pre-effect rollback of the FIRST paired intent to absent. Only when
 * both records are exactly the fresh prepare-pending pair (no UID, no binding,
 * Worker not created), the API journal is the exact header-only bound
 * checkpoint, both role inventories are absent and no Worker submission
 * receipts exist. The journal file and attempt header are retained. Anything
 * else retains pending custody and refuses.
 */
export async function rollbackFirstPairedIntent(ctx, deps) {
  const keep = (detail) => refuse('api-rollback-refused', `${detail}; pending custody retained`);
  if (deps.lockHeld() !== true) return keep('slot operation lock is not held');
  const roles = readRoles(deps);
  const { agentWorker: w, apiFoundation: a } = roles ?? {};
  if (
    !w ||
    !a ||
    w.phase !== 'prepare-pending' ||
    w.deploymentUid !== null ||
    w.binding !== null ||
    a.phase !== 'prepare-pending' ||
    a.deploymentUid !== null ||
    a.binding !== null ||
    a.workerBinding !== null ||
    !isHeaderOnlyJournal(a.journal) ||
    !exactBoundCheckpoint(deps, ctx, a)
  ) {
    return keep('records are not the exact first header-only paired prepare intent');
  }
  const ns = ctx.record.namespace;
  const [wo, ao] = [await observe((n) => deps.observeOptional(n), ns), await observe((n) => deps.observeApiOptional(n), ns)];
  if (!absentInventory(wo) || !absentInventory(ao)) return keep('a role resource exists or inventory is unreadable');
  let receipts;
  try {
    receipts = await (deps.observeWorkerSubmissionReceipts ?? defaultObserveWorkerSubmissionReceipts(deps.registryRoot))(ctx.record.slotId);
  } catch {
    receipts = null;
  }
  if (receipts?.ok !== true || receipts.count !== 0) return keep('Worker submission receipts exist or are unreadable');
  if (deps.lockHeld() !== true) return keep('slot operation lock was lost');
  try {
    deps.casPaired({ expectedAgent: w, expectedApi: a, nextAgent: null, nextApi: null, noUnknownMutation: true });
  } catch (error) {
    return keep(`rollback was not persisted: ${error?.id ?? 'refused'}`);
  }
  return { ok: true, rolledBack: true, retainedJournal: a.journal };
}
