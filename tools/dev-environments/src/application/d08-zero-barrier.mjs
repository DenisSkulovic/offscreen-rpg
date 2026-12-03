/**
 * D08 E1 owned-slot positive quiescence classifier (SLOT-CONSTRUCTION.md S2).
 *
 * Pure: no cluster, filesystem, clock or process access and no mutation of its
 * inputs. It judges an already-observed complete inventory. Known
 * disabled/enabled template state is reported separately from quiescence;
 * only a later barrier step may turn this into a final success. Every
 * unknown, foreign, malformed or ambiguous observation is a refusal with a
 * static reason code and never an inference of absence.
 */

import {
  D08_API_ENV,
  D08_LAUNCH_ANNOTATION,
  D08_LAUNCH_ENV,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
  D08_WEB_ENV,
} from '../domain/d08-fixture.mjs';
import { ORDINARY_DEPLOYMENT_IDENTITIES } from '../domain/dev-slot-topology.mjs';

const ROLES = Object.freeze({ api: 'game-api', web: 'game-web' });
/** Canonical single regular container per Deployment (d08-fixture-render locate). */
const CANONICAL_CONTAINER = Object.freeze({
  'game-api': 'api',
  'game-web': 'web',
});
const RESERVED_ENV = Object.freeze(
  new Set([
    D08_API_ENV,
    D08_WEB_ENV,
    D08_NAMESPACE_ENV,
    D08_PORT_ENV,
    D08_LAUNCH_ENV,
  ]),
);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KINDS = Object.freeze(
  new Set(['Deployment', 'ReplicaSet', 'Pod', 'Service', 'EndpointSlice']),
);
const DEPLOYMENT_COUNTS = Object.freeze([
  'replicas',
  'readyReplicas',
  'availableReplicas',
  'updatedReplicas',
  'unavailableReplicas',
  'terminatingReplicas',
]);
const REPLICASET_COUNTS = Object.freeze([
  'replicas',
  'readyReplicas',
  'availableReplicas',
  'fullyLabeledReplicas',
  'terminatingReplicas',
]);

/** Internal control-flow carrier for a static refusal code. */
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

/**
 * @param {unknown} obj
 * @param {string} namespace
 */
function metaOf(obj, namespace) {
  if (!isObject(obj)) return refuse('inventory-malformed');
  const o = /** @type {Record<string, any>} */ (obj);
  const m = o.metadata;
  if (
    !isObject(m) ||
    typeof m.name !== 'string' ||
    m.name === '' ||
    m.namespace !== namespace
  ) {
    return refuse('inventory-malformed');
  }
  if (m.labels !== undefined && !isObject(m.labels))
    return refuse('inventory-malformed');
  if (m.ownerReferences !== undefined && !Array.isArray(m.ownerReferences)) {
    return refuse('inventory-malformed');
  }
  return o;
}

/** @param {Record<string, any>} o */
const labelsOf = (o) => o.metadata.labels ?? {};
/** @param {Record<string, any>} o */
const ownersOf = (o) => o.metadata.ownerReferences ?? [];

/**
 * @param {Record<string, any>} o
 * @param {string} app
 * @param {string} slotId
 */
function ownedLabels(o, app, slotId) {
  const l = labelsOf(o);
  return (
    l.app === app &&
    l['offscreen.dev/slot'] === slotId &&
    l['offscreen.dev/owner'] === 'offscreen-dev' &&
    l['offscreen.rpg/profile'] === 'dev-slot'
  );
}

/**
 * @param {unknown} selector
 * @param {string} app
 * @param {string} slotId
 */
function exactSelector(selector, app, slotId) {
  if (!isObject(selector)) return false;
  const s = /** @type {Record<string, unknown>} */ (selector);
  const keys = Object.keys(s);
  return (
    keys.length === 2 && s.app === app && s['offscreen.dev/slot'] === slotId
  );
}

/**
 * Numeric status counters: omitted means zero, explicit nonzero or non-numeric
 * refuses. Only called after observedGeneration has been proven current.
 *
 * @param {Record<string, any>} status
 * @param {readonly string[]} names
 * @param {string} reason
 */
function zeroCounts(status, names, reason) {
  for (const n of names) {
    const v = status[n];
    if (v === undefined) continue;
    if (!isCount(v)) refuse('inventory-malformed');
    if (v !== 0) refuse(reason);
  }
}

/**
 * @param {Record<string, any>} o
 * @param {string} reason
 */
function requireObservedCurrent(o, reason) {
  const gen = o.metadata.generation;
  const status = o.status;
  if (!isPositive(gen) || !isObject(status)) refuse('inventory-malformed');
  const obs = status.observedGeneration;
  if (!isCount(obs)) refuse('generation-unobserved');
  if (obs < gen) refuse(reason);
  return status;
}

/** @param {Record<string, any>} deployment */
function containersOf(deployment) {
  const c = deployment.spec?.template?.spec?.containers;
  if (!Array.isArray(c) || c.length === 0) return refuse('inventory-malformed');
  const want = CANONICAL_CONTAINER[deployment.metadata.name];
  if (
    want === undefined ||
    c.length !== 1 ||
    !isObject(c[0]) ||
    c[0].name !== want
  ) {
    return refuse('container-noncanonical');
  }
  return c;
}

/**
 * True when the object's pod template carries any reserved D08 marker.
 *
 * @param {Record<string, any>} o
 */
function hasD08Marker(o) {
  const tpl = o.spec?.template;
  if (!isObject(tpl)) return false;
  const ann = tpl.metadata?.annotations;
  if (isObject(ann) && D08_LAUNCH_ANNOTATION in ann) return true;
  const specs = tpl.spec;
  if (!isObject(specs)) return false;
  for (const key of ['containers', 'initContainers']) {
    const list = specs[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) refuse('inventory-malformed');
    for (const c of list) {
      if (!isObject(c)) refuse('inventory-malformed');
      const env = c.env;
      if (env === undefined) continue;
      if (!Array.isArray(env)) refuse('inventory-malformed');
      for (const e of env) {
        if (!isObject(e)) refuse('inventory-malformed');
        if (RESERVED_ENV.has(e.name)) return true;
      }
    }
  }
  return false;
}

/**
 * Marker scan over an arbitrary pod-spec-bearing shape: object annotations,
 * template annotations, and every container/init container env.
 *
 * @param {Record<string, any>} o
 * @returns {boolean}
 */
function markerOnObject(o) {
  const ann = o.metadata?.annotations;
  if (ann !== undefined && !isObject(ann)) return refuse('inventory-malformed');
  if (isObject(ann) && D08_LAUNCH_ANNOTATION in ann) return true;
  if (hasD08Marker(o)) return true;
  // Pod: spec carries containers directly.
  const spec = o.spec;
  if (isObject(spec) && o.kind === 'Pod') {
    for (const key of ['containers', 'initContainers']) {
      const list = spec[key];
      if (list === undefined) continue;
      if (!Array.isArray(list)) return refuse('inventory-malformed');
      for (const c of list) {
        if (!isObject(c)) return refuse('inventory-malformed');
        if (c.env === undefined) continue;
        if (!Array.isArray(c.env)) return refuse('inventory-malformed');
        for (const e of c.env) {
          if (!isObject(e)) return refuse('inventory-malformed');
          if (RESERVED_ENV.has(e.name)) return true;
        }
      }
    }
  }
  return false;
}

/**
 * @param {Record<string, any>} owner
 * @param {Record<string, any>} inventory
 * @param {Record<string, any> | null} expected
 */
function classify(owner, inventory, expected) {
  if (
    !isObject(owner) ||
    typeof owner.slotId !== 'string' ||
    typeof owner.namespace !== 'string'
  ) {
    return refuse('owner-invalid');
  }
  const slotId = owner.slotId;
  const namespace = owner.namespace;
  if (expected !== null) {
    if (
      !isObject(expected) ||
      !isObject(expected.roles) ||
      (expected.namespaceUid !== null &&
        !UUID.test(String(expected.namespaceUid)))
    ) {
      return refuse('expected-invalid');
    }
  }
  if (!isObject(inventory)) return refuse('inventory-unknown');
  if (inventory.kind === 'absent') {
    if (inventory.namespaceUid !== null) return refuse('inventory-malformed');
    // Positive absence is valid only with no prior expectation of anything.
    if (expected !== null) return refuse('expected-namespace-missing');
    return {
      ok: true,
      state: 'absent',
      quiescent: true,
      namespaceUid: null,
      roles: { api: null, web: null },
    };
  }
  if (inventory.kind !== 'present') return refuse('inventory-unknown');

  // Namespace identity.
  const ns = inventory.namespace;
  if (
    !isObject(ns) ||
    !isObject(ns.metadata) ||
    ns.metadata.name !== namespace ||
    !UUID.test(String(ns.metadata.uid))
  ) {
    return refuse('namespace-invalid');
  }
  if (ns.metadata.deletionTimestamp !== undefined)
    return refuse('namespace-deleting');
  const nsLabels = ns.metadata.labels;
  if (nsLabels !== undefined && !isObject(nsLabels))
    return refuse('inventory-malformed');
  const nsSlot = nsLabels?.['offscreen.dev/slot'];
  if (nsSlot !== undefined && nsSlot !== slotId)
    return refuse('namespace-foreign');
  const namespaceUid = /** @type {string} */ (ns.metadata.uid);
  if (expected !== null && expected.namespaceUid !== namespaceUid) {
    return refuse('namespace-uid-drift');
  }

  const items = inventory.items;
  if (!Array.isArray(items)) return refuse('inventory-incomplete');
  const objs = items.map((raw) => {
    const o = metaOf(raw, namespace);
    if (!KINDS.has(o.kind)) refuse('inventory-unexpected-kind');
    return o;
  });
  const ofKind = (/** @type {string} */ k) => objs.filter((o) => o.kind === k);

  // Reserved D08 markers on any workload that is not a selected role.
  const roleNames = new Set(Object.values(ROLES));
  let foreignMarker = false;
  for (const d of ofKind('Deployment')) {
    if (!roleNames.has(d.metadata.name) && hasD08Marker(d))
      foreignMarker = true;
  }
  for (const o of objs) {
    if (o.kind !== 'Deployment' && markerOnObject(o)) {
      const l = labelsOf(o);
      const roleScoped =
        roleNames.has(l.app) ||
        roleNames.has(l['kubernetes.io/service-name']) ||
        roleNames.has(o.metadata.name);
      if (!roleScoped) foreignMarker = true;
    }
    if (
      o.kind === 'Deployment' &&
      isObject(o.metadata.annotations) &&
      D08_LAUNCH_ANNOTATION in o.metadata.annotations &&
      !roleNames.has(o.metadata.name)
    ) {
      foreignMarker = true;
    }
  }

  /** @type {Record<string, any>} */
  const roles = { api: null, web: null };
  let anyPresent = false;
  let anyAbsent = false;
  let enabled = false;

  for (const [key, app] of Object.entries(ROLES)) {
    const exp = expected?.roles?.[key] ?? null;
    if (
      exp !== null &&
      (!isObject(exp) ||
        !UUID.test(String(exp.uid)) ||
        !isPositive(exp.generation))
    ) {
      return refuse('expected-invalid');
    }
    const deployments = ofKind('Deployment').filter(
      (d) => d.metadata.name === app,
    );
    const services = ofKind('Service').filter((s) => s.metadata.name === app);
    if (deployments.length > 1 || services.length > 1)
      return refuse('role-ambiguous');
    const deployment = deployments[0] ?? null;
    const service = services[0] ?? null;

    const rsRelevant = ofKind('ReplicaSet').filter(
      (r) =>
        labelsOf(r).app === app ||
        ownersOf(r).some(
          (x) => isObject(x) && x.kind === 'Deployment' && x.name === app,
        ),
    );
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
    const sliceRelevant = ofKind('EndpointSlice').filter(
      (e) =>
        labelsOf(e)['kubernetes.io/service-name'] === app ||
        ownersOf(e).some(
          (x) => isObject(x) && x.kind === 'Service' && x.name === app,
        ),
    );

    if (deployment === null) {
      // Positive absence needs no expectation and no residual of any kind.
      if (exp !== null) return refuse('role-missing-expected');
      if (service !== null) return refuse('role-service-orphan');
      if (rsRelevant.length > 0) return refuse('replicaset-residual');
      if (podRelevant.length > 0) return refuse('pod-residual');
      if (sliceRelevant.length > 0) return refuse('endpoint-residual');
      anyAbsent = true;
      continue;
    }
    anyPresent = true;

    const dm = deployment.metadata;
    if (!UUID.test(String(dm.uid))) return refuse('inventory-malformed');
    if (dm.deletionTimestamp !== undefined) return refuse('role-deleting');
    if (!ownedLabels(deployment, app, slotId)) return refuse('role-foreign');
    if (
      !exactSelector(deployment.spec?.selector?.matchLabels, app, slotId) ||
      deployment.spec.selector.matchExpressions !== undefined
    ) {
      return refuse('role-selector-mismatch');
    }
    containersOf(deployment);
    if (exp !== null) {
      if (exp.uid !== dm.uid) return refuse('role-uid-drift');
      if (!isPositive(dm.generation) || dm.generation < exp.generation) {
        return refuse('role-generation-regressed');
      }
    }

    // Desired zero and controller-observed zero at the current generation.
    if (deployment.spec.replicas !== 0) return refuse('role-desired-nonzero');
    const dStatus = requireObservedCurrent(deployment, 'role-generation-stale');
    zeroCounts(dStatus, DEPLOYMENT_COUNTS, 'role-observed-nonzero');

    // Service identity and exact selector.
    if (service === null) return refuse('role-service-missing');
    if (service.metadata.deletionTimestamp !== undefined)
      return refuse('role-deleting');
    if (
      !ownedLabels(service, app, slotId) ||
      !UUID.test(String(service.metadata.uid)) ||
      !exactSelector(service.spec?.selector, app, slotId)
    ) {
      return refuse('service-foreign');
    }

    // Every relevant ReplicaSet must be owned by this exact Deployment and be
    // unable to create a Pod.
    for (const rs of rsRelevant) {
      const controllers = ownersOf(rs).filter(
        (x) => isObject(x) && x.controller === true,
      );
      if (
        controllers.length !== 1 ||
        controllers[0].kind !== 'Deployment' ||
        controllers[0].name !== app ||
        controllers[0].uid !== dm.uid ||
        !ownedLabels(rs, app, slotId)
      ) {
        return refuse('replicaset-foreign');
      }
      if (rs.spec?.replicas !== 0) return refuse('replicaset-desired-nonzero');
      const rStatus = requireObservedCurrent(rs, 'replicaset-generation-stale');
      zeroCounts(rStatus, REPLICASET_COUNTS, 'replicaset-observed-nonzero');
    }

    // No Pod at all, including terminating or not-ready ones.
    if (podRelevant.length > 0) return refuse('pod-residual');

    // Every relevant EndpointSlice must belong to the Service and be empty
    // regardless of endpoint conditions.
    for (const slice of sliceRelevant) {
      const owners = ownersOf(slice).filter(
        (x) => isObject(x) && x.kind === 'Service',
      );
      const byLabel = labelsOf(slice)['kubernetes.io/service-name'] === app;
      if (
        !byLabel ||
        (owners.length > 0 &&
          !owners.every(
            (x) => x.name === app && x.uid === service.metadata.uid,
          ))
      ) {
        return refuse('endpoint-foreign');
      }
      if (!Array.isArray(slice.endpoints)) return refuse('inventory-malformed');
      if (slice.endpoints.length > 0) return refuse('endpoint-residual');
    }

    if (hasD08Marker(deployment)) enabled = true;
    roles[key] = { uid: dm.uid, generation: dm.generation };
  }

  const state = foreignMarker
    ? 'ambiguous'
    : anyPresent && anyAbsent
      ? 'ambiguous'
      : !anyPresent
        ? 'absent'
        : enabled
          ? 'enabled'
          : 'disabled';
  return {
    ok: true,
    state,
    quiescent: state !== 'ambiguous',
    namespaceUid,
    roles,
  };
}

/**
 * Classifies an observed complete inventory. Never mutates inputs and never
 * throws on bad evidence.
 *
 * `expected` is null or `{namespaceUid, roles:{api:{uid,generation},web:{uid,generation}}}`.
 * Returns `{ok:true,state:'disabled'|'enabled'|'absent'|'ambiguous',quiescent,
 * namespaceUid,roles}` or `{ok:false,reason}`.
 *
 * @param {Record<string, any>} owner `{slotId,namespace}` of the exact owner
 * @param {Record<string, any>} inventory `{kind:'absent'|'present'|'unknown',...}`
 * @param {Record<string, any> | null} [expected]
 */
export function classifyD08Inventory(owner, inventory, expected = null) {
  try {
    return classify(owner, inventory, expected ?? null);
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.reason };
    return { ok: false, reason: 'classifier-fault' };
  }
}

/* ------------------------------------------------------------------------ *
 * C1: read-only layout observation. Separate from the strict zero-only S2
 * classifier; never authority to patch, release or declare serving ready.
 * ------------------------------------------------------------------------ */

/** @param {Record<string, any>} o @param {string} reason */
function onlyController(o, reason) {
  const c = ownersOf(o).filter((x) => isObject(x) && x.controller === true);
  if (c.length !== 1 || ownersOf(o).length !== 1) return refuse(reason);
  return c[0];
}

/**
 * Marker placement of a selected-or-disabled Deployment template.
 * Returns 'none' | 'complete' | 'incomplete'; refuses markers in unknown
 * (init) containers or on the Deployment object itself.
 *
 * @param {Record<string, any>} d
 * @param {string} app
 */
function templateMarker(d, app) {
  const ann = d.metadata.annotations;
  if (ann !== undefined && !isObject(ann)) return refuse('inventory-malformed');
  if (isObject(ann) && D08_LAUNCH_ANNOTATION in ann)
    return refuse('reserved-marker-foreign');
  const tpl = d.spec.template;
  const tann = tpl.metadata?.annotations;
  if (tann !== undefined && !isObject(tann)) return refuse('inventory-malformed');
  const launch = isObject(tann) ? tann[D08_LAUNCH_ANNOTATION] : undefined;
  for (const ic of tpl.spec.initContainers ?? []) {
    if (!isObject(ic)) return refuse('inventory-malformed');
    if (ic.env !== undefined && !Array.isArray(ic.env))
      return refuse('inventory-malformed');
    for (const e of ic.env ?? []) {
      if (!isObject(e)) return refuse('inventory-malformed');
      if (RESERVED_ENV.has(e.name)) return refuse('reserved-marker-foreign');
    }
  }
  const c = tpl.spec.containers[0];
  if (c.env !== undefined && !Array.isArray(c.env))
    return refuse('inventory-malformed');
  /** @type {Record<string, number>} */
  const count = {};
  for (const e of c.env ?? []) {
    if (!isObject(e)) return refuse('inventory-malformed');
    if (RESERVED_ENV.has(e.name)) count[e.name] = (count[e.name] ?? 0) + 1;
  }
  const any = launch !== undefined || Object.keys(count).length > 0;
  if (!any) return { kind: 'none', launchId: null };
  const want =
    app === 'game-api'
      ? [D08_API_ENV, D08_NAMESPACE_ENV, D08_PORT_ENV]
      : [D08_WEB_ENV];
  const exact =
    typeof launch === 'string' &&
    launch !== '' &&
    Object.keys(count).length === want.length &&
    want.every((n) => count[n] === 1);
  return {
    kind: exact ? 'complete' : 'incomplete',
    launchId: typeof launch === 'string' && launch !== '' ? launch : null,
  };
}

/**
 * @param {Record<string, any>} owner
 * @param {Record<string, any>} inventory
 * @param {string | null} expectedNamespaceUid
 */
function layout(owner, inventory, expectedNamespaceUid) {
  if (
    !isObject(owner) ||
    typeof owner.slotId !== 'string' ||
    typeof owner.namespace !== 'string'
  ) {
    return refuse('owner-invalid');
  }
  if (expectedNamespaceUid !== null && !UUID.test(String(expectedNamespaceUid)))
    return refuse('expected-invalid');
  if (!isObject(inventory)) return refuse('inventory-unknown');
  if (inventory.kind === 'absent') {
    if (inventory.namespaceUid !== null) return refuse('inventory-malformed');
    // Positive missing namespace is acceptable only without a prior identity.
    if (expectedNamespaceUid !== null) return refuse('expected-namespace-missing');
    return {
      ok: true,
      state: 'absent',
      namespaceUid: null,
      roles: { api: null, web: null },
    };
  }
  if (inventory.kind !== 'present') return refuse('inventory-unknown');
  const slotId = owner.slotId;
  const namespace = owner.namespace;
  const ns = inventory.namespace;
  if (
    !isObject(ns) ||
    !isObject(ns.metadata) ||
    ns.metadata.name !== namespace ||
    !UUID.test(String(ns.metadata.uid))
  ) {
    return refuse('namespace-invalid');
  }
  if (ns.metadata.deletionTimestamp !== undefined)
    return refuse('namespace-deleting');
  const nsLabels = ns.metadata.labels;
  if (nsLabels !== undefined && !isObject(nsLabels))
    return refuse('inventory-malformed');
  if (nsLabels?.['offscreen.dev/slot'] !== slotId)
    return refuse('namespace-foreign');
  const namespaceUid = /** @type {string} */ (ns.metadata.uid);
  if (expectedNamespaceUid !== null && expectedNamespaceUid !== namespaceUid)
    return refuse('namespace-uid-drift');
  if (!Array.isArray(inventory.items)) return refuse('inventory-incomplete');
  const objs = inventory.items.map((/** @type {unknown} */ raw) => {
    const o = metaOf(raw, namespace);
    if (!KINDS.has(o.kind)) refuse('inventory-unexpected-kind');
    return o;
  });
  const ofKind = (/** @type {string} */ k) => objs.filter((o) => o.kind === k);
  const roleApps = new Set(Object.values(ROLES));
  const claimed = new Set();

  // Markers outside the two role chains refuse (never classified partial).
  for (const d of ofKind('Deployment')) {
    if (!roleApps.has(d.metadata.name) && markerOnObject(d))
      return refuse('reserved-marker-foreign');
  }

  /** @type {Record<string, any>} */
  const roles = { api: null, web: null };
  let present = 0;
  let selectedRoles = 0;
  let disabledRoles = 0;
  let partial = false;

  for (const [key, app] of Object.entries(ROLES)) {
    const deployments = ofKind('Deployment').filter(
      (d) => d.metadata.name === app,
    );
    const services = ofKind('Service').filter((s) => s.metadata.name === app);
    if (deployments.length > 1 || services.length > 1)
      return refuse('role-ambiguous');
    const dep = deployments[0] ?? null;
    const svc = services[0] ?? null;
    const ownsApp = (/** @type {Record<string, any>} */ o) =>
      labelsOf(o).app === app ||
      ownersOf(o).some(
        (x) => isObject(x) && x.kind === 'Deployment' && x.name === app,
      );
    const rsAll = ofKind('ReplicaSet').filter(ownsApp);
    const podRel = ofKind('Pod').filter(
      (p) =>
        labelsOf(p).app === app ||
        ownersOf(p).some(
          (x) =>
            isObject(x) &&
            (rsAll.some(
              (r) => r.metadata.uid === x.uid || r.metadata.name === x.name,
            ) ||
              (x.kind === 'ReplicaSet' && String(x.name).startsWith(app))),
        ),
    );
    const sliceAll = ofKind('EndpointSlice').filter(
      (e) =>
        labelsOf(e)['kubernetes.io/service-name'] === app ||
        ownersOf(e).some(
          (x) => isObject(x) && x.kind === 'Service' && x.name === app,
        ),
    );
    if (dep === null) {
      if (svc !== null || rsAll.length > 0 || podRel.length > 0 || sliceAll.length > 0)
        return refuse('role-orphan');
      continue;
    }
    present += 1;
    if (svc === null) return refuse('role-service-missing');
    const dm = dep.metadata;
    if (!UUID.test(String(dm.uid)) || !isPositive(dm.generation))
      return refuse('inventory-malformed');
    if (dm.deletionTimestamp !== undefined) return refuse('role-deleting');
    if (!ownedLabels(dep, app, slotId)) return refuse('role-foreign');
    if (
      !exactSelector(dep.spec?.selector?.matchLabels, app, slotId) ||
      dep.spec.selector.matchExpressions !== undefined
    ) {
      return refuse('role-selector-mismatch');
    }
    if (!isObject(dep.spec.template?.spec)) return refuse('inventory-malformed');
    containersOf(dep);
    if (svc.metadata.deletionTimestamp !== undefined)
      return refuse('role-deleting');
    if (
      !ownedLabels(svc, app, slotId) ||
      !UUID.test(String(svc.metadata.uid)) ||
      !exactSelector(svc.spec?.selector, app, slotId)
    ) {
      return refuse('service-foreign');
    }
    const desired = dep.spec.replicas;
    if (desired !== 0 && desired !== 1) return refuse('role-desired-invalid');
    const marker = templateMarker(dep, app);

    // Exact controller chains.
    for (const rs of rsAll) {
      const c = onlyController(rs, 'replicaset-foreign');
      if (
        c.kind !== 'Deployment' ||
        c.name !== app ||
        c.uid !== dm.uid ||
        !ownedLabels(rs, app, slotId) ||
        !UUID.test(String(rs.metadata.uid))
      ) {
        return refuse('replicaset-foreign');
      }
      claimed.add(rs);
    }
    for (const p of podRel) {
      const c = onlyController(p, 'pod-orphan');
      const parent = rsAll.find(
        (r) => r.metadata.uid === c.uid && r.metadata.name === c.name,
      );
      if (c.kind !== 'ReplicaSet' || parent === undefined || !ownedLabels(p, app, slotId))
        return refuse('pod-orphan');
      claimed.add(p);
    }
    for (const sl of sliceAll) {
      const c = onlyController(sl, 'endpoint-foreign');
      if (
        c.kind !== 'Service' ||
        c.name !== app ||
        c.uid !== svc.metadata.uid ||
        labelsOf(sl)['kubernetes.io/service-name'] !== app ||
        !Array.isArray(sl.endpoints)
      ) {
        return refuse('endpoint-foreign');
      }
      claimed.add(sl);
    }
    // Descendant markers: inert historical RS (zero, observed, no Pod) may
    // retain them; anything live or unknown that carries one marks partial.
    let descMarker = false;
    for (const rs of rsAll) {
      if (!markerOnObject(rs)) continue;
      const rGen = rs.metadata.generation;
      const st = rs.status;
      const inert =
        rs.spec?.replicas === 0 &&
        isPositive(rGen) &&
        isObject(st) &&
        isCount(st.observedGeneration) &&
        st.observedGeneration >= rGen &&
        REPLICASET_COUNTS.every((n) => st[n] === undefined || st[n] === 0) &&
        !podRel.some((p) => ownersOf(p)[0].uid === rs.metadata.uid);
      if (!inert) descMarker = true;
    }
    for (const p of podRel) if (markerOnObject(p)) descMarker = true;

    // Readiness: observed current desired-one Deployment, exactly one owned
    // ready current Pod and a ready non-terminating endpoint for it.
    let ready = false;
    if (desired === 1) {
      const st = dep.status;
      const live = podRel.filter((p) => p.metadata.deletionTimestamp === undefined);
      const readyPod = (/** @type {Record<string, any>} */ p) =>
        p.status?.phase === 'Running' &&
        Array.isArray(p.status?.conditions) &&
        p.status.conditions.some(
          (/** @type {any}*/ c) => isObject(c) && c.type === 'Ready' && c.status === 'True',
        );
      const only = live[0];
      const endpoints = sliceAll.flatMap((sl) => sl.endpoints);
      const parentRs = only
        ? rsAll.find((r) => r.metadata.uid === ownersOf(only)[0].uid)
        : undefined;
      ready =
        isObject(st) &&
        isCount(st.observedGeneration) &&
        st.observedGeneration >= dm.generation &&
        st.replicas === 1 &&
        st.updatedReplicas === 1 &&
        st.readyReplicas === 1 &&
        st.availableReplicas === 1 &&
        (st.unavailableReplicas ?? 0) === 0 &&
        (st.terminatingReplicas ?? 0) === 0 &&
        live.length === 1 &&
        podRel.length === 1 &&
        readyPod(only) &&
        parentRs !== undefined &&
        parentRs.spec?.replicas === 1 &&
        endpoints.length === 1 &&
        isObject(endpoints[0]) &&
        endpoints[0].conditions?.ready === true &&
        endpoints[0].conditions?.terminating !== true &&
        endpoints[0].targetRef?.kind === 'Pod' &&
        endpoints[0].targetRef?.name === only.metadata.name;
    }
    const hasLive = podRel.length > 0 || sliceAll.some((e) => e.endpoints.length > 0);
    roles[key] = {
      uid: dm.uid,
      generation: dm.generation,
      launchId: marker.launchId,
      desired,
      ready,
    };
    if (desired === 1 && marker.kind === 'complete') selectedRoles += 1;
    else if (desired === 0 && marker.kind === 'none' && !descMarker && !hasLive)
      disabledRoles += 1;
    else partial = true;
  }

  // Role-unrelated objects that carry any reserved marker refuse.
  for (const o of objs) {
    if (o.kind === 'Deployment' || claimed.has(o)) continue;
    if (markerOnObject(o)) return refuse('reserved-marker-foreign');
  }

  /** @type {'absent'|'disabled'|'selected'|'partial'} */
  let state = 'partial';
  if (present === 0) state = 'absent';
  else if (!partial && present === 2 && selectedRoles === 2) state = 'selected';
  else if (!partial && present === 2 && disabledRoles === 2) state = 'disabled';
  return { ok: true, state, namespaceUid, roles };
}

/**
 * Read-only layout evidence, distinct from the strict zero-only S2 classifier.
 * Never throws; returns `{ok:true,state:'absent'|'disabled'|'selected'|'partial',
 * namespaceUid,roles:{api,web}}` or `{ok:false,reason}`. Never authority to
 * patch, release or declare serving ready.
 *
 * @param {Record<string, any>} owner `{slotId,namespace}`
 * @param {Record<string, any>} inventory raw inventory from readD08Inventory
 * @param {string | null} [expectedNamespaceUid]
 */
export function inspectD08Layout(owner, inventory, expectedNamespaceUid = null) {
  try {
    return layout(owner, inventory, expectedNamespaceUid ?? null);
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.reason };
    return { ok: false, reason: 'layout-fault' };
  }
}

/* ------------------------------------------------------------------------ *
 * T02: bounded read adapter, pure disable patch and synchronous barrier.
 * All cluster access is injected (`run`, `read`, `patch`, `wait`); nothing
 * here spawns a process, touches the filesystem or reads secrets.
 * ------------------------------------------------------------------------ */

const KUBE_CONTEXT = 'kind-offscreen-dev';
const REQUEST_TIMEOUT_ARG = '--request-timeout=5s';
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const CALL_TIMEOUT_MS = 5000;
const BARRIER_BUDGET_MS = 60000;
const POLL_MS = 250;
/** Post-patch classifier refusals that can drain; everything else is immediate. */
const DRAINING_REASONS = Object.freeze(
  new Set([
    'generation-unobserved',
    'role-generation-stale',
    'role-observed-nonzero',
    'replicaset-generation-stale',
    'replicaset-observed-nonzero',
    'replicaset-desired-nonzero',
    'pod-residual',
    'endpoint-residual',
  ]),
);
const DNS_LABEL = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;
const ANNOTATION_PATH = `/spec/template/metadata/annotations/${D08_LAUNCH_ANNOTATION.replace(/~/g, '~0').replace(/\//g, '~1')}`;

/**
 * @param {unknown} r result of an injected spawnSync-shaped `run`
 * @returns {string} stdout
 */
function stdoutOf(r) {
  if (!isObject(r)) return refuse('run-malformed');
  const res = /** @type {Record<string, any>} */ (r);
  if (res.error !== undefined && res.error !== null)
    return refuse('run-failed');
  if (res.signal) return refuse('run-failed');
  if (res.status !== 0) return refuse('run-failed');
  if (typeof res.stdout !== 'string') return refuse('run-malformed');
  if (Buffer.byteLength(res.stdout, 'utf8') > MAX_OUTPUT_BYTES)
    return refuse('run-output-too-large');
  return res.stdout;
}

/** @param {string} text */
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return refuse('run-malformed');
  }
}

/**
 * Reads the raw owned namespace and a complete unfiltered workload list, in
 * memory only. Never throws; every doubt is `{kind:'unknown',reason}`.
 *
 * `run(args, {timeoutMs, maxBuffer})` is spawnSync-shaped (`status`,
 * `stdout`, `error`, `signal`) and is the only cluster access.
 *
 * @param {Record<string, any>} owner `{slotId,namespace}`
 * @param {{run: Function, timeoutMs?: number}} adapters
 */
export function readD08Inventory(
  owner,
  { run, timeoutMs = CALL_TIMEOUT_MS } = /** @type {any} */ ({}),
) {
  try {
    if (
      !isObject(owner) ||
      typeof owner.slotId !== 'string' ||
      typeof owner.namespace !== 'string' ||
      !DNS_LABEL.test(owner.namespace)
    ) {
      return refuse('owner-invalid');
    }
    if (typeof run !== 'function') return refuse('run-missing');
    const t = Math.max(
      1,
      Math.min(
        CALL_TIMEOUT_MS,
        Number.isFinite(timeoutMs) ? timeoutMs : CALL_TIMEOUT_MS,
      ),
    );
    const base = ['--context', KUBE_CONTEXT, REQUEST_TIMEOUT_ARG];
    const opts = {
      encoding: 'utf8',
      timeout: t,
      timeoutMs: t,
      maxBuffer: MAX_OUTPUT_BYTES,
    };

    const nsText = stdoutOf(
      run(
        [
          ...base,
          'get',
          'namespace',
          owner.namespace,
          '--ignore-not-found',
          '-o',
          'json',
        ],
        opts,
      ),
    );
    if (nsText.trim() === '') return { kind: 'absent', namespaceUid: null };
    const ns = parseJson(nsText);
    if (!isObject(ns) || ns.kind !== 'Namespace')
      return refuse('run-malformed');

    const listText = stdoutOf(
      run(
        [
          ...base,
          '-n',
          owner.namespace,
          'get',
          'deployments,replicasets,pods,services,endpointslices',
          '-o',
          'json',
        ],
        opts,
      ),
    );
    const list = parseJson(listText);
    if (!isObject(list) || list.kind !== 'List' || !Array.isArray(list.items)) {
      return refuse('run-malformed');
    }
    if (isObject(list.metadata) && list.metadata.continue)
      return refuse('list-truncated');
    return { kind: 'present', namespace: ns, items: list.items };
  } catch (error) {
    return {
      kind: 'unknown',
      reason: error instanceof Refusal ? error.reason : 'read-fault',
    };
  }
}

/** @param {unknown} a @param {unknown} b */
function deepEqual(a, b) {
  if (a === b) return true;
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null
  )
    return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(
    (k) =>
      Object.prototype.hasOwnProperty.call(b, k) &&
      deepEqual(/** @type {any} */ (a)[k], /** @type {any} */ (b)[k]),
  );
}

/**
 * Pure planner for the single observed Deployment. Throws Refusal only.
 *
 * @param {Record<string, any>} deployment
 */
function planDisable(deployment) {
  if (
    !isObject(deployment) ||
    !isObject(deployment.metadata) ||
    !isObject(deployment.spec)
  ) {
    return refuse('patch-input-invalid');
  }
  const m = deployment.metadata;
  if (typeof m.uid !== 'string' || !UUID.test(m.uid))
    return refuse('patch-input-invalid');
  if (typeof m.resourceVersion !== 'string' || m.resourceVersion === '')
    return refuse('patch-input-invalid');
  if (deployment.spec.replicas !== 0) return refuse('role-desired-nonzero');
  const tpl = deployment.spec.template;
  if (!isObject(tpl) || !isObject(tpl.spec))
    return refuse('patch-input-invalid');
  const containers = tpl.spec.containers;
  if (!Array.isArray(containers) || containers.length !== 1)
    return refuse('container-not-single');
  const c = containers[0];
  if (!isObject(c) || typeof c.name !== 'string' || c.name === '')
    return refuse('container-malformed');
  if (c.name !== CANONICAL_CONTAINER[String(m.name)])
    return refuse('container-noncanonical');
  const init = tpl.spec.initContainers;
  if (init !== undefined) {
    if (!Array.isArray(init)) return refuse('inventory-malformed');
    for (const ic of init) {
      if (!isObject(ic)) return refuse('inventory-malformed');
      if (ic.env !== undefined && !Array.isArray(ic.env))
        return refuse('inventory-malformed');
      if (
        (ic.env ?? []).some((e) => !isObject(e) || RESERVED_ENV.has(e.name))
      ) {
        return refuse('reserved-marker-foreign');
      }
    }
  }
  if (c.env !== undefined && !Array.isArray(c.env))
    return refuse('env-malformed');
  const env = c.env ?? [];
  /** @type {number[]} */
  const removeAt = [];
  env.forEach((e, i) => {
    if (!isObject(e) || typeof e.name !== 'string') refuse('env-malformed');
    if (RESERVED_ENV.has(e.name)) removeAt.push(i);
  });
  const ann = tpl.metadata?.annotations;
  if (ann !== undefined && !isObject(ann)) return refuse('inventory-malformed');
  const hasAnnotation = isObject(ann) && D08_LAUNCH_ANNOTATION in ann;

  const base = '/spec/template/spec/containers/0';
  /** @type {Array<Record<string, any>>} */
  const patch = [
    { op: 'test', path: '/metadata/uid', value: m.uid },
    { op: 'test', path: '/metadata/resourceVersion', value: m.resourceVersion },
    { op: 'test', path: '/spec/replicas', value: 0 },
    { op: 'test', path: `${base}/name`, value: c.name },
  ];
  for (const i of [...removeAt].reverse()) {
    patch.push({
      op: 'test',
      path: `${base}/env/${i}/name`,
      value: env[i].name,
    });
    patch.push({ op: 'remove', path: `${base}/env/${i}` });
  }
  if (hasAnnotation) {
    patch.push({
      op: 'test',
      path: ANNOTATION_PATH,
      value: ann[D08_LAUNCH_ANNOTATION],
    });
    patch.push({ op: 'remove', path: ANNOTATION_PATH });
  }
  const changed = removeAt.length > 0 || hasAnnotation;

  // The exact template the Deployment must have after the patch.
  const next = structuredClone(tpl);
  if (removeAt.length > 0) {
    next.spec.containers[0].env = env.filter((_, i) => !removeAt.includes(i));
  }
  if (hasAnnotation) delete next.metadata.annotations[D08_LAUNCH_ANNOTATION];
  return { patch, changed, expectedTemplate: next, container: c.name };
}

/**
 * Pure: builds the CAS JSON Patch for one observed owned Deployment at zero.
 * Returns `{ok:true,changed,patch,container,expectedTemplate}` or
 * `{ok:false,reason}`. Never mutates its input.
 *
 * @param {Record<string, any>} deployment
 */
export function buildD08DisablePatch(deployment) {
  try {
    return { ok: true, ...planDisable(deployment) };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Refusal ? error.reason : 'patch-fault',
    };
  }
}

/**
 * Synchronous bounded disable-while-zero barrier. The caller already holds the
 * slot lock; this adds no lock, lease or force/delete path.
 *
 * Adapters: `read(owner,{timeoutMs})` -> inventory (see readD08Inventory);
 * `patch(owner,{name,patch,timeoutMs})` -> `{kind:'patched',deployment}` or
 * `{kind:'unknown',reason}`; `wait(ms)` blocks; `clock()` is monotonic ms;
 * `observeWriterStopped()` / `observeOwner()` return exactly `true` when the
 * writer is positively stopped / registry scope, lease and namespace UID still
 * match. Success is returned only after a fresh complete re-observation.
 *
 * @param {Record<string, any>} args
 */
export function ensureD08DisabledZero(args) {
  /** @type {{namespaceUid: string|null, roles: Record<string, any>} | null} */
  let partial = null;
  /** @param {string} reason */
  const fail = (reason) =>
    partial === null ? { ok: false, reason } : { ok: false, reason, partial };
  try {
    const {
      owner,
      expected = null,
      clock,
      deadlineMs,
      observeWriterStopped,
      observeOwner,
      read,
      patch,
      wait,
    } = args ?? {};
    if (
      typeof clock !== 'function' ||
      typeof read !== 'function' ||
      typeof patch !== 'function' ||
      typeof wait !== 'function' ||
      typeof observeWriterStopped !== 'function' ||
      typeof observeOwner !== 'function' ||
      typeof deadlineMs !== 'number' ||
      !Number.isFinite(deadlineMs)
    ) {
      return fail('barrier-input-invalid');
    }
    const start = clock();
    if (typeof start !== 'number' || !Number.isFinite(start))
      return fail('barrier-input-invalid');
    const deadline = Math.min(deadlineMs, start + BARRIER_BUDGET_MS);
    /** @returns {number} remaining call budget, refusing when spent */
    const budget = () => {
      const now = clock();
      if (typeof now !== 'number' || !Number.isFinite(now))
        return refuse('barrier-input-invalid');
      const left = deadline - now;
      if (!(left > 0)) return refuse('barrier-deadline');
      return Math.min(CALL_TIMEOUT_MS, left);
    };
    const gate = () => {
      if (observeWriterStopped() !== true) refuse('writer-not-stopped');
      if (observeOwner() !== true) refuse('owner-unverified');
    };
    /** Fresh classified observation plus the observed objects. */
    const observe = () => {
      const inventory = read(owner, { timeoutMs: budget() });
      const c = classifyD08Inventory(owner, inventory, expected);
      if (!c.ok) return refuse(c.reason);
      return { inventory, c };
    };
    /** @param {any} c */
    const keep = (c) => {
      partial = { namespaceUid: c.namespaceUid, roles: c.roles };
    };

    gate();
    let { inventory, c } = observe();
    if (c.state === 'ambiguous' || !c.quiescent) return fail('state-ambiguous');
    keep(c);

    /** @type {Record<string, number>} */
    const written = {};
    if (c.state === 'enabled') {
      for (const app of Object.values(ROLES)) {
        const dep = inventory.items.find(
          (/** @type {any} */ o) =>
            o.kind === 'Deployment' && o.metadata.name === app,
        );
        if (dep === undefined || !hasD08Marker(dep)) continue;
        const plan = planDisable(dep);
        if (!plan.changed) continue;
        gate();
        const r = patch(owner, {
          name: app,
          patch: plan.patch,
          timeoutMs: budget(),
        });
        if (!isObject(r) || r.kind !== 'patched' || !isObject(r.deployment))
          return fail('patch-incomplete');
        const d = r.deployment;
        if (
          d.metadata?.uid !== dep.metadata.uid ||
          d.metadata?.name !== app ||
          d.metadata?.namespace !== dep.metadata.namespace
        ) {
          return fail('patch-uid-drift');
        }
        if (
          !isPositive(d.metadata.generation) ||
          d.metadata.generation <= dep.metadata.generation
        ) {
          return fail('patch-generation-unwritten');
        }
        if (
          d.spec?.replicas !== 0 ||
          hasD08Marker(d) ||
          !deepEqual(d.spec?.template, plan.expectedTemplate) ||
          !deepEqual(d.metadata.labels ?? {}, dep.metadata.labels ?? {})
        ) {
          return fail('patch-readback-mismatch');
        }
        written[app] = d.metadata.generation;
      }
    }

    // Repeat full quiescence until the written generation is observed.
    for (;;) {
      gate();
      try {
        ({ inventory, c } = observe());
      } catch (error) {
        // Only after a written patch: draining/lagging reasons mean "not yet".
        if (
          Object.keys(written).length > 0 &&
          error instanceof Refusal &&
          DRAINING_REASONS.has(error.reason)
        ) {
          budget();
          wait(Math.min(POLL_MS, Math.max(1, deadline - clock())));
          continue;
        }
        throw error;
      }
      const settled =
        c.ok &&
        c.state !== 'ambiguous' &&
        c.quiescent &&
        (c.state === 'disabled' || c.state === 'absent') &&
        Object.entries(ROLES).every(([key, app]) => {
          const w = written[app];
          return (
            w === undefined ||
            (c.roles[key] !== null && c.roles[key].generation >= w)
          );
        });
      if (settled) {
        gate();
        return {
          ok: true,
          state: c.state,
          namespaceUid: c.namespaceUid,
          roles: c.roles,
        };
      }
      if (c.state === 'enabled' && Object.keys(written).length === 0)
        return fail('state-enabled');
      budget();
      wait(Math.min(POLL_MS, Math.max(1, deadline - clock())));
    }
  } catch (error) {
    return fail(error instanceof Refusal ? error.reason : 'barrier-fault');
  }
}

/* ------------------------------------------------------------------------ *
 * D08-SA-H01: physical namespace identity and Deployment-fenced scale.
 * Pure planning over an already-observed inventory plus one bounded
 * namespace read. No mutation here; the caller sends the returned patch
 * through its single cluster adapter.
 * ------------------------------------------------------------------------ */

/** Application Deployments a park may scale (never the optional roles). */
const SCALABLE_APPS = Object.freeze(new Set(ORDINARY_DEPLOYMENT_IDENTITIES));

/**
 * Validates one observed Namespace object against the owner. Throws Refusal.
 *
 * @param {Record<string, any>} owner
 * @param {unknown} ns
 */
function ownedNamespaceUid(owner, ns) {
  if (
    !isObject(ns) ||
    !isObject(ns.metadata) ||
    ns.metadata.name !== owner.namespace ||
    !UUID.test(String(ns.metadata.uid))
  ) {
    return refuse('namespace-invalid');
  }
  if (ns.metadata.deletionTimestamp !== undefined)
    return refuse('namespace-deleting');
  const nsLabels = ns.metadata.labels;
  if (nsLabels !== undefined && !isObject(nsLabels))
    return refuse('inventory-malformed');
  if (nsLabels?.['offscreen.dev/slot'] !== owner.slotId)
    return refuse('namespace-foreign');
  return /** @type {string} */ (ns.metadata.uid);
}

/**
 * Bounded read of only the owned Namespace identity. Never throws.
 * Returns `{ok:true,state:'absent'}`, `{ok:true,state:'present',uid}` or
 * `{ok:false,reason}`; every doubt (failed run, foreign, deleting, malformed)
 * is a refusal, never absence.
 *
 * @param {Record<string, any>} owner `{slotId,namespace}`
 * @param {{run: Function, timeoutMs?: number}} adapters
 */
export function observeD08NamespaceIdentity(
  owner,
  { run, timeoutMs = CALL_TIMEOUT_MS } = /** @type {any} */ ({}),
) {
  try {
    if (
      !isObject(owner) ||
      typeof owner.slotId !== 'string' ||
      typeof owner.namespace !== 'string' ||
      !DNS_LABEL.test(owner.namespace)
    )
      return refuse('owner-invalid');
    if (typeof run !== 'function') return refuse('run-missing');
    const t = Math.max(
      1,
      Math.min(
        CALL_TIMEOUT_MS,
        Number.isFinite(timeoutMs) ? timeoutMs : CALL_TIMEOUT_MS,
      ),
    );
    const text = stdoutOf(
      run(
        [
          '--context',
          KUBE_CONTEXT,
          REQUEST_TIMEOUT_ARG,
          'get',
          'namespace',
          owner.namespace,
          '--ignore-not-found',
          '-o',
          'json',
        ],
        { encoding: 'utf8', timeout: t, timeoutMs: t, maxBuffer: MAX_OUTPUT_BYTES },
      ),
    );
    if (text.trim() === '') return { ok: true, state: 'absent' };
    const ns = parseJson(text);
    if (!isObject(ns) || ns.kind !== 'Namespace') return refuse('run-malformed');
    return { ok: true, state: 'present', uid: ownedNamespaceUid(owner, ns) };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Refusal ? error.reason : 'namespace-read-fault',
    };
  }
}

/**
 * Plans the scale-to-zero of exactly one owned application Deployment from a
 * fresh complete inventory. The patch carries atomic server-side
 * preconditions on the Deployment's UID and resourceVersion (and the replica
 * count just observed), so a replacement or any concurrent change between this
 * observation and the mutation fails instead of scaling a different object.
 * A missing, duplicate, foreign, deleting or replaced resource refuses.
 *
 * Returns `{ok:true,namespaceUid,name,uid,resourceVersion,noop,patch}` or
 * `{ok:false,reason}`. `noop` is true when the Deployment is already at zero
 * (nothing to mutate, no unconditional write is ever issued).
 *
 * @param {Record<string, any>} owner `{slotId,namespace}`
 * @param {Record<string, any>} inventory from readD08Inventory
 * @param {string} role Deployment name
 * @param {string | null} expectedNamespaceUid bound identity (never adopted from a replacement)
 */
export function planOwnedDeploymentScale(
  owner,
  inventory,
  role,
  expectedNamespaceUid = null,
) {
  try {
    if (!SCALABLE_APPS.has(role)) return refuse('role-unknown');
    if (expectedNamespaceUid !== null && !UUID.test(String(expectedNamespaceUid)))
      return refuse('expected-invalid');
    if (!isObject(owner) || typeof owner.slotId !== 'string')
      return refuse('owner-invalid');
    if (!isObject(inventory)) return refuse('inventory-unknown');
    if (inventory.kind === 'absent') return refuse('namespace-missing');
    if (inventory.kind !== 'present') return refuse('inventory-unknown');
    const namespaceUid = ownedNamespaceUid(owner, inventory.namespace);
    if (expectedNamespaceUid !== null && expectedNamespaceUid !== namespaceUid)
      return refuse('namespace-uid-drift');
    if (!Array.isArray(inventory.items)) return refuse('inventory-incomplete');
    const named = inventory.items.filter(
      (/** @type {any} */ o) =>
        isObject(o) &&
        o.kind === 'Deployment' &&
        isObject(o.metadata) &&
        o.metadata.name === role,
    );
    if (named.length === 0) {
      return {
        ok: true,
        namespaceUid,
        name: role,
        uid: null,
        resourceVersion: null,
        noop: true,
        absent: true,
        patch: [],
      };
    }
    if (named.length !== 1) return refuse('deployment-ambiguous');
    const dep = metaOf(named[0], owner.namespace);
    if (!ownedLabels(dep, role, owner.slotId)) return refuse('deployment-foreign');
    if (dep.metadata.deletionTimestamp !== undefined)
      return refuse('deployment-deleting');
    const m = dep.metadata;
    if (typeof m.uid !== 'string' || !UUID.test(m.uid))
      return refuse('deployment-uid-invalid');
    if (typeof m.resourceVersion !== 'string' || m.resourceVersion === '')
      return refuse('deployment-version-invalid');
    const replicas = isObject(dep.spec) ? dep.spec.replicas : undefined;
    if (!isCount(replicas)) return refuse('deployment-replicas-invalid');
    const noop = replicas === 0;
    return {
      ok: true,
      namespaceUid,
      name: role,
      uid: m.uid,
      resourceVersion: m.resourceVersion,
      noop,
      patch: noop
        ? []
        : [
            { op: 'test', path: '/metadata/uid', value: m.uid },
            {
              op: 'test',
              path: '/metadata/resourceVersion',
              value: m.resourceVersion,
            },
            { op: 'test', path: '/spec/replicas', value: replicas },
            { op: 'replace', path: '/spec/replicas', value: 0 },
          ],
    };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.reason };
    return { ok: false, reason: 'scale-plan-fault' };
  }
}

/* ------------------------------------------------------------------------ *
 * Ordinary three-app park quiescence (read-only S2 for the full slot).
 * ------------------------------------------------------------------------ */

export const ORDINARY_PARK_BARRIER_BUDGET_MS = 120_000;

const ORDINARY_PARK_APPS = Object.freeze(
  new Set([
    ...ORDINARY_DEPLOYMENT_IDENTITIES,
    'agent-worker',
    'api-foundation',
  ]),
);
const ORDINARY_PARK_DRAINING = Object.freeze(
  new Set([
    'generation-unobserved',
    'role-generation-stale',
    'role-observed-nonzero',
    'replicaset-generation-stale',
    'replicaset-observed-nonzero',
    'replicaset-desired-nonzero',
    'role-desired-nonzero',
    'pod-residual',
  ]),
);

/**
 * Positive quiescence for an ordinary dev slot after scale-down: every present
 * owned Deployment at observed zero and no Pods remain (including terminating).
 *
 * @param {Record<string, any>} owner `{slotId,namespace}`
 * @param {Record<string, any>} inventory from readD08Inventory
 * @param {string | null} [expectedNamespaceUid]
 */
export function classifyOrdinarySlotParkQuiescence(
  owner,
  inventory,
  expectedNamespaceUid = null,
) {
  try {
  return classifyOrdinarySlotPark(owner, inventory, expectedNamespaceUid);
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.reason };
    return { ok: false, reason: 'ordinary-park-fault' };
  }
}

/**
 * @param {Record<string, any>} owner
 * @param {Record<string, any>} inventory
 * @param {string | null} expectedNamespaceUid
 */
function classifyOrdinarySlotPark(owner, inventory, expectedNamespaceUid) {
  if (
    !isObject(owner) ||
    typeof owner.slotId !== 'string' ||
    typeof owner.namespace !== 'string'
  ) {
    return refuse('owner-invalid');
  }
  const slotId = owner.slotId;
  const namespace = owner.namespace;
  if (expectedNamespaceUid !== null && !UUID.test(String(expectedNamespaceUid))) {
    return refuse('expected-invalid');
  }
  if (!isObject(inventory)) return refuse('inventory-unknown');
  if (inventory.kind === 'absent') {
    if (expectedNamespaceUid !== null) return refuse('expected-namespace-missing');
    return {
      ok: true,
      state: 'absent',
      quiescent: true,
      namespaceUid: null,
    };
  }
  if (inventory.kind !== 'present') return refuse('inventory-unknown');
  const ns = inventory.namespace;
  if (
    !isObject(ns) ||
    !isObject(ns.metadata) ||
    ns.metadata.name !== namespace ||
    !UUID.test(String(ns.metadata.uid))
  ) {
    return refuse('namespace-invalid');
  }
  if (ns.metadata.deletionTimestamp !== undefined)
    return refuse('namespace-deleting');
  const nsLabels = ns.metadata.labels;
  if (nsLabels !== undefined && !isObject(nsLabels))
    return refuse('inventory-malformed');
  if (nsLabels?.['offscreen.dev/slot'] !== undefined &&
      nsLabels['offscreen.dev/slot'] !== slotId) {
    return refuse('namespace-foreign');
  }
  const namespaceUid = /** @type {string} */ (ns.metadata.uid);
  if (expectedNamespaceUid !== null && expectedNamespaceUid !== namespaceUid) {
    return refuse('namespace-uid-drift');
  }
  if (!Array.isArray(inventory.items)) return refuse('inventory-incomplete');
  const objs = inventory.items.map((raw) => {
    const o = metaOf(raw, namespace);
    if (!KINDS.has(o.kind)) refuse('inventory-unexpected-kind');
    return o;
  });
  const ofKind = (/** @type {string} */ k) => objs.filter((o) => o.kind === k);
  let anyOwnedDeployment = false;

  for (const d of ofKind('Deployment')) {
    const name = d.metadata.name;
    const l = labelsOf(d);
  const slotLabel = l['offscreen.dev/slot'];
    if (slotLabel !== undefined && slotLabel !== slotId)
      return refuse('role-foreign');
    const ownerLabel = l['offscreen.dev/owner'];
    if (ownerLabel !== undefined && ownerLabel !== 'offscreen-dev')
      return refuse('role-foreign');
    const isOwnedSlot =
      slotLabel === slotId &&
      ownerLabel === 'offscreen-dev' &&
      l['offscreen.rpg/profile'] === 'dev-slot';
    if (!isOwnedSlot) {
      if (slotLabel === slotId || ownerLabel === 'offscreen-dev')
        return refuse('role-foreign');
      continue;
    }
    if (!ORDINARY_PARK_APPS.has(name)) return refuse('role-foreign');
    anyOwnedDeployment = true;
    if (d.metadata.deletionTimestamp !== undefined)
      return refuse('role-deleting');
    if (d.spec.replicas !== 0) return refuse('role-desired-nonzero');
    if (isObject(d.status)) {
      if (d.status.replicas !== undefined && d.status.replicas !== 0) {
        return refuse('role-observed-nonzero');
      }
      zeroCounts(d.status, DEPLOYMENT_COUNTS, 'role-observed-nonzero');
    }
  }

  for (const rs of ofKind('ReplicaSet')) {
    const l = labelsOf(rs);
    if (l['offscreen.dev/slot'] !== slotId) continue;
    if (l['offscreen.dev/owner'] !== 'offscreen-dev') continue;
    if (rs.spec?.replicas !== 0) return refuse('replicaset-desired-nonzero');
    if (isObject(rs.status)) {
      zeroCounts(rs.status, REPLICASET_COUNTS, 'replicaset-observed-nonzero');
    }
  }

  if (ofKind('Pod').length > 0) return refuse('pod-residual');

  for (const o of objs) {
    if (o.kind === 'Deployment' || o.kind === 'ReplicaSet' || o.kind === 'Pod')
      continue;
    const l = labelsOf(o);
    if (l['offscreen.dev/slot'] === slotId) {
      if (o.kind === 'Service') {
        const n = o.metadata.name;
        if (
          ![
            'game-web',
            'game-api',
            ...ORDINARY_DEPLOYMENT_IDENTITIES,
          ].includes(n) &&
          n !== 'agent-worker' &&
          n !== 'api-foundation'
        ) {
          return refuse('inventory-unexpected-kind');
        }
        continue;
      }
      if (hasD08Marker(o)) return refuse('reserved-marker-foreign');
    }
  }

  return {
    ok: true,
    state: anyOwnedDeployment ? 'disabled' : 'absent',
    quiescent: true,
    namespaceUid,
  };
}

/**
 * Bounded read-only park barrier for ordinary (no D08 metadata) slots.
 * @param {Record<string, any>} args
 */
export function ensureOrdinarySlotParkQuiescence(args) {
  /** @param {string} reason */
  const fail = (reason) => ({ ok: false, reason });
  try {
    const {
      owner,
      expectedNamespaceUid = null,
      clock,
      deadlineMs,
      observeWriterStopped,
      observeOwner,
      read,
      wait,
    } = args ?? {};
    if (
      typeof clock !== 'function' ||
      typeof read !== 'function' ||
      typeof wait !== 'function' ||
      typeof observeWriterStopped !== 'function' ||
      typeof observeOwner !== 'function' ||
      typeof deadlineMs !== 'number' ||
      !Number.isFinite(deadlineMs)
    ) {
      return fail('barrier-input-invalid');
    }
    const start = clock();
    if (typeof start !== 'number' || !Number.isFinite(start))
      return fail('barrier-input-invalid');
    const deadline = Math.min(deadlineMs, start + ORDINARY_PARK_BARRIER_BUDGET_MS);
    const budget = () => {
      const now = clock();
      if (typeof now !== 'number' || !Number.isFinite(now))
        return refuse('barrier-input-invalid');
      const left = deadline - now;
      if (!(left > 0)) return refuse('barrier-deadline');
      return Math.min(CALL_TIMEOUT_MS, left);
    };
    const gate = () => {
      if (observeWriterStopped() !== true) refuse('writer-not-stopped');
      if (observeOwner() !== true) refuse('owner-unverified');
    };
    const observe = () => {
      const inventory = read(owner, { timeoutMs: budget() });
      if (!isObject(inventory) || inventory.kind === 'unknown') {
        return refuse(inventory?.reason ?? 'inventory-unknown');
      }
      const c = classifyOrdinarySlotPark(
        owner,
        inventory,
        expectedNamespaceUid,
      );
      if (!c.ok) return refuse(c.reason);
      return { inventory, c };
    };

    for (;;) {
      gate();
      let observed;
      try {
        observed = observe();
      } catch (error) {
        if (
          error instanceof Refusal &&
          ORDINARY_PARK_DRAINING.has(error.reason)
        ) {
          try {
            budget();
          } catch (e) {
            return fail(e instanceof Refusal ? e.reason : 'barrier-deadline');
          }
          wait(Math.min(POLL_MS, Math.max(1, deadline - clock())));
          continue;
        }
        return fail(
          error instanceof Refusal ? error.reason : 'barrier-fault',
        );
      }
      if (observed.c.quiescent &&
          (observed.c.state === 'disabled' || observed.c.state === 'absent')) {
        gate();
        return {
          ok: true,
          state: observed.c.state,
          namespaceUid: observed.c.namespaceUid,
        };
      }
      try {
        budget();
      } catch (e) {
        return fail(e instanceof Refusal ? e.reason : 'barrier-deadline');
      }
      wait(Math.min(POLL_MS, Math.max(1, deadline - clock())));
    }
  } catch (error) {
    return fail(error instanceof Refusal ? error.reason : 'barrier-fault');
  }
}
