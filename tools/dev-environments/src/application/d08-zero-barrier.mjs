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

const ROLES = Object.freeze({ api: 'game-api', web: 'game-web' });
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
