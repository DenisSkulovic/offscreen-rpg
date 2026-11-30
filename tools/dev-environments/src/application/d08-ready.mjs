/**
 * D08 E1 exact serving-generation observation (SLOT-CONSTRUCTION.md S4a).
 *
 * Read-only and synchronous. Decides whether the exact launch recorded in the
 * published session is serving: current API/web Deployment generation,
 * ReplicaSet, one Ready Pod, owned Service and EndpointSlice, the S3 expected
 * template projection, exact-Pod runtime/web probes, all fenced by an
 * inventory read before and after. Every unknown or ambiguous observation is
 * a static refusal; cluster access (`run`, `readInventory`, `readiness`) is
 * injected and nothing is written.
 */

import { createHash } from 'node:crypto';
import {
  D08_API_ENV,
  D08_LAUNCH_ANNOTATION,
  D08_LAUNCH_ENV,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
  D08_WEB_ENV,
  encodeD08Handoff,
  validateD08SessionFixture,
} from '../domain/d08-fixture.mjs';
import { observeProcessIncarnation } from '../domain/dev-process-identity.mjs';
import { readD08Inventory } from './d08-zero-barrier.mjs';
import {
  assessWebDevServerReadiness,
  collectWebDevServerReadiness,
  DEV_RUNTIME_FRESHNESS_ROLES,
  observeSelectedSlotRuntimeRoles,
  readinessFromRemoteObservation,
} from './dev-status.mjs';
import { evaluateDevLoadedRuntimeReadiness } from '../../runtime/generation.mjs';

const ROLES = Object.freeze({
  api: { app: 'game-api', container: 'api' },
  web: { app: 'game-web', container: 'web' },
});
const RESERVED = Object.freeze(
  new Set([
    D08_API_ENV,
    D08_WEB_ENV,
    D08_NAMESPACE_ENV,
    D08_PORT_ENV,
    D08_LAUNCH_ENV,
  ]),
);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REVISION = 'deployment.kubernetes.io/revision';
const PROBE_TIMEOUT_MS = 5000;
const PROBE_MAX_BUFFER = 1024 * 1024;

class Refusal extends Error {
  /** @param {string} reason */
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}
/** @param {string} reason @returns {never} */
const refuse = (reason) => {
  throw new Refusal(reason);
};
/** @param {unknown} v */
const isObject = (v) =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v */
const isCount = (v) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
/** @param {unknown} v */
const isPositive = (v) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

/** @param {any} v */
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (isObject(v))
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, canonical(v[k])]),
    );
  return v;
}
/** @param {unknown} a @param {unknown} b */
const same = (a, b) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/** @param {any} o @param {string} namespace */
function metaOf(o, namespace) {
  if (!isObject(o) || !isObject(o.metadata)) return refuse('inventory-malformed');
  const m = o.metadata;
  if (typeof m.name !== 'string' || m.name === '' || m.namespace !== namespace)
    return refuse('inventory-malformed');
  if (m.labels !== undefined && !isObject(m.labels))
    return refuse('inventory-malformed');
  if (m.ownerReferences !== undefined && !Array.isArray(m.ownerReferences))
    return refuse('inventory-malformed');
  if (m.annotations !== undefined && !isObject(m.annotations))
    return refuse('inventory-malformed');
  return o;
}
/** @param {any} o */
const labelsOf = (o) => o.metadata.labels ?? {};
/** @param {any} o */
const ownersOf = (o) => o.metadata.ownerReferences ?? [];
/** @param {any} o */
const annotationsOf = (o) => o.metadata.annotations ?? {};

/** @param {any} o @param {string} app @param {string} slotId */
function ownedLabels(o, app, slotId) {
  const l = labelsOf(o);
  return (
    l.app === app &&
    l['offscreen.dev/slot'] === slotId &&
    l['offscreen.dev/owner'] === 'offscreen-dev' &&
    l['offscreen.rpg/profile'] === 'dev-slot'
  );
}
/** @param {any} selector @param {string} app @param {string} slotId */
function exactSelector(selector, app, slotId) {
  return (
    isObject(selector) &&
    Object.keys(selector).length === 2 &&
    selector.app === app &&
    selector['offscreen.dev/slot'] === slotId
  );
}
/** @param {any} status @param {string[]} names */
function zeroCounts(status, names) {
  for (const n of names) {
    const v = status[n];
    if (v === undefined) continue;
    if (!isCount(v)) refuse('inventory-malformed');
    if (v !== 0) refuse('residual-nonzero');
  }
}
/** @param {any} o */
function observedCurrent(o) {
  const gen = o.metadata.generation;
  const status = o.status;
  if (!isPositive(gen) || !isObject(status)) refuse('inventory-malformed');
  if (!isCount(status.observedGeneration)) refuse('generation-unobserved');
  if (status.observedGeneration < gen) refuse('generation-stale');
  return status;
}

/**
 * Reserved D08 entries in a pod-template/Pod spec: `{primary, others}` where
 * `others` counts reserved entries outside the single expected container.
 *
 * @param {any} spec pod spec
 * @param {string} containerName
 */
function reservedInSpec(spec, containerName) {
  if (!isObject(spec)) return refuse('inventory-malformed');
  /** @type {any[]} */
  let primary = [];
  let others = 0;
  let seen = 0;
  for (const key of ['containers', 'initContainers']) {
    const list = spec[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) refuse('inventory-malformed');
    for (const c of list) {
      if (!isObject(c)) refuse('inventory-malformed');
      const env = c.env;
      if (env !== undefined && !Array.isArray(env))
        refuse('inventory-malformed');
      const hits = (env ?? []).filter((e) => {
        if (!isObject(e)) refuse('inventory-malformed');
        return RESERVED.has(e.name);
      });
      if (key === 'containers' && c.name === containerName) {
        seen += 1;
        primary = hits;
      } else {
        others += hits.length;
      }
    }
  }
  if (seen !== 1) refuse('container-mismatch');
  if (!Array.isArray(spec.containers) || spec.containers.length !== 1)
    refuse('container-mismatch');
  return { primary, others };
}

/** @param {any} handoff @returns {Record<'api'|'web', any[]>} */
function expectedEnv(handoff) {
  return {
    api: [
      {
        name: D08_API_ENV,
        value: JSON.stringify({
          version: 1,
          slotId: handoff.slotId,
          alphaAccountId: handoff.alphaAccountId,
          betaAccountId: handoff.betaAccountId,
        }),
      },
      {
        name: D08_NAMESPACE_ENV,
        valueFrom: {
          fieldRef: { apiVersion: 'v1', fieldPath: 'metadata.namespace' },
        },
      },
      { name: D08_PORT_ENV, value: String(handoff.gamePort) },
    ],
    web: [
      {
        name: D08_WEB_ENV,
        value: JSON.stringify({ version: 1, slotId: handoff.slotId }),
      },
    ],
  };
}

/**
 * Exact enabled projection of a pod template or Pod against the handoff.
 *
 * @param {any} spec
 * @param {any} annotations
 * @param {any[]} expected
 * @param {string} containerName
 * @param {string} launchId
 */
function requireProjection(spec, annotations, expected, containerName, launchId) {
  const { primary, others } = reservedInSpec(spec, containerName);
  if (others !== 0) refuse('foreign-marker');
  if (!same(primary, expected)) refuse('projection-mismatch');
  if (!isObject(annotations) || annotations[D08_LAUNCH_ANNOTATION] !== launchId)
    refuse('launch-annotation-mismatch');
}

/**
 * Pure judgement of one complete inventory.
 *
 * @param {Record<string, any>} ctx
 * @param {any} inventory
 */
function judge(ctx, inventory) {
  const { owner, handoff, fixture } = ctx;
  if (!isObject(inventory)) return refuse('inventory-unknown');
  if (inventory.kind !== 'present') return refuse('inventory-not-present');
  const ns = inventory.namespace;
  if (
    !isObject(ns) ||
    !isObject(ns.metadata) ||
    ns.metadata.name !== owner.namespace ||
    ns.metadata.uid !== fixture.namespaceUid ||
    ns.metadata.uid !== handoff.namespaceUid ||
    ns.metadata.deletionTimestamp !== undefined
  ) {
    return refuse('namespace-mismatch');
  }
  const nsSlot = ns.metadata.labels?.['offscreen.dev/slot'];
  if (nsSlot !== undefined && nsSlot !== owner.slotId)
    return refuse('namespace-foreign');
  if (!Array.isArray(inventory.items)) return refuse('inventory-incomplete');
  const kinds = new Set([
    'Deployment',
    'ReplicaSet',
    'Pod',
    'Service',
    'EndpointSlice',
  ]);
  const objs = inventory.items.map((raw) => {
    const o = metaOf(raw, owner.namespace);
    if (!kinds.has(o.kind)) refuse('inventory-unexpected-kind');
    return o;
  });
  const ofKind = (/** @type {string} */ k) => objs.filter((o) => o.kind === k);
  const roleApps = new Set(Object.values(ROLES).map((r) => r.app));

  for (const d of ofKind('Deployment')) {
    if (roleApps.has(d.metadata.name)) continue;
    const c = d.spec?.template?.spec;
    if (isObject(c)) {
      for (const key of ['containers', 'initContainers']) {
        for (const x of c[key] ?? []) {
          for (const e of x?.env ?? []) {
            if (isObject(e) && RESERVED.has(e.name))
              return refuse('foreign-marker');
          }
        }
      }
    }
    if (annotationsOf({ metadata: d.spec?.template?.metadata ?? {} })[D08_LAUNCH_ANNOTATION] !== undefined)
      return refuse('foreign-marker');
  }

  const env = expectedEnv(handoff);
  /** @type {Record<string, any>} */
  const roles = {};
  /** @type {Record<string, any>} */
  const pods = {};
  /** @type {Record<string, any>} */
  const evidence = {};

  for (const [key, spec] of Object.entries(ROLES)) {
    const { app, container } = spec;
    const recorded = fixture.roles[key];
    const deployments = ofKind('Deployment').filter(
      (d) => d.metadata.name === app,
    );
    const services = ofKind('Service').filter((s) => s.metadata.name === app);
    if (deployments.length !== 1 || services.length !== 1)
      return refuse('role-missing-or-ambiguous');
    const dep = deployments[0];
    const svc = services[0];
    const dm = dep.metadata;
    if (
      !UUID.test(String(dm.uid)) ||
      dm.uid !== recorded.uid ||
      dm.deletionTimestamp !== undefined
    )
      return refuse('role-uid-drift');
    if (!ownedLabels(dep, app, owner.slotId)) return refuse('role-foreign');
    if (
      !exactSelector(dep.spec?.selector?.matchLabels, app, owner.slotId) ||
      dep.spec.selector.matchExpressions !== undefined
    )
      return refuse('role-selector-mismatch');
    if (!isPositive(dm.generation) || dm.generation < recorded.generation)
      return refuse('role-generation-regressed');

    // Template: exact S3 projection, launch annotation, single container.
    const tpl = dep.spec?.template;
    if (!isObject(tpl)) return refuse('inventory-malformed');
    requireProjection(
      tpl.spec,
      tpl.metadata?.annotations,
      env[key],
      container,
      handoff.launchId,
    );

    // Controller convergence at the current generation: exactly one.
    if (dep.spec.replicas !== 1) return refuse('role-desired-not-one');
    const ds = observedCurrent(dep);
    for (const n of [
      'replicas',
      'updatedReplicas',
      'readyReplicas',
      'availableReplicas',
    ]) {
      if (ds[n] !== 1) return refuse('role-not-converged');
    }
    zeroCounts(ds, ['unavailableReplicas', 'terminatingReplicas']);

    // Service identity.
    if (
      svc.metadata.deletionTimestamp !== undefined ||
      !UUID.test(String(svc.metadata.uid)) ||
      !ownedLabels(svc, app, owner.slotId) ||
      !exactSelector(svc.spec?.selector, app, owner.slotId)
    )
      return refuse('service-foreign');

    // ReplicaSets: every relevant one owned by the exact Deployment.
    const rsRelevant = ofKind('ReplicaSet').filter(
      (r) =>
        labelsOf(r).app === app ||
        ownersOf(r).some(
          (x) => isObject(x) && x.kind === 'Deployment' && x.name === app,
        ),
    );
    const revision = annotationsOf(dep)[REVISION];
    if (typeof revision !== 'string' || revision === '')
      return refuse('revision-missing');
    /** @type {any[]} */
    const current = [];
    for (const rs of rsRelevant) {
      const controllers = ownersOf(rs).filter(
        (x) => isObject(x) && x.controller === true,
      );
      if (
        controllers.length !== 1 ||
        controllers[0].kind !== 'Deployment' ||
        controllers[0].name !== app ||
        controllers[0].uid !== dm.uid ||
        !ownedLabels(rs, app, owner.slotId) ||
        rs.metadata.deletionTimestamp !== undefined ||
        !UUID.test(String(rs.metadata.uid))
      )
        return refuse('replicaset-foreign');
      const rStatus = observedCurrent(rs);
      if (annotationsOf(rs)[REVISION] === revision) {
        current.push(rs);
        if (rs.spec?.replicas !== 1) return refuse('replicaset-not-one');
        for (const n of ['replicas', 'readyReplicas', 'availableReplicas']) {
          if (rStatus[n] !== 1) return refuse('replicaset-not-converged');
        }
        zeroCounts(rStatus, ['terminatingReplicas']);
        requireProjection(
          rs.spec?.template?.spec,
          rs.spec?.template?.metadata?.annotations,
          env[key],
          container,
          handoff.launchId,
        );
      } else {
        if (rs.spec?.replicas !== 0) return refuse('replicaset-old-nonzero');
        zeroCounts(rStatus, [
          'replicas',
          'readyReplicas',
          'availableReplicas',
          'fullyLabeledReplicas',
          'terminatingReplicas',
        ]);
      }
    }
    if (current.length !== 1) return refuse('replicaset-current-ambiguous');
    const rsCur = current[0];

    // Pods: exactly one, the one owned by the current ReplicaSet.
    const podRelevant = ofKind('Pod').filter(
      (p) =>
        labelsOf(p).app === app ||
        ownersOf(p).some(
          (x) =>
            isObject(x) &&
            (rsRelevant.some(
              (r) => r.metadata.uid === x.uid || r.metadata.name === x.name,
            ) ||
              (x.kind === 'Deployment' && x.name === app)),
        ),
    );
    if (podRelevant.length !== 1) return refuse('pod-count');
    const pod = podRelevant[0];
    const pc = ownersOf(pod).filter(
      (x) => isObject(x) && x.controller === true,
    );
    if (
      pod.metadata.deletionTimestamp !== undefined ||
      !UUID.test(String(pod.metadata.uid)) ||
      pc.length !== 1 ||
      pc[0].kind !== 'ReplicaSet' ||
      pc[0].name !== rsCur.metadata.name ||
      pc[0].uid !== rsCur.metadata.uid ||
      !ownedLabels(pod, app, owner.slotId)
    )
      return refuse('pod-foreign');
    requireProjection(
      pod.spec,
      pod.metadata.annotations,
      env[key],
      container,
      handoff.launchId,
    );
    const conditions = pod.status?.conditions;
    if (
      pod.status?.phase !== 'Running' ||
      !Array.isArray(conditions) ||
      !conditions.some(
        (c) => isObject(c) && c.type === 'Ready' && c.status === 'True',
      )
    )
      return refuse('pod-not-ready');
    const statuses = pod.status.containerStatuses;
    if (
      !Array.isArray(statuses) ||
      statuses.length !== 1 ||
      !isObject(statuses[0]) ||
      statuses[0].name !== container ||
      statuses[0].ready !== true ||
      !isCount(statuses[0].restartCount) ||
      typeof statuses[0].imageID !== 'string' ||
      statuses[0].imageID === ''
    )
      return refuse('pod-container-mismatch');

    // EndpointSlices: owned by the exact Service, exactly one serving Pod.
    const slices = ofKind('EndpointSlice').filter(
      (e) =>
        labelsOf(e)['kubernetes.io/service-name'] === app ||
        ownersOf(e).some(
          (x) => isObject(x) && x.kind === 'Service' && x.name === app,
        ),
    );
    let endpoints = 0;
    for (const slice of slices) {
      const owners = ownersOf(slice).filter(
        (x) => isObject(x) && x.kind === 'Service',
      );
      if (
        labelsOf(slice)['kubernetes.io/service-name'] !== app ||
        owners.length !== 1 ||
        owners[0].name !== app ||
        owners[0].uid !== svc.metadata.uid ||
        slice.metadata.deletionTimestamp !== undefined ||
        !Array.isArray(slice.endpoints)
      )
        return refuse('endpoint-foreign');
      for (const ep of slice.endpoints) {
        endpoints += 1;
        const cond = isObject(ep) ? ep.conditions : undefined;
        const ref = isObject(ep) ? ep.targetRef : undefined;
        if (
          !isObject(cond) ||
          cond.ready !== true ||
          cond.serving === false ||
          cond.terminating === true ||
          !isObject(ref) ||
          ref.kind !== 'Pod' ||
          ref.namespace !== owner.namespace ||
          ref.name !== pod.metadata.name ||
          ref.uid !== pod.metadata.uid
        )
          return refuse('endpoint-mismatch');
      }
    }
    if (slices.length === 0) return refuse('endpoint-missing');
    if (endpoints !== 1) return refuse('endpoint-count');

    roles[key] = { uid: dm.uid, generation: dm.generation };
    pods[key] = {
      name: pod.metadata.name,
      uid: pod.metadata.uid,
      container,
      restartCount: statuses[0].restartCount,
      imageId: statuses[0].imageID,
    };
    evidence[key] = {
      service: svc.metadata.uid,
      replicaSet: rsCur.metadata.uid,
      slices: slices.map((s) => s.metadata.uid).sort(),
    };
  }
  if (roles.api.uid === roles.web.uid) return refuse('role-uid-collision');
  return { roles, pods, evidence };
}

/**
 * Default exact-Pod readiness adapter over the existing dev-status probes.
 * Runs only injected `run`; no host or default Deployment-selected Pod.
 *
 * @param {{namespace: string, slotId: string, run: Function,
 *   resolveImageIds?: Function,
 *   pods: Record<string, {name: string, container: string}>}} input
 */
export function observeD08PodReadiness(input) {
  const run = (/** @type {string[]} */ args) =>
    input.run(args, {
      encoding: 'utf8',
      timeout: PROBE_TIMEOUT_MS,
      timeoutMs: PROBE_TIMEOUT_MS,
      maxBuffer: PROBE_MAX_BUFFER,
    });
  const apiRole = DEV_RUNTIME_FRESHNESS_ROLES.find((r) => r.role === 'api');
  if (!apiRole) return refuse('api-role-missing');
  const observed = observeSelectedSlotRuntimeRoles({
    namespace: input.namespace,
    roles: [apiRole],
    environmentId: input.slotId,
    pods: { api: input.pods.api },
    run,
  });
  const api = readinessFromRemoteObservation(
    apiRole,
    observed.api,
    evaluateDevLoadedRuntimeReadiness,
    input.slotId,
  );
  const webInput = collectWebDevServerReadiness({
    namespace: input.namespace,
    run,
    resolveImageIds: input.resolveImageIds,
    pod: input.pods.web,
  });
  const web = assessWebDevServerReadiness(webInput);
  return { api: { ready: api.ready === true }, web: { ready: web.ready === true } };
}

/**
 * @param {{
 *   owner: {slotId: string, namespace: string},
 *   session: Record<string, any>,
 *   handoff: Record<string, any>,
 *   run: Function,
 *   readInventory?: Function,
 *   readiness?: Function,
 *   resolveImageIds?: Function,
 *   observeProcess?: Function,
 * }} args
 * @returns {{ok: true, roles: {api: {uid: string, generation: number}, web: {uid: string, generation: number}}, pods: Record<string, any>} | {ok: false, reason: string}}
 */
export function observeD08Ready(args) {
  try {
    const {
      owner,
      session,
      handoff,
      run,
      readInventory = readD08Inventory,
      readiness = observeD08PodReadiness,
      resolveImageIds,
      observeProcess = observeProcessIncarnation,
    } = args ?? {};
    if (
      !isObject(owner) ||
      typeof owner.slotId !== 'string' ||
      typeof owner.namespace !== 'string' ||
      !isObject(session) ||
      !isObject(handoff) ||
      typeof run !== 'function' ||
      typeof readInventory !== 'function' ||
      typeof readiness !== 'function'
    )
      return refuse('args-invalid');

    // Published, current, same-launch session with full scope.
    if (session.pendingSpawn !== undefined && session.pendingSpawn !== null)
      return refuse('session-pending-spawn');
    if (
      session.stopped === true ||
      session.parked === true ||
      session.released === true
    )
      return refuse('session-not-current');
    let fixture;
    try {
      fixture = validateD08SessionFixture(session);
    } catch {
      return refuse('session-invalid');
    }
    if (fixture === null) return refuse('session-no-fixture');
    if (fixture.phase !== 'pending' && fixture.phase !== 'active')
      return refuse('session-phase');
    let encoded;
    try {
      encoded = encodeD08Handoff(handoff);
    } catch {
      return refuse('handoff-invalid');
    }
    if (
      createHash('sha256').update(encoded).digest('hex') !==
        fixture.handoffSha256 ||
      handoff.launchId !== fixture.launchId ||
      handoff.namespaceUid !== fixture.namespaceUid ||
      handoff.slotId !== owner.slotId ||
      handoff.namespace !== owner.namespace ||
      session.slotId !== owner.slotId ||
      session.namespace !== owner.namespace ||
      session.checkoutPath !== handoff.checkoutPath ||
      session.gamePort !== handoff.gamePort ||
      session.tiltPort !== handoff.tiltPort
    )
      return refuse('scope-mismatch');
    const live = observeProcess(session);
    if (!isObject(live) || live.state !== 'owned')
      return refuse('tilt-not-owned');

    const ctx = { owner, handoff, fixture };
    const first = judge(ctx, readInventory(owner, { run }));

    const probe = readiness({
      namespace: owner.namespace,
      slotId: owner.slotId,
      run,
      resolveImageIds,
      pods: {
        api: { name: first.pods.api.name, container: first.pods.api.container },
        web: { name: first.pods.web.name, container: first.pods.web.container },
      },
    });
    if (!isObject(probe) || probe.api?.ready !== true || probe.web?.ready !== true)
      return refuse('runtime-not-ready');

    // Fence: the same exact objects after the probes, process still owned.
    const second = judge(ctx, readInventory(owner, { run }));
    if (!same(first, second)) return refuse('fence-drift');
    const after = observeProcess(session);
    if (!isObject(after) || after.state !== 'owned')
      return refuse('tilt-not-owned');

    return {
      ok: true,
      roles: {
        api: { ...first.roles.api },
        web: { ...first.roles.web },
      },
      pods: first.pods,
    };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.reason };
    return { ok: false, reason: 'observer-fault' };
  }
}
