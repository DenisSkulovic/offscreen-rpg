/**
 * NEXT-E1-18 T02 | exact route and endpoint observation gate (pure injected orchestration).
 *
 * Nothing here spawns a process or touches the network. Every cluster read goes through the
 * injected `run(command, args, options)` (runPlatformCommand-compatible: `{ ok, status, stdout, stderr }`)
 * and every data-plane request goes through the injected `probe(request)`
 * (`{ target: 'direct-api' | 'direct-web' | 'edge', method, path, headers }` ->
 * `{ status, headers }` with lower-case header names and single string values).
 * The module performs no write and has no status-only or fallback proof: a route that is merely
 * Accepted never authorizes a switch without the discriminating data-plane barrier.
 * The caller must already hold the shared release-edge lock (edge-route-lock.sh, FD 9).
 *
 * Exports (consumed by T03 tests and NEXT-E1-19/20):
 *   EDGE_CONTEXT, EDGE_NAMESPACE, EDGE_ROUTE_NAME, EDGE_MARKER_HEADER, EDGE_MARKER_VALUE,
 *   WEB_PROTOCOL_HEADER, WEB_PROTOCOL_VALUE, DEFAULT_PROBE_PATHS, edgeRefusal
 *   readKubectlJson(run, args)            -> { state: 'present'|'absent'|'unreadable', value, reason }
 *   observeEdgeState(run, expected)       -> read-only snapshot (never throws on unreadable; records it)
 *   evaluateEdgeState(snapshot, expected) -> string[] refusals (empty only when route/endpoint facts are exact)
 *   observeDataPlane(probe, probePaths)   -> raw probe results
 *   evaluateDataPlane(results)            -> string[] refusals
 *   admitEdgeBarrier({run, probe, expected}) -> { ok, refusals, snapshot, dataPlane }
 *   recheckEdgeBarrier(prior, {run, probe, expected}) -> same, plus identity drift refusals vs `prior.snapshot`
 *   assertEdgeBarrier(result)             -> throws edgeRefusal unless result.ok
 *
 * NEXT-E1-19 T01 (generation capture/compare, read-only; the ordered transaction is T02):
 *   observeWebObjects(run)                -> raw read-only web Deployment/Service/HPA/route/endpoint/pod observation
 *   captureWebGeneration({run, partition, inspectArtifact}) -> { ok, refusals, capture }
 *   compareWebGeneration(capture, partitionWeb) -> exact template/replicas/Service comparison
 *   planEdgeGeneration({partition, capture, compatibility}) -> staged ops (no warm web write before barrier)
 *   recheckWebCapture({run, capture}) / classifyWebProjection(capture, partitionWeb, observed)
 *   publicCaptureReceipt(capture)         -> hashes and safe refs only
 *
 * NEXT-E1-19 T02 (ordered transaction, restore, native adapter, `run-prepared` CLI):
 *   runPreparedEdgeTransition(input, deps) -> { status: 'ok'|'refused'|'restored'|'parked'|'stopped', ... }
 *   createReleaseEdgeDependencies(options) -> deps (injected run/probe/fs; only install.sh builds the real one)
 *   buildMutablePatch / servicePatchTarget / deploymentPatchTarget -> JSON Patch with uid/resourceVersion tests
 *
 * `expected` = {
 *   routeDocument,            // parsed game-edge-route.yaml HTTPRoute object
 *   gatewayName?, controllerName,   // intended parent Gateway (default lab-edge) and controller
 *   listenerName?,            // default 'web'
 *   apiService?: {name?, port?, selector},   // default game-api:3001, selector required
 *   admittedApiPods,          // [{ uid, name?, imageDigest }] from the admitted generation evidence
 *   allowedForeignRoutes?,    // [{namespace,name}] explicitly tolerated non-overlapping-by-owner routes
 *   routeIdentity?,           // { uid, generation } captured earlier; required for recheck
 *   probePaths?,
 * }
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmodSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { parse as parseYaml } from 'yaml';
import { inspectKindImageOnNode, matchesRuntimeImageDigest } from '../../images/distribution/kind-image-loader.mjs';
import { runPlatformCommand } from '../../platform/common/commands.mjs';
import { parseWorkloadDocuments } from '../../workloads/render.mjs';
import { createNativeEdgeProbe } from './edge-probe.mjs';
import { digestFromPodImageId } from './migration.mjs';
import {
  DEPLOYMENT_IMAGE_ID_ANNOTATION,
  collectAcceptedReleaseImageIds,
  verifyDeploymentRolloutExecution,
  parseLoaderReceiptMap,
  parseReleaseImageSelection,
  partitionPreparedEdgeDocuments,
  verifySelectedReleaseRollouts,
} from './rollout.mjs';

export const EDGE_CONTEXT = 'kind-offscreen-release';
export const EDGE_NAMESPACE = 'lab-edge';
export const EDGE_ROUTE_NAME = 'game-edge-routes';
export const EDGE_MARKER_HEADER = 'x-offscreen-edge-route';
export const EDGE_MARKER_VALUE = 'game-api-e1';
export const WEB_PROTOCOL_HEADER = 'x-offscreen-web-protocol';
export const WEB_PROTOCOL_VALUE = '1';
/** Pinned intended edge controller and class; never derived solely from the live GatewayClass. */
export const EDGE_CONTROLLER_NAME = 'traefik.io/gateway-controller';
export const EDGE_GATEWAY_CLASS = 'lab-traefik';
/** Web serving controls (public sign-in, readiness, unauthenticated private entry). */
export const WEB_SERVING_PATHS = Object.freeze({ signIn: '/sign-in', ready: '/healthz/ready', privateEntry: '/stories' });
const REDIRECT_STATUSES = new Set([302, 303, 307, 308]);
const GATEWAY_GROUP = 'gateway.networking.k8s.io';

export const DEFAULT_PROBE_PATHS = Object.freeze({
  terminal: '/api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent',
  v1: '/api/web/v1/me',
  unknown: '/api/edge-barrier-unknown',
  nearTerminal: '/api/terminal-authx',
  nearV1: '/api/web/v1x',
});

/** @param {string} message */
export function edgeRefusal(message) {
  return Object.assign(new Error(message), { edgeRefusal: true });
}

/**
 * Explicit absence (successful empty) vs unreadable (nonzero/malformed) vs present.
 * @param {Function} run
 * @param {string[]} args kubectl args after the context
 */
export function readKubectlJson(run, args) {
  let result;
  try {
    result = run('kubectl', ['--context', EDGE_CONTEXT, ...args, '-o', 'json']);
  } catch (error) {
    return { state: 'unreadable', value: null, reason: `runner threw: ${error?.message ?? error}` };
  }
  if (!result || result.ok !== true || result.status !== 0) {
    return { state: 'unreadable', value: null, reason: `kubectl ${args.join(' ')} failed` };
  }
  const text = typeof result.stdout === 'string' ? result.stdout : '';
  if (text.trim() === '') {
    return { state: 'absent', value: null, reason: '' };
  }
  try {
    const value = JSON.parse(text);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return { state: 'unreadable', value: null, reason: 'non-object JSON' };
    }
    return { state: 'present', value, reason: '' };
  } catch {
    return { state: 'unreadable', value: null, reason: 'malformed JSON' };
  }
}

/** @param {any} list */
function listItems(list) {
  return Array.isArray(list?.items) ? list.items : null;
}

const keysOutside = (object, allowed) =>
  Object.keys(object ?? {}).filter((k) => !allowed.includes(k)).sort();

/**
 * Semantic projection of an HTTPRoute: Gateway API defaults are applied (kind, group, weight, path type/value),
 * so a defaulted-explicit field equals its omitted form; any unexpected traffic-affecting field is carried in
 * `extra` and therefore differs from the intended document.
 */
function projectRoute(route) {
  const spec = route?.spec ?? {};
  const ns = route?.metadata?.namespace;
  const parents = (spec.parentRefs ?? []).map((p) => ({
    group: p.group ?? GATEWAY_GROUP,
    kind: p.kind ?? 'Gateway',
    name: p.name,
    namespace: p.namespace ?? ns,
    sectionName: p.sectionName ?? null,
    port: p.port ?? null,
    extra: keysOutside(p, ['group', 'kind', 'name', 'namespace', 'sectionName', 'port']),
  }));
  const rules = (spec.rules ?? []).map((rule) => ({
    extra: keysOutside(rule, ['matches', 'filters', 'backendRefs']),
    matches: (rule.matches ?? []).map((m) => ({
      type: m.path?.type ?? 'PathPrefix',
      value: m.path?.value ?? '/',
      extra: [...keysOutside(m, ['path']), ...keysOutside(m.path, ['type', 'value']).map((k) => `path.${k}`)],
    })),
    filters: rule.filters ?? [],
    backends: (rule.backendRefs ?? []).map((b) => ({
      group: b.group ?? '',
      kind: b.kind ?? 'Service',
      name: b.name,
      port: b.port,
      namespace: b.namespace ?? ns,
      weight: b.weight ?? 1,
      filters: b.filters ?? [],
      extra: keysOutside(b, ['group', 'kind', 'name', 'port', 'namespace', 'weight', 'filters']),
    })),
  }));
  return { extra: keysOutside(spec, ['hostnames', 'parentRefs', 'rules']), hostnames: spec.hostnames ?? [], parents, rules };
}

function pathsOverlap(a, b) {
  const norm = (v) => (v.endsWith('/') && v.length > 1 ? v.slice(0, -1) : v);
  const x = norm(a);
  const y = norm(b);
  const within = (p, q) => q === '/' || p === q || p.startsWith(`${q}/`);
  return within(x, y) || within(y, x);
}

function attachesToGateway(route, gatewayName, listener) {
  const ns = route?.metadata?.namespace;
  return (route?.spec?.parentRefs ?? []).some(
    (p) =>
      p.name === gatewayName &&
      (p.namespace ?? ns) === EDGE_NAMESPACE &&
      (p.sectionName === undefined || p.sectionName === null || p.sectionName === listener),
  );
}

const isOwnedRouteMeta = (route) =>
  route?.metadata?.labels?.['offscreen.rpg/lab'] === 'disposable' &&
  (route?.metadata?.ownerReferences ?? []).length === 0;

/** Refusals for attached routes (other than `live`) that overlap the intended paths, or are unattributable. */
function foreignRouteRefusals({ routes, live, want, gatewayName, listener, allowed = [] }) {
  const refusals = [];
  for (const other of routes) {
    if (other === live) continue;
    if (other === null || typeof other !== 'object' || typeof other.metadata?.name !== 'string' || typeof other.metadata?.namespace !== 'string') {
      refusals.push('HTTPRoute list contains an unidentifiable route');
      continue;
    }
    const id = `${other.metadata.namespace}/${other.metadata.name}`;
    if (!attachesToGateway(other, gatewayName, listener)) continue;
    if (allowed.some((a) => a.namespace === other.metadata.namespace && a.name === other.metadata.name)) continue;
    const otherPaths = (other.spec?.rules ?? []).flatMap((r) => (r.matches ?? []).map((m) => m.path?.value ?? '/'));
    const mine = want.rules.flatMap((r) => r.matches.map((m) => m.value));
    if (otherPaths.length === 0 || otherPaths.some((p) => mine.some((q) => pathsOverlap(p, q)))) {
      refusals.push(`foreign route ${id} overlaps attached listener`);
    }
  }
  return refusals;
}

/** The intended route document itself must be the fixed game route (no caller-supplied identity or backend). */
function routeDocumentRefusals(doc) {
  const out = [];
  if (doc?.kind !== 'HTTPRoute' || doc?.apiVersion !== `${GATEWAY_GROUP}/v1`) out.push('route document is not a gateway.networking.k8s.io/v1 HTTPRoute');
  if (doc?.metadata?.name !== EDGE_ROUTE_NAME || doc?.metadata?.namespace !== EDGE_NAMESPACE) out.push('route document identity is not lab-edge/game-edge-routes');
  const parents = doc?.spec?.parentRefs ?? [];
  if (parents.length !== 1 || parents[0]?.name !== 'lab-edge' || (parents[0]?.namespace ?? EDGE_NAMESPACE) !== EDGE_NAMESPACE || parents[0]?.sectionName !== 'web') {
    out.push('route document must attach only to Gateway lab-edge listener web');
  }
  const allowedBackends = new Set(['game-api:3001', 'game-web:3000']);
  for (const rule of doc?.spec?.rules ?? []) {
    for (const b of rule.backendRefs ?? []) {
      if (!allowedBackends.has(`${b.name}:${b.port}`) || (b.kind ?? 'Service') !== 'Service' || (b.namespace ?? EDGE_NAMESPACE) !== EDGE_NAMESPACE) {
        out.push(`route document backend ${b.name}:${b.port} is not an allowed edge Service`);
      }
    }
  }
  return out;
}

/**
 * Pre-effect validation (caller holds the lock; read-only): every attached route identity, existing same-name
 * ownership, the intended route document, the pinned GatewayClass/controller and the existing web listener.
 * An absent/unreadable/malformed list is never an authoritative empty inventory. Nothing is applied before this.
 * @returns {string[]} refusals
 */
export function preflightEdgeRoute({ run, routeDocument, gatewayName = 'lab-edge', listenerName = 'web', allowedForeignRoutes = [] }) {
  const docRefusals = routeDocumentRefusals(routeDocument);
  const refusals = [...docRefusals];
  const routes = readKubectlJson(run, ['get', 'httproutes.gateway.networking.k8s.io', '-A']);
  const gateway = readKubectlJson(run, ['-n', EDGE_NAMESPACE, 'get', 'gateways.gateway.networking.k8s.io', gatewayName, '--ignore-not-found']);
  const klass = readKubectlJson(run, ['get', 'gatewayclasses.gateway.networking.k8s.io', EDGE_GATEWAY_CLASS, '--ignore-not-found']);
  for (const [key, obs] of Object.entries({ routes, gateway, gatewayClass: klass })) {
    if (obs.state === 'unreadable') refusals.push(`${key} unreadable before any effect: ${obs.reason}`);
  }
  if (routes.state === 'absent') refusals.push('HTTPRoute list is not authoritative (empty response)');
  if (gateway.state === 'absent') refusals.push(`Gateway ${gatewayName} absent`);
  if (klass.state === 'absent') refusals.push(`GatewayClass ${EDGE_GATEWAY_CLASS} absent`);
  if (klass.state === 'present' && klass.value.spec?.controllerName !== EDGE_CONTROLLER_NAME) {
    refusals.push('GatewayClass controller is not the pinned controller');
  }
  if (gateway.state === 'present') {
    if (gateway.value.spec?.gatewayClassName !== EDGE_GATEWAY_CLASS) refusals.push(`Gateway is not of class ${EDGE_GATEWAY_CLASS}`);
    if (!(gateway.value.spec?.listeners ?? []).some((l) => l.name === listenerName)) refusals.push(`listener ${listenerName} absent`);
  }
  if (routes.state === 'present') {
    const items = listItems(routes.value);
    if (!items) {
      refusals.push('HTTPRoute list malformed (no items array)');
    } else {
      const same = items.filter((r) => r?.metadata?.name === EDGE_ROUTE_NAME && r?.metadata?.namespace === EDGE_NAMESPACE);
      if (same.length > 1) refusals.push('multiple same-name HTTPRoute objects');
      for (const route of same) {
        if (!isOwnedRouteMeta(route)) refusals.push(`existing HTTPRoute ${EDGE_NAMESPACE}/${EDGE_ROUTE_NAME} is not owned by the release edge`);
      }
      if (docRefusals.length === 0) {
        refusals.push(...foreignRouteRefusals({
          routes: items, live: same[0] ?? null, want: projectRoute(routeDocument), gatewayName, listener: listenerName, allowed: allowedForeignRoutes,
        }));
      }
    }
  }
  return refusals;
}

/**
 * Read-only observation. Unreadable pieces are recorded, never treated as absent.
 * @param {Function} run
 * @param {object} expected
 */
export function observeEdgeState(run, expected) {
  const apiName = expected.apiService?.name ?? 'game-api';
  const gatewayName = expected.gatewayName ?? 'lab-edge';
  const selector = expected.apiService?.selector ?? {};
  const selectorArg = Object.entries(selector)
    .map(([k, v]) => `${k}=${v}`)
    .join(',');
  return {
    routes: readKubectlJson(run, ['get', 'httproutes.gateway.networking.k8s.io', '-A']),
    gateway: readKubectlJson(run, [
      '-n',
      EDGE_NAMESPACE,
      'get',
      'gateways.gateway.networking.k8s.io',
      gatewayName,
      '--ignore-not-found',
    ]),
    gatewayClass: readKubectlJson(run, [
      'get',
      'gatewayclasses.gateway.networking.k8s.io',
      EDGE_GATEWAY_CLASS,
      '--ignore-not-found',
    ]),
    service: readKubectlJson(run, ['-n', EDGE_NAMESPACE, 'get', 'service', apiName, '--ignore-not-found']),
    slices: readKubectlJson(run, [
      '-n',
      EDGE_NAMESPACE,
      'get',
      'endpointslices.discovery.k8s.io',
      '-l',
      `kubernetes.io/service-name=${apiName}`,
    ]),
    pods: readKubectlJson(run, ['-n', EDGE_NAMESPACE, 'get', 'pods', ...(selectorArg ? ['-l', selectorArg] : [])]),
  };
}

/**
 * Pure predicate over a snapshot. Returns refusals; empty means exact.
 * @param {ReturnType<typeof observeEdgeState>} snapshot
 * @param {object} expected
 */
export function evaluateEdgeState(snapshot, expected) {
  const refusals = [];
  const gatewayName = expected.gatewayName ?? 'lab-edge';
  const listener = expected.listenerName ?? 'web';
  const apiName = expected.apiService?.name ?? 'game-api';
  const apiPort = expected.apiService?.port ?? 3001;
  const selector = expected.apiService?.selector;
  const controller = expected.controllerName;
  if (!controller) refusals.push('expected controllerName missing');
  else if (controller !== EDGE_CONTROLLER_NAME) refusals.push('expected controllerName is not the pinned edge controller');
  if (!selector || Object.keys(selector).length === 0) refusals.push('expected API selector missing');
  if (!Array.isArray(expected.admittedApiPods) || expected.admittedApiPods.length === 0) {
    refusals.push('admitted API pod evidence missing');
  }
  for (const [key, obs] of Object.entries(snapshot)) {
    if (obs.state === 'unreadable') refusals.push(`${key} unreadable: ${obs.reason}`);
  }
  if (snapshot.routes.state === 'absent') refusals.push('HTTPRoute list absent');
  if (snapshot.gateway.state === 'absent') refusals.push(`Gateway ${gatewayName} absent`);
  if (snapshot.gatewayClass.state === 'absent') refusals.push(`GatewayClass ${EDGE_GATEWAY_CLASS} absent`);
  if (snapshot.service.state === 'absent') refusals.push(`Service ${apiName} absent`);
  if (refusals.length > 0) return refusals;

  // Route identity, exact spec, no foreign overlap.
  const routes = listItems(snapshot.routes.value);
  if (!routes) return ['HTTPRoute list malformed'];
  const live = routes.find(
    (r) => r?.metadata?.name === EDGE_ROUTE_NAME && r?.metadata?.namespace === EDGE_NAMESPACE,
  );
  if (!live) return [`HTTPRoute ${EDGE_NAMESPACE}/${EDGE_ROUTE_NAME} absent`];
  const want = projectRoute(expected.routeDocument);
  const have = projectRoute(live);
  if (!isDeepStrictEqual(have, want)) refusals.push('live route spec differs from expected route document');
  if (expected.routeIdentity) {
    if (live.metadata.uid !== expected.routeIdentity.uid) refusals.push('route UID changed');
    if (live.metadata.generation !== expected.routeIdentity.generation) refusals.push('route generation changed');
  }
  if (!isOwnedRouteMeta(live)) refusals.push('live route ownership differs from the release edge');
  refusals.push(...foreignRouteRefusals({
    routes, live, want, gatewayName, listener, allowed: expected.allowedForeignRoutes ?? [],
  }));

  // Pinned class/controller, existing listener, programmed state at the current generation.
  const gw = snapshot.gateway.value;
  const klass = snapshot.gatewayClass.value;
  if (gw.spec?.gatewayClassName !== EDGE_GATEWAY_CLASS) refusals.push(`Gateway is not of class ${EDGE_GATEWAY_CLASS}`);
  if (klass.spec?.controllerName !== EDGE_CONTROLLER_NAME) refusals.push('GatewayClass controller is not the pinned controller');
  const classAccepted = (klass.status?.conditions ?? []).find((c) => c.type === 'Accepted');
  if (!classAccepted || classAccepted.status !== 'True' || classAccepted.observedGeneration !== klass.metadata?.generation) {
    refusals.push('GatewayClass not currently Accepted');
  }
  if (!(gw.spec?.listeners ?? []).some((l) => l.name === listener)) refusals.push(`listener ${listener} absent`);
  const gwProgrammed = (gw.status?.conditions ?? []).find((c) => c.type === 'Programmed');
  if (!gwProgrammed || gwProgrammed.status !== 'True' || gwProgrammed.observedGeneration !== gw.metadata?.generation) {
    refusals.push('Gateway not currently Programmed');
  }
  const ls = (gw.status?.listeners ?? []).find((l) => l.name === listener);
  const lsProgrammed = (ls?.conditions ?? []).find((c) => c.type === 'Programmed');
  if (!ls || !lsProgrammed || lsProgrammed.status !== 'True' || lsProgrammed.observedGeneration !== gw.metadata?.generation) {
    refusals.push('listener not currently Programmed');
  }

  // Route parent status from the intended controller, current generation.
  const parent = (live.status?.parents ?? []).find(
    (p) =>
      p.parentRef?.name === gatewayName &&
      (p.parentRef?.namespace ?? EDGE_NAMESPACE) === EDGE_NAMESPACE &&
      (p.parentRef?.sectionName ?? listener) === listener,
  );
  if (!parent) {
    refusals.push('route parent status absent');
  } else {
    if (parent.controllerName !== EDGE_CONTROLLER_NAME || parent.controllerName !== controller) refusals.push('route parent controller is not the intended controller');
    for (const type of ['Accepted', 'ResolvedRefs']) {
      const c = (parent.conditions ?? []).find((x) => x.type === type);
      if (!c || c.status !== 'True') refusals.push(`route ${type} not True`);
      else if (c.observedGeneration !== live.metadata.generation) refusals.push(`route ${type} stale generation`);
    }
  }

  // Backend Service selector+port, ready EndpointSlice UIDs joined to admitted API pods and images.
  const svc = snapshot.service.value;
  if (!isDeepStrictEqual(svc.spec?.selector ?? null, selector)) refusals.push('API Service selector differs');
  if (!(svc.spec?.ports ?? []).some((p) => p.port === apiPort)) refusals.push(`API Service lacks port ${apiPort}`);
  const slices = listItems(snapshot.slices.value);
  const pods = listItems(snapshot.pods.value);
  if (!slices || !pods) return [...refusals, 'EndpointSlice or Pod list malformed'];
  const admitted = new Map((expected.admittedApiPods ?? []).map((p) => [p.uid, p]));
  const livePods = new Map(pods.map((p) => [p?.metadata?.uid, p]));
  const readyUids = [];
  for (const slice of slices) {
    const sliceOwned = slice?.metadata?.labels?.['kubernetes.io/service-name'] === apiName;
    if (!sliceOwned) refusals.push('EndpointSlice not owned by API Service');
    if (!(slice.ports ?? []).some((p) => p.port === apiPort)) refusals.push('EndpointSlice port differs');
    for (const ep of slice.endpoints ?? []) {
      if (ep.conditions?.ready !== true) continue;
      const ref = ep.targetRef;
      if (ref?.kind !== 'Pod' || !ref.uid) {
        refusals.push('ready endpoint without Pod targetRef');
        continue;
      }
      readyUids.push(ref.uid);
      const adm = admitted.get(ref.uid);
      if (!adm) {
        refusals.push(`ready endpoint pod ${ref.uid} not an admitted API pod`);
        continue;
      }
      const pod = livePods.get(ref.uid);
      if (!pod) {
        refusals.push(`ready endpoint pod ${ref.uid} not readable`);
        continue;
      }
      if (typeof pod.metadata?.deletionTimestamp === 'string') refusals.push(`pod ${ref.uid} is terminating`);
      // Only the named main container is evidence; a sidecar carrying the digest is not proof.
      if (typeof adm.containerName !== 'string' || adm.containerName === '') {
        refusals.push(`admitted API pod ${ref.uid} has no main container name`);
        continue;
      }
      const main = (pod.status?.containerStatuses ?? []).find((c) => c.name === adm.containerName);
      let matches = false;
      if (main && typeof adm.imageDigest === 'string' && adm.imageDigest !== '') {
        try {
          matches = typeof expected.imageMatches === 'function'
            ? expected.imageMatches({ imageID: main.imageID ?? '', digest: adm.imageDigest, node: pod.spec?.nodeName, receipt: expected.apiReceipt }) === true
            : digestFromPodImageId(main.imageID ?? '') === adm.imageDigest;
        } catch { matches = false; }
      }
      if (!matches) refusals.push(`pod ${ref.uid} image differs from admitted digest`);
    }
  }
  if (readyUids.length === 0) refusals.push('no ready API endpoint');
  return refusals;
}

const lower = (headers) =>
  Object.fromEntries(Object.entries(headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));

/**
 * @param {Function} probe
 * @param {Record<string,string>} [paths]
 * @param {{ webControl?: 'legacy'|'release-edge'|'not-applicable', webServing?: 'edge-sign-in'|'full'|null }} [options]
 *   `not-applicable` (verified web absence, proven by the caller from observations) skips ONLY the direct-web
 *   probes; a probe failure is never converted into absence.
 */
export function observeDataPlane(probe, paths = DEFAULT_PROBE_PATHS, { webControl = 'legacy', webServing = null } = {}) {
  const spoof = { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE, [WEB_PROTOCOL_HEADER]: WEB_PROTOCOL_VALUE };
  const go = (target, path, headers = {}) => {
    try {
      const r = probe({ target, method: 'GET', path, headers });
      return { status: r?.status ?? null, headers: lower(r?.headers), error: null };
    } catch (error) {
      return { status: null, headers: {}, error: String(error?.message ?? error) };
    }
  };
  const skipped = { skipped: true, status: null, headers: {}, error: null };
  const web = (path, headers) => (webControl === 'not-applicable' ? skipped : go('direct-web', path, headers));
  const out = {
    paths,
    directApiTerminal: go('direct-api', paths.terminal),
    directWebTerminal: web(paths.terminal, spoof),
    edgeTerminal: go('edge', paths.terminal),
    directApiV1: go('direct-api', paths.v1),
    directWebV1: web(paths.v1, spoof),
    edgeV1: go('edge', paths.v1),
    edgeUnknown: go('edge', paths.unknown, spoof),
    edgeNearTerminal: go('edge', paths.nearTerminal, spoof),
    edgeNearV1: go('edge', paths.nearV1, spoof),
  };
  if (webServing) out.edgeSignIn = go('edge', WEB_SERVING_PATHS.signIn);
  if (webServing === 'full') {
    out.directWebReady = web(WEB_SERVING_PATHS.ready);
    out.edgePrivateEntry = go('edge', WEB_SERVING_PATHS.privateEntry);
  }
  return out;
}

const markerOk = (r) => r.headers[EDGE_MARKER_HEADER] === EDGE_MARKER_VALUE;
const markerAbsent = (r) => !(EDGE_MARKER_HEADER in r.headers);
const protocolOk = (r) => r.headers[WEB_PROTOCOL_HEADER] === WEB_PROTOCOL_VALUE;

/** @param {ReturnType<typeof observeDataPlane>} d */
export function evaluateDataPlane(d, { webControl = 'legacy' } = {}) {
  const refusals = [];
  for (const [key, r] of Object.entries(d)) {
    if (key === 'paths' || r.skipped === true) continue;
    if (r.error || typeof r.status !== 'number') refusals.push(`${key} probe failed`);
  }
  if (refusals.length > 0) return refusals;
  const notApplicable = webControl === 'not-applicable';
  if (notApplicable && (!d.directWebTerminal.skipped || !d.directWebV1.skipped)) {
    return ['direct-web control marked not applicable but was probed'];
  }
  if (!notApplicable && (d.directWebTerminal.skipped || d.directWebV1.skipped)) {
    return ['direct-web control skipped without verified absence'];
  }
  // Terminal consent: direct API 401, edge 401 + marker, old web carries no marker (even with spoofed request header).
  if (d.directApiTerminal.status !== 401) refusals.push('direct API terminal status is not 401');
  if (!markerAbsent(d.directApiTerminal)) refusals.push('direct API terminal already carries marker');
  if (d.edgeTerminal.status !== 401) refusals.push('edge terminal status is not 401');
  if (!markerOk(d.edgeTerminal)) refusals.push('edge terminal lacks exact marker');
  if (d.edgeTerminal.status !== d.directApiTerminal.status) refusals.push('edge terminal status differs from direct API');
  if (!notApplicable && !markerAbsent(d.directWebTerminal)) refusals.push('old web terminal carries marker');
  if (webControl === 'release-edge') {
    // A selected release-edge web answers direct API controls 404 with neither header (no upstream forwarding).
    for (const key of ['directWebTerminal', 'directWebV1']) {
      if (d[key].status !== 404 || !markerAbsent(d[key]) || (WEB_PROTOCOL_HEADER in d[key].headers)) refusals.push(`release-edge web ${key} is not a 404 without marker or protocol`);
    }
  }
  // v1: protocol header only the API emits, plus marker only through the edge route.
  if (d.directApiV1.status !== 401 || !protocolOk(d.directApiV1)) refusals.push('direct API v1 is not 401 with protocol');
  if (!markerAbsent(d.directApiV1)) refusals.push('direct API v1 already carries marker');
  if (d.edgeV1.status !== 401) refusals.push('edge v1 status is not 401');
  if (!markerOk(d.edgeV1)) refusals.push('edge v1 lacks exact marker');
  if (!protocolOk(d.edgeV1)) refusals.push('edge v1 lacks protocol (not served by intended workload)');
  // A legacy web may legitimately proxy v1 to the API and carry its protocol header; it never carries the route marker.
  if (!notApplicable && !markerAbsent(d.directWebV1)) refusals.push('old web v1 carries marker');
  // Unknown and near-prefix paths never carry the marker, spoofed request header notwithstanding.
  for (const key of ['edgeUnknown', 'edgeNearTerminal', 'edgeNearV1']) {
    if (!markerAbsent(d[key])) refusals.push(`${key} carries marker`);
  }
  // Actual web serving: public sign-in, readiness, and unauthenticated private entry (redirect, never content).
  if (d.edgeSignIn) {
    if (d.edgeSignIn.status !== 200) refusals.push('public /sign-in is not served (status is not 200)');
    if (!markerAbsent(d.edgeSignIn)) refusals.push('public /sign-in carries the API edge marker');
  }
  if (d.directWebReady && d.directWebReady.status !== 200) refusals.push('web /healthz/ready is not 200');
  if (d.edgePrivateEntry) {
    if (!REDIRECT_STATUSES.has(d.edgePrivateEntry.status)) refusals.push('unauthenticated private entry is not a redirect');
    if (!markerAbsent(d.edgePrivateEntry)) refusals.push('unauthenticated private entry carries the API edge marker');
  }
  return refusals;
}

const CONVERGENT_REFUSAL = /not True|stale generation|parent status absent|not currently (Programmed|Accepted)/;

function probePathRefusals(paths) {
  return paths === undefined || isDeepStrictEqual(paths, DEFAULT_PROBE_PATHS)
    ? []
    : ['probe paths differ from the fixed barrier paths'];
}

function admitOnce({ run, probe, expected, probeWhenStateRefused = true }) {
  const snapshot = observeEdgeState(run, expected);
  const refusals = evaluateEdgeState(snapshot, expected);
  refusals.push(...probePathRefusals(expected.probePaths));
  let dataPlane = null;
  const stateRefused = refusals.length > 0;
  if (typeof probe !== 'function') {
    refusals.push('data-plane probe provider missing');
  } else if (probeWhenStateRefused || !stateRefused) {
    const control = { webControl: expected.webControl ?? 'legacy', webServing: expected.webServing ?? null };
    dataPlane = observeDataPlane(probe, DEFAULT_PROBE_PATHS, control);
    refusals.push(...evaluateDataPlane(dataPlane, { webControl: control.webControl }));
  }
  return { ok: refusals.length === 0, refusals, snapshot, dataPlane, stateRefused };
}

/**
 * Full gate: route/endpoint facts AND data-plane barrier. Any failure refuses; no status-only success.
 * With `convergence = { now, sleep, timeoutMs, intervalMs?, maxAttempts? }` the gate allows bounded controller
 * convergence: every attempt is a fresh observation (never a cached status), only status/propagation refusals
 * retry, and an absolute deadline and attempt cap end the loop with the last fresh refusals.
 * @param {{run: Function, probe: Function, expected: object, convergence?: object|null}} input
 */
export function admitEdgeBarrier({ run, probe, expected, convergence = null }) {
  if (!convergence) {
    const { stateRefused, ...result } = admitOnce({ run, probe, expected });
    return result;
  }
  const now = convergence.now ?? Date.now;
  const deadline = now() + (convergence.timeoutMs ?? 60_000);
  const maxAttempts = convergence.maxAttempts ?? 60;
  let last;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    last = admitOnce({ run, probe, expected, probeWhenStateRefused: false });
    if (last.ok) break;
    const retriable = last.stateRefused
      ? last.refusals.every((r) => CONVERGENT_REFUSAL.test(r))
      : true;
    if (!retriable || now() >= deadline || attempt === maxAttempts) break;
    convergence.sleep(convergence.intervalMs ?? 2_000);
  }
  const { stateRefused, ...result } = last;
  return result;
}

function identityOf(snapshot) {
  const live = listItems(snapshot.routes.value)?.find(
    (r) => r?.metadata?.name === EDGE_ROUTE_NAME && r?.metadata?.namespace === EDGE_NAMESPACE,
  );
  const readyPods = (listItems(snapshot.slices.value) ?? [])
    .flatMap((s) => s.endpoints ?? [])
    .filter((e) => e.conditions?.ready === true)
    .map((e) => e.targetRef?.uid)
    .sort();
  return {
    uid: live?.metadata?.uid ?? null,
    generation: live?.metadata?.generation ?? null,
    serviceUid: snapshot.service.value?.metadata?.uid ?? null,
    readyPods,
  };
}

/**
 * Recheck immediately before the switch. Pins the prior route UID/generation and endpoint identity;
 * benign status-only resourceVersion changes are tolerated, identity drift is not.
 * @param {{ok: boolean, snapshot: object}} prior accepted result of admitEdgeBarrier
 * @param {{run: Function, probe: Function, expected: object}} input
 */
export function recheckEdgeBarrier(prior, input) {
  if (!prior?.ok || !prior.snapshot) {
    return { ok: false, refusals: ['no accepted prior barrier to recheck'], snapshot: null, dataPlane: null };
  }
  const before = identityOf(prior.snapshot);
  const expected = { ...input.expected, routeIdentity: { uid: before.uid, generation: before.generation } };
  const result = admitEdgeBarrier({ ...input, expected });
  if (result.snapshot && result.refusals.length === 0) {
    const after = identityOf(result.snapshot);
    if (!isDeepStrictEqual(before, after)) result.refusals.push('route or endpoint identity drifted since barrier');
  }
  result.ok = result.refusals.length === 0;
  return result;
}

/** @param {{ok: boolean, refusals: string[]}} result */
export function assertEdgeBarrier(result) {
  if (!result?.ok) {
    throw edgeRefusal(`edge barrier refused: ${(result?.refusals ?? ['no result']).join('; ')}`);
  }
}


// ---------------------------------------------------------------------------------------------
// NEXT-E1-19 T01 | complete generation capture and comparison (read-only, injected `run`).
// ---------------------------------------------------------------------------------------------

export const WEB_NAME = 'game-web';
export const CAPTURE_SCHEMA = 'next-e1-19.web-capture.v1';
const SERVICE_SPEC_KEYS = new Set([
  'type', 'selector', 'ports', 'clusterIP', 'clusterIPs', 'ipFamilies', 'ipFamilyPolicy',
  'internalTrafficPolicy', 'sessionAffinity',
]);
// Fields the API server fills in; tolerated as extra on the OBSERVED side only. Anything else
// extra on the observed side counts as a difference (a false "changed" is safe, a false "same" is not).
const SERVER_DEFAULT_KEYS = new Set([
  'terminationMessagePath', 'terminationMessagePolicy', 'imagePullPolicy', 'dnsPolicy', 'restartPolicy',
  'schedulerName', 'terminationGracePeriodSeconds', 'protocol', 'apiVersion', 'defaultMode',
  'enableServiceLinks', 'creationTimestamp', 'securityContext',
]);
const CREDENTIAL_NAME = /(SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|API_?KEY|SIGNING)/i;
const DIGEST_IN_IMAGE_ID = /sha256:[0-9a-f]{64}/;

const clone = (v) => (v === undefined ? undefined : structuredClone(v));

/** Canonical (key-sorted) JSON hash for public receipts. */
function canonicalHash(value) {
  const canon = (v) =>
    Array.isArray(v)
      ? v.map(canon)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]))
        : v;
  return `sha256:${createHash('sha256').update(JSON.stringify(canon(value))).digest('hex')}`;
}

/**
 * Differences where `want` (intended) is not covered by `have` (observed); observed-only keys
 * outside SERVER_DEFAULT_KEYS are differences too.
 * @returns {string[]} difference paths, empty when equal modulo server defaults
 */
function coverDifferences(want, have, path = '') {
  if (want === null || typeof want !== 'object') {
    return want === have ? [] : [path || '/'];
  }
  if (Array.isArray(want)) {
    if (!Array.isArray(have) || have.length !== want.length) return [path || '/'];
    return want.flatMap((item, i) => coverDifferences(item, have[i], `${path}/${i}`));
  }
  if (have === null || typeof have !== 'object' || Array.isArray(have)) return [path || '/'];
  const out = [];
  for (const key of Object.keys(want)) {
    out.push(...coverDifferences(want[key], have[key], `${path}/${key}`));
  }
  for (const key of Object.keys(have)) {
    if (key in want) continue;
    const value = have[key];
    const emptyDefault =
      value === null || (typeof value === 'object' && Object.keys(value).length === 0);
    if (SERVER_DEFAULT_KEYS.has(key) && (key !== 'securityContext' || emptyDefault)) continue;
    out.push(`${path}/${key}`);
  }
  return out;
}

/** Read-only observation of everything G1 captures. Unreadable is recorded, never absent. */
export function observeWebObjects(run) {
  const ns = ['-n', EDGE_NAMESPACE];
  return {
    deployment: readKubectlJson(run, [...ns, 'get', 'deployment', WEB_NAME, '--ignore-not-found']),
    service: readKubectlJson(run, [...ns, 'get', 'service', WEB_NAME, '--ignore-not-found']),
    hpas: readKubectlJson(run, [...ns, 'get', 'horizontalpodautoscalers.autoscaling']),
    route: readKubectlJson(run, [
      ...ns, 'get', 'httproutes.gateway.networking.k8s.io', EDGE_ROUTE_NAME, '--ignore-not-found',
    ]),
    slices: readKubectlJson(run, [
      ...ns, 'get', 'endpointslices.discovery.k8s.io', '-l', `kubernetes.io/service-name=${WEB_NAME}`,
    ]),
    pods: readKubectlJson(run, [...ns, 'get', 'pods', '-l', `app=${WEB_NAME}`]),
  };
}

function ownedByRelease(object, name) {
  const meta = object?.metadata ?? {};
  return (
    meta.name === name &&
    meta.namespace === EDGE_NAMESPACE &&
    meta.labels?.app === name &&
    meta.labels?.['offscreen.rpg/lab'] === 'disposable' &&
    (meta.ownerReferences ?? []).length === 0 &&
    typeof meta.uid === 'string' && meta.uid !== '' &&
    typeof meta.resourceVersion === 'string' && meta.resourceVersion !== ''
  );
}

function credentialRefusals(template) {
  const out = [];
  const containers = [...(template?.spec?.containers ?? []), ...(template?.spec?.initContainers ?? [])];
  for (const c of containers) {
    for (const env of c.env ?? []) {
      if (typeof env.value === 'string' && env.value !== '' && CREDENTIAL_NAME.test(env.name ?? '')) {
        out.push(`web template container ${c.name} carries literal credential ${env.name}`);
      }
    }
  }
  return out;
}

/** Service fields captured exactly (selector, complete ports, immutable allocation, type). */
function serviceProjection(service) {
  const spec = service?.spec ?? {};
  return {
    type: spec.type ?? 'ClusterIP',
    selector: clone(spec.selector ?? null),
    ports: clone(spec.ports ?? null),
    clusterIP: spec.clusterIP ?? null,
    clusterIPs: clone(spec.clusterIPs ?? null),
    ipFamilies: clone(spec.ipFamilies ?? null),
    ipFamilyPolicy: spec.ipFamilyPolicy ?? null,
    internalTrafficPolicy: spec.internalTrafficPolicy ?? null,
    sessionAffinity: spec.sessionAffinity ?? null,
  };
}
const SERVICE_IMMUTABLE = ['type', 'clusterIP', 'clusterIPs', 'ipFamilies', 'ipFamilyPolicy'];

function deploymentProjection(deployment) {
  return {
    selector: clone(deployment?.spec?.selector ?? null),
    replicas: deployment?.spec?.replicas,
    template: clone(deployment?.spec?.template ?? null),
  };
}

/**
 * Ready web endpoints joined to their Pods by EndpointSlice target UID. With `mainName`, only the named main
 * container's imageID is evidence (a sidecar digest is never proof).
 */
function readyWebEndpoints(obs, mainName = null) {
  const pods = new Map((obs.pods.value?.items ?? []).map((p) => [p?.metadata?.uid, p]));
  const out = [];
  for (const slice of obs.slices.value?.items ?? []) {
    for (const ep of slice.endpoints ?? []) {
      if (ep.conditions?.ready !== true) continue;
      const uid = ep.targetRef?.kind === 'Pod' ? ep.targetRef.uid : null;
      const pod = uid ? pods.get(uid) : null;
      const statuses = pod?.status?.containerStatuses ?? [];
      out.push({
        podUid: uid,
        podName: pod?.metadata?.name ?? null,
        node: pod?.spec?.nodeName ?? null,
        imageIDs: (mainName ? statuses.filter((c) => c.name === mainName) : statuses).map((c) => c.imageID ?? ''),
        podOwnedByDeployment: pod != null && typeof pod.metadata?.deletionTimestamp !== 'string',
      });
    }
  }
  return out;
}

/** Serving web generation kind from the main container's runtime profile (never from an annotation). */
export function webServingProfile(template) {
  const env = template?.spec?.containers?.[0]?.env;
  const entry = Array.isArray(env) ? env.find((e) => e?.name === 'OFFSCREEN_WEB_PROFILE') : null;
  return entry?.value === 'release-edge' ? 'release-edge' : 'legacy';
}

const mainAnnotationDigest = (template) => template?.metadata?.annotations?.[DEPLOYMENT_IMAGE_ID_ANNOTATION] ?? null;
const mainContainerNameOf = (template) => template?.spec?.containers?.[0]?.name ?? null;

/**
 * Capture the complete old web generation (or prove explicit cold absence) before any effect.
 * Caller must hold the shared lock. `inspectArtifact({ref, digest, node})` must prove the old
 * artifact is readable/restorable on the eligible node (`{ok:true}`); it is required for warm.
 * @param {{run: Function, partition: {web: object|null}, inspectArtifact?: Function}} input
 * @returns {{ok: boolean, refusals: string[], capture: object|null}}
 */
export function captureWebGeneration({ run, partition, inspectArtifact }) {
  const obs = observeWebObjects(run);
  const refusals = [];
  for (const [key, o] of Object.entries(obs)) {
    if (o.state === 'unreadable') refusals.push(`web ${key} unreadable: ${o.reason}`);
  }
  if (obs.hpas.state === 'absent') refusals.push('web hpas list absent');
  if (refusals.length > 0) return { ok: false, refusals, capture: null };

  const hasDep = obs.deployment.state === 'present';
  const hasSvc = obs.service.state === 'present';
  if (obs.hpas.value?.items?.some((h) => h?.spec?.scaleTargetRef?.name === WEB_NAME)) {
    refusals.push('foreign HPA targets game-web');
  }
  if (!hasDep && !hasSvc) {
    if (refusals.length > 0) return { ok: false, refusals, capture: null };
    return {
      ok: true,
      refusals: [],
      capture: {
        schema: CAPTURE_SCHEMA,
        mode: 'cold',
        route: routeIdentity(obs.route),
        webSelected: partition?.web != null,
      },
    };
  }
  if (hasDep !== hasSvc) {
    refusals.push('mixed warm state: only one of web Deployment and Service exists');
    return { ok: false, refusals, capture: null };
  }
  const dep = obs.deployment.value;
  const svc = obs.service.value;
  if (!ownedByRelease(dep, WEB_NAME)) refusals.push('web Deployment ownership/identity drift or foreign controller');
  if (!ownedByRelease(svc, WEB_NAME)) refusals.push('web Service ownership/identity drift or foreign controller');
  const depProj = deploymentProjection(dep);
  if (!Number.isInteger(depProj.replicas) || depProj.replicas < 1) refusals.push('web Deployment replicas not explicit and serving');
  if (!depProj.selector?.matchLabels || !depProj.template?.spec?.containers?.length) refusals.push('web Deployment selector/template incomplete');
  refusals.push(...credentialRefusals(depProj.template));
  const svcProj = serviceProjection(svc);
  const extra = Object.keys(svc.spec ?? {}).filter((k) => !SERVICE_SPEC_KEYS.has(k));
  if (extra.length > 0) refusals.push(`web Service has nonstandard fields: ${extra.join(',')}`);
  if (svcProj.type !== 'ClusterIP') refusals.push('web Service type is not ClusterIP');
  if (svcProj.sessionAffinity && svcProj.sessionAffinity !== 'None') refusals.push('web Service sessionAffinity is not None');
  if (!svcProj.selector || !Array.isArray(svcProj.ports) || svcProj.ports.length === 0 || !svcProj.clusterIP) {
    refusals.push('web Service selector/ports/allocation incomplete');
  }
  const endpoints = readyWebEndpoints(obs, mainContainerNameOf(depProj.template));
  if (endpoints.length === 0 || endpoints.some((e) => !e.podUid || !e.podOwnedByDeployment)) {
    refusals.push('web is not serving: no ready endpoint with a readable Pod target');
  }
  // Old artifact must be readable and restorable on each eligible node, from digests actually running.
  const artifacts = [];
  if (refusals.length === 0) {
    if (typeof inspectArtifact !== 'function') {
      refusals.push('old web artifact inspection provider missing');
    } else {
      const refs = depProj.template.spec.containers.map((c) => c.image);
      for (const ep of endpoints) {
        const digests = ep.imageIDs.map((id) => DIGEST_IN_IMAGE_ID.exec(id)?.[0]).filter(Boolean);
        if (digests.length === 0) refusals.push(`pod ${ep.podUid} has no image digest`);
        for (const digest of digests) {
          let res;
          try { res = inspectArtifact({ ref: refs[0], digest, node: ep.node }); } catch { res = null; }
          if (!res || res.ok !== true) refusals.push(`old web artifact ${digest} is not restorable on ${ep.node}`);
          else artifacts.push({ ref: refs[0], digest, node: ep.node });
        }
      }
    }
  }
  if (refusals.length > 0) return { ok: false, refusals, capture: null };
  return {
    ok: true,
    refusals: [],
    capture: {
      schema: CAPTURE_SCHEMA,
      mode: 'warm',
      profile: webServingProfile(depProj.template),
      webSelected: partition?.web != null,
      deployment: {
        uid: dep.metadata.uid,
        resourceVersion: dep.metadata.resourceVersion,
        generation: dep.metadata.generation ?? null,
        ...depProj,
      },
      service: {
        uid: svc.metadata.uid,
        resourceVersion: svc.metadata.resourceVersion,
        ...svcProj,
      },
      route: routeIdentity(obs.route),
      endpoints: endpoints.map(({ podUid, podName, node, imageIDs }) => ({ podUid, podName, node, imageIDs })),
      artifacts,
    },
  };
}

function routeIdentity(routeObs) {
  const r = routeObs?.value;
  if (!r) return null;
  return {
    uid: r.metadata?.uid ?? null,
    resourceVersion: r.metadata?.resourceVersion ?? null,
    generation: r.metadata?.generation ?? null,
    specHash: canonicalHash(r.spec ?? {}),
  };
}

/** Safe public receipt: hashes and identities only, never template bodies or env. */
export function publicCaptureReceipt(capture) {
  if (!capture) return null;
  if (capture.mode === 'cold') return { schema: capture.schema, mode: 'cold', route: capture.route };
  return {
    schema: capture.schema,
    mode: capture.mode,
    deployment: {
      uid: capture.deployment.uid,
      resourceVersion: capture.deployment.resourceVersion,
      replicas: capture.deployment.replicas,
      templateHash: canonicalHash(capture.deployment.template),
    },
    service: {
      uid: capture.service.uid,
      resourceVersion: capture.service.resourceVersion,
      projectionHash: canonicalHash({ ...capture.service, uid: undefined, resourceVersion: undefined }),
    },
    route: capture.route,
    endpoints: capture.endpoints.map((e) => e.podUid),
    artifacts: capture.artifacts.map((a) => a.digest),
  };
}

/**
 * Exact comparison of captured old web generation with the prepared web documents. Same image
 * alone is never sufficient: the whole template (profile, probes, env, resources, annotations),
 * explicit replicas and the Service projection are compared. Refuses immutable-field changes.
 * @returns {{ refusals: string[], template: object, replicas: object, service: object, transitionRequired: boolean }}
 */
export function compareWebGeneration(capture, webPartition) {
  const refusals = [];
  const depDoc = webPartition?.deployment;
  const svcDoc = webPartition?.service;
  if (!depDoc || !svcDoc) return { refusals: ['web is not selected'], transitionRequired: false };
  const wantTemplate = depDoc.spec?.template;
  const wantReplicas = depDoc.spec?.replicas;
  refusals.push(...credentialRefusals(wantTemplate));
  const wantSvc = svcDoc.spec ?? {};
  const bad = Object.keys(wantSvc).filter((k) => !['type', 'selector', 'ports'].includes(k));
  if (bad.length > 0) refusals.push(`intended web Service sets unsupported fields: ${bad.join(',')}`);
  if (capture.mode !== 'warm') {
    return {
      refusals,
      template: { equal: false, differences: ['cold'] },
      replicas: { equal: false, old: null, intended: wantReplicas },
      service: { equal: false, differences: ['cold'] },
      transitionRequired: true,
    };
  }
  if (!isDeepStrictEqual(depDoc.spec?.selector ?? null, capture.deployment.selector)) {
    refusals.push('intended web Deployment selector differs from immutable captured selector');
  }
  if ((wantSvc.type ?? 'ClusterIP') !== capture.service.type) refusals.push('intended web Service type differs from immutable captured type');
  for (const port of wantSvc.ports ?? []) {
    const old = capture.service.ports.find((p) => p.name === port.name || p.port === port.port);
    if (port.nodePort !== undefined && old?.nodePort !== port.nodePort) refusals.push('intended web Service nodePort differs from captured allocation');
  }
  const templateDiff = coverDifferences(wantTemplate, capture.deployment.template);
  const serviceDiff = [
    ...(isDeepStrictEqual(wantSvc.selector ?? null, capture.service.selector) ? [] : ['/selector']),
    ...coverDifferences(wantSvc.ports ?? [], capture.service.ports, '/ports'),
  ];
  const replicasEqual = wantReplicas === capture.deployment.replicas;
  return {
    refusals,
    template: { equal: templateDiff.length === 0, differences: templateDiff },
    replicas: { equal: replicasEqual, old: capture.deployment.replicas, intended: wantReplicas },
    service: { equal: serviceDiff.length === 0, differences: serviceDiff },
    transitionRequired: templateDiff.length > 0 || !replicasEqual || serviceDiff.length > 0,
  };
}

/**
 * Staged effect plan. Warm web Service/template/replicas never appear in `beforeBarrier`
 * (no-op apply included); the only web write before the barrier is the owned cold Service create.
 * @param {{
 *   partition: {namespace: object|null, api: object|null, web: object|null},
 *   capture: {mode: string}|null,
 *   compatibility?: { candidateApiCertified?: boolean, existingApiCompatible?: boolean },
 * }} input
 */
/**
 * The single shared API compatibility fence (engine, install preflight and qualification).
 * A changed API replacement beneath a serving release-edge web needs a validated owner-private receipt, for API-only
 * and joint selections alike. Unchanged generation is proved by rollout evidence, never by an annotation alone;
 * verified cold absence and the legacy warm transition keep their own paths; an unverifiable generation refuses.
 * @param {{apiSelected: boolean, webSelected?: boolean, webMode: string|undefined, webProfile?: string, apiGeneration?: string}} input
 * @returns {{required: boolean, refusals: string[]}}
 */
export function apiCompatibilityRequirement({ apiSelected, webSelected = false, webMode, webProfile, apiGeneration }) {
  if (!apiSelected) return { required: false, refusals: [] };
  if (webMode === 'cold') return { required: false, refusals: [] };
  if (webMode !== 'warm') return { required: false, refusals: ['web generation state is not verified (neither warm nor verified cold absence)'] };
  if (webProfile === 'legacy') {
    // Legacy warm transition: unchanged behavior. A joint selection replaces the legacy web; API-only stays gated.
    return { required: !webSelected, refusals: [] };
  }
  if (apiGeneration === 'unchanged') return { required: false, refusals: [] };
  if (apiGeneration === 'changed' || apiGeneration === 'absent') return { required: true, refusals: [] };
  return { required: false, refusals: ['API generation under the serving release-edge web could not be verified'] };
}

export function planEdgeGeneration({ partition, capture, compatibility = {} }) {
  const refusals = [];
  if (!partition?.api && !partition?.web) return { ok: false, refusals: ['no edge family selected'] };
  if (partition.web && !capture) refusals.push('web capture missing');
  const webWarm = capture?.mode === 'warm';
  const webCold = capture?.mode === 'cold';
  if (partition.api) {
    if (!capture) refusals.push('web capture missing');
    else {
      const need = apiCompatibilityRequirement({
        apiSelected: true, webSelected: partition.web != null, webMode: capture.mode, webProfile: capture.profile, apiGeneration: compatibility.apiGeneration,
      });
      refusals.push(...need.refusals);
      if (need.required && compatibility.candidateApiCertified !== true) {
        refusals.push('API replacement requires a validated owner-private compatibility receipt while a release-edge web serves');
      }
    }
  }
  if (partition.web && !partition.api && compatibility.existingApiCompatible !== true) {
    refusals.push('web-only selection requires an actual compatible existing API');
  }
  let comparison = null;
  if (partition.web && capture) {
    comparison = compareWebGeneration(capture, partition.web);
    refusals.push(...comparison.refusals);
  }
  if (refusals.length > 0) return { ok: false, refusals };
  const beforeBarrier = [];
  if (partition.namespace) beforeBarrier.push({ op: 'apply-namespace', object: partition.namespace });
  if (partition.api) {
    beforeBarrier.push({ op: 'apply', object: partition.api.service });
    beforeBarrier.push({ op: 'apply', object: partition.api.deployment });
  }
  if (partition.web && webCold) {
    beforeBarrier.push({ op: 'create-owned-web-service', object: partition.web.service });
  }
  const afterBarrier = [];
  if (partition.web && webWarm && comparison.transitionRequired) {
    afterBarrier.push({ op: 'patch-web-service', object: partition.web.service });
    afterBarrier.push({ op: 'patch-web-deployment', object: partition.web.deployment });
  }
  if (partition.web && webCold) {
    afterBarrier.push({ op: 'create-owned-web-deployment', object: partition.web.deployment });
  }
  return {
    ok: true,
    refusals: [],
    mode: capture?.mode ?? 'api-only-no-web',
    comparison,
    beforeBarrier,
    afterBarrier,
    // Structural guarantee consumed by tests/T02: no warm web object is ever in beforeBarrier.
    warmWebWritesBeforeBarrier: 0,
  };
}

/**
 * Re-read both web objects and compare with the capture. Benign status-only resourceVersion
 * changes are accepted only when UID, ownership, immutable fields and the complete mutable
 * projection (template, replicas, selector, ports) are exact; the refreshed versions are returned.
 * @returns {{ ok: boolean, refusals: string[], versions: {deployment: string|null, service: string|null}|null }}
 */
export function recheckWebCapture({ run, capture }) {
  const obs = observeWebObjects(run);
  const refusals = [];
  for (const key of ['deployment', 'service', 'hpas']) {
    if (obs[key].state === 'unreadable') refusals.push(`web ${key} unreadable: ${obs[key].reason}`);
  }
  if (refusals.length > 0) return { ok: false, refusals, versions: null };
  if (obs.hpas.value?.items?.some((h) => h?.spec?.scaleTargetRef?.name === WEB_NAME)) refusals.push('foreign HPA targets game-web');
  if (capture.mode === 'cold') {
    if (obs.deployment.state !== 'absent') refusals.push('cold web Deployment appeared');
    if (obs.service.state !== 'absent') refusals.push('cold web Service appeared');
    return { ok: refusals.length === 0, refusals, versions: null };
  }
  if (obs.deployment.state !== 'present' || obs.service.state !== 'present') {
    return { ok: false, refusals: ['captured web object disappeared'], versions: null };
  }
  const state = classifyObject(capture, obs);
  if (state.deployment !== 'prior') refusals.push(`web Deployment is not the captured projection (${state.deployment})`);
  if (state.service !== 'prior') refusals.push(`web Service is not the captured projection (${state.service})`);
  return {
    ok: refusals.length === 0,
    refusals,
    versions: refusals.length === 0
      ? {
          deployment: obs.deployment.value.metadata.resourceVersion,
          service: obs.service.value.metadata.resourceVersion,
        }
      : null,
  };
}

function classifyObject(capture, obs, webPartition = null) {
  const out = { deployment: 'unknown', service: 'unknown' };
  const dep = obs.deployment.state === 'present' ? obs.deployment.value : null;
  const svc = obs.service.state === 'present' ? obs.service.value : null;
  const cold = capture.mode === 'cold';
  if (!dep && obs.deployment.state === 'absent') out.deployment = cold ? 'prior' : 'unknown';
  if (!svc && obs.service.state === 'absent') out.service = cold ? 'prior' : 'unknown';
  if (dep && ownedByRelease(dep, WEB_NAME) && (cold || dep.metadata.uid === capture.deployment.uid)) {
    const p = deploymentProjection(dep);
    if (!cold && isDeepStrictEqual(p.selector, capture.deployment.selector)) {
      if (isDeepStrictEqual(p.template, capture.deployment.template) && p.replicas === capture.deployment.replicas) {
        out.deployment = 'prior';
      }
    }
    if (out.deployment === 'unknown' && webPartition) {
      const want = webPartition.deployment;
      if (
        p.replicas === want.spec.replicas &&
        isDeepStrictEqual(p.selector, want.spec.selector ?? null) &&
        coverDifferences(want.spec.template, p.template).length === 0
      ) out.deployment = 'attempted';
    }
  }
  if (svc && ownedByRelease(svc, WEB_NAME) && (cold || svc.metadata.uid === capture.service.uid)) {
    const p = serviceProjection(svc);
    if (!cold && SERVICE_IMMUTABLE.every((k) => isDeepStrictEqual(p[k], capture.service[k]))) {
      if (isDeepStrictEqual(p.selector, capture.service.selector) && isDeepStrictEqual(p.ports, capture.service.ports)) {
        out.service = 'prior';
      }
    }
    if (out.service === 'unknown' && webPartition) {
      const want = webPartition.service.spec ?? {};
      const immutableOk = cold || SERVICE_IMMUTABLE.every((k) => isDeepStrictEqual(p[k], capture.service[k]));
      if (
        immutableOk &&
        isDeepStrictEqual(p.selector, want.selector ?? null) &&
        coverDifferences(want.ports ?? [], p.ports ?? []).length === 0
      ) out.service = 'attempted';
    }
  }
  return out;
}

/**
 * Per-object classification of a re-read web projection: 'prior' (exact captured; for cold:
 * explicit absence), 'attempted' (exact intended projection) or 'unknown' (anything else, incl.
 * UID/ownership/immutable drift or unreadable). T02 restores only prior/attempted, otherwise STOPs.
 */
export function classifyWebProjection(capture, webPartition, observed) {
  for (const key of ['deployment', 'service']) {
    if (observed[key].state === 'unreadable') return { deployment: 'unknown', service: 'unknown' };
  }
  return classifyObject(capture, observed, webPartition);
}

// ---------------------------------------------------------------------------------------------
// NEXT-E1-19 T02 | ordered route-first transaction, restore, native adapter and CLI.
// Everything below is dependency-injected; the real kubectl/FS/lock/probe only exist inside
// `createReleaseEdgeDependencies`, which install.sh constructs at runtime through the CLI.
// ---------------------------------------------------------------------------------------------

export const EDGE_RECOVERY_ROOT_SEGMENTS = ['.local', 'state', 'offscreen', 'next-e1-edge'];

/**
 * JSON Patch for mutable fields of a live object, guarded by UID and resourceVersion tests.
 * Presence of each path is taken from the live object: absent -> add, present -> replace,
 * wanted undefined while present -> remove, both absent -> no operation.
 * @param {{live: object, parent: 'spec', target: Record<string, any>}} input
 */
export function buildMutablePatch({ live, target }) {
  const uid = live?.metadata?.uid;
  const rv = live?.metadata?.resourceVersion;
  if (!uid || !rv) throw edgeRefusal('patch refused: live UID/resourceVersion missing');
  const ops = [
    { op: 'test', path: '/metadata/uid', value: uid },
    { op: 'test', path: '/metadata/resourceVersion', value: rv },
  ];
  for (const [key, wanted] of Object.entries(target)) {
    const has = live.spec?.[key] !== undefined;
    if (wanted === undefined) {
      if (has) ops.push({ op: 'remove', path: `/spec/${key}` });
    } else {
      ops.push({ op: has ? 'replace' : 'add', path: `/spec/${key}`, value: clone(wanted) });
    }
  }
  return ops;
}
export const servicePatchTarget = (src) => ({ selector: src.selector ?? undefined, ports: src.ports ?? undefined });
export const deploymentPatchTarget = (src) => ({ template: src.template, replicas: src.replicas });

function webServiceTarget(doc) { return servicePatchTarget(doc.spec ?? {}); }
function webDeploymentTarget(doc) { return deploymentPatchTarget(doc.spec ?? {}); }

function readyCount(deployment) {
  const s = deployment?.status ?? {};
  return { replicas: s.replicas ?? 0, updated: s.updatedReplicas ?? 0, ready: s.readyReplicas ?? 0, available: s.availableReplicas ?? 0 };
}

/** Warm: both objects exactly the captured/intended UID+projection and the rollout complete. */
function webCompletionRefusals(obs, replicas) {
  const dep = obs.deployment.value;
  const out = [];
  const c = readyCount(dep);
  if ((dep.status?.observedGeneration ?? -1) < (dep.metadata?.generation ?? 0)) out.push('web Deployment observedGeneration is stale');
  if (c.replicas !== replicas || c.updated !== replicas || c.ready !== replicas || c.available !== replicas) {
    out.push(`web Deployment counts not complete for ${replicas} replicas`);
  }
  const live = (obs.pods.value?.items ?? []).filter((p) => typeof p?.metadata?.deletionTimestamp !== 'string');
  if (live.length !== replicas) out.push(`web has ${live.length} nonterminating Pods, expected ${replicas}`);
  return out;
}

function endpointImageRefusals({ obs, digests, receipt, imageMatches, mainName }) {
  const out = [];
  if (!mainName) return ['web main container name missing'];
  const endpoints = readyWebEndpoints(obs, mainName);
  if (endpoints.length === 0) return ['no ready web endpoint'];
  for (const ep of endpoints) {
    if (!ep.podUid || !ep.podOwnedByDeployment) { out.push('ready web endpoint without readable Pod'); continue; }
    if (ep.imageIDs.length === 0) { out.push(`web pod ${ep.podUid} has no main container status`); continue; }
    const ok = digests.some((digest) =>
      ep.imageIDs.some((imageID) => {
        if (typeof imageMatches === 'function') {
          try { return imageMatches({ imageID, digest, node: ep.node, receipt }) === true; } catch { return false; }
        }
        return digestFromPodImageId(imageID) === digest;
      }));
    if (!ok) out.push(`web pod ${ep.podUid} image is not the expected artifact`);
  }
  return out;
}

/**
 * Verify the complete web projection after switch (state 'intended') or after restore ('prior').
 * @returns {string[]} refusals
 */
function verifyWebProjection({ deps, partition, capture, mode, changed, receipt }) {
  const obs = observeWebObjects(deps.run);
  for (const key of ['deployment', 'service', 'hpas', 'slices', 'pods']) {
    if (obs[key].state === 'unreadable') return [`web ${key} unreadable after transition: ${obs[key].reason}`];
  }
  if (obs.hpas.value?.items?.some((h) => h?.spec?.scaleTargetRef?.name === WEB_NAME)) return ['foreign HPA targets game-web'];
  if (obs.deployment.state !== 'present' || obs.service.state !== 'present') return ['web object absent after transition'];
  const cls = classifyWebProjection(capture, mode === 'prior' ? null : partition.web, obs);
  const out = [];
  const accept = (kind) => (mode === 'prior' ? cls[kind] === 'prior' : cls[kind] === 'attempted' || (cls[kind] === 'prior' && !changed?.[kind]));
  if (!accept('deployment')) out.push(`web Deployment projection is ${cls.deployment}, not exact`);
  if (!accept('service')) out.push(`web Service projection is ${cls.service}, not exact`);
  if (out.length > 0) return out;
  const replicas = obs.deployment.value.spec.replicas;
  out.push(...webCompletionRefusals(obs, replicas));
  const prior = mode === 'prior' || !receipt;
  const digests = prior ? capture.artifacts.map((a) => a.digest) : [receipt.digest];
  const mainName = mainContainerNameOf(prior ? capture.deployment.template : partition.web.deployment.spec.template);
  out.push(...endpointImageRefusals({ obs, digests, receipt, imageMatches: deps.imageMatches, mainName }));
  if (out.length === 0 && typeof deps.verifyWebRollout === 'function') {
    // Deployment/ReplicaSet/Pod ownership, main named container and runtime identity, from the native rollout verifier.
    const digest = prior ? mainAnnotationDigest(capture.deployment.template) : receipt.digest;
    const ref = prior ? capture.artifacts[0]?.ref : (receipt.runtimeRef ?? receipt.ref);
    let res;
    try { res = deps.verifyWebRollout({ digest, ref }); } catch (error) { res = { ok: false, reason: String(error?.message ?? error) }; }
    if (res?.ok !== true) out.push(`web rollout evidence refused: ${res?.reason ?? 'failed'}`);
  }
  return out;
}

function coldCreatedRefusals(obs, created) {
  const out = [];
  for (const key of ['deployment', 'service']) if (obs[key].state === 'unreadable') out.push(`web ${key} unreadable`);
  if (out.length > 0) return out;
  if (obs.deployment.state !== 'absent') out.push('cold web Deployment appeared before the barrier');
  const svc = obs.service.value;
  if (obs.service.state !== 'present' || !ownedByRelease(svc, WEB_NAME) || svc.metadata.uid !== created?.service?.uid) {
    out.push('created web Service identity drifted');
  }
  return out;
}

/**
 * Verified web absence from fresh observations: no web Pods and no ready endpoints; the Deployment absent (or,
 * for a parked cold Deployment, allowed present at zero replicas) and the Service either absent or exactly the
 * newly created owned Service. Unreadable/unknown state is never absence, and a data-plane connection failure
 * is never consulted here.
 * @returns {string[]} refusals (empty only when absence is proven)
 */
function webAbsenceRefusals(obs, { created = null, deploymentMustBeAbsent = true } = {}) {
  const out = [];
  for (const key of ['deployment', 'service', 'slices', 'pods']) {
    if (obs[key].state === 'unreadable') out.push(`web ${key} unreadable: ${obs[key].reason}`);
  }
  if (obs.slices.state === 'absent') out.push('web EndpointSlice list is not authoritative');
  if (obs.pods.state === 'absent') out.push('web Pod list is not authoritative');
  if (out.length > 0) return out;
  if (deploymentMustBeAbsent && obs.deployment.state !== 'absent') out.push('web Deployment is not absent');
  if (created) {
    const svc = obs.service.value;
    if (obs.service.state !== 'present' || !ownedByRelease(svc, WEB_NAME) || svc.metadata.uid !== created.service?.uid) {
      out.push('web Service is not the exact newly created owned Service');
    }
  } else if (obs.service.state !== 'absent') {
    out.push('web Service is not absent');
  }
  const pods = obs.pods.value?.items;
  if (!Array.isArray(pods)) out.push('web Pod list malformed');
  else if (pods.length > 0) out.push('web Pods exist');
  if (!Array.isArray(obs.slices.value?.items)) out.push('web EndpointSlice list malformed');
  else if (readyWebEndpoints(obs).length > 0) out.push('web ready endpoints exist');
  return out;
}

function convergenceOf(deps) {
  return typeof deps.sleep === 'function'
    ? { now: deps.now ?? Date.now, sleep: deps.sleep, timeoutMs: deps.convergenceTimeoutMs ?? 60_000, intervalMs: deps.convergenceIntervalMs ?? 2_000 }
    : null;
}

function stopOutcome(deps, trace, reasons, extra = {}) {
  try { deps.writeRecovery('stopped.json', { reasons, trace, ...extra }); } catch { /* retained already; stop regardless */ }
  return { status: 'stopped', ok: false, reasons, trace, recoveryRetained: true, ...extra };
}

function observedSummary(obs) {
  return Object.fromEntries(
    ['deployment', 'service'].map((k) => [k, { state: obs[k].state, uid: obs[k].value?.metadata?.uid ?? null, resourceVersion: obs[k].value?.metadata?.resourceVersion ?? null }]),
  );
}

function patchVia(deps, kind, live, target) {
  const ops = buildMutablePatch({ live, target });
  let res;
  try { res = deps.patchObject({ kind, name: WEB_NAME, ops }); } catch (error) { res = { ok: false, reason: String(error?.message ?? error) }; }
  return { ok: res?.ok === true, reason: res?.reason ?? '' };
}

/**
 * Restore only a known captured or attempted projection. Re-reads under the lock and uses fresh
 * UID/resourceVersion guards; anything unknown/foreign/unreadable STOPs with recovery retained.
 */
function restoreWebGeneration({ deps, input, partition, capture, created, admittedRoute, trace, failure }) {
  const note = (event, extra) => trace.push({ event, ...extra });
  const obs = observeWebObjects(deps.run);
  for (const key of ['deployment', 'service', 'hpas']) {
    if (obs[key].state === 'unreadable') return stopOutcome(deps, trace, [failure, `restore refused: web ${key} unreadable`]);
  }
  const cls = classifyWebProjection(capture, partition.web, obs);
  note('restore-classified', { cls, observed: observedSummary(obs) });
  try { deps.writeRecovery('restore-observed.json', { cls, observed: observedSummary(obs) }); } catch { /* best effort */ }

  if (capture.mode === 'cold') {
    if (obs.deployment.state === 'absent') {
      if (obs.service.state === 'present' && !ownedByRelease(obs.service.value, WEB_NAME)) return stopOutcome(deps, trace, [failure, 'cold Service ownership unknown']);
      return { status: 'parked', ok: false, reasons: [failure], trace, deploymentCreated: false, serviceRetained: obs.service.state === 'present' };
    }
    if (cls.deployment !== 'attempted') return stopOutcome(deps, trace, [failure, 'cold web Deployment is not the proven owned created projection']);
    if (obs.service.state !== 'present' || cls.service === 'unknown') return stopOutcome(deps, trace, [failure, 'cold web Service ownership unknown']);
    note('park-attempt', {});
    const parked = patchVia(deps, 'deployment', obs.deployment.value, { replicas: 0 });
    if (!parked.ok) return stopOutcome(deps, trace, [failure, `park refused: ${parked.reason}`]);
    const after = observeWebObjects(deps.run);
    const waited = deps.waitRollout ? deps.waitRollout({ name: WEB_NAME }) : { ok: true };
    const refusals = [];
    if (!waited?.ok) refusals.push('parked web Deployment did not settle');
    if (after.deployment.state !== 'present' || after.deployment.value.spec?.replicas !== 0) refusals.push('web Deployment not at zero replicas');
    if (after.slices.state !== 'present' || readyWebEndpoints(after).length > 0) refusals.push('web endpoints still ready after park');
    if ((after.pods.value?.items ?? []).some((p) => p?.status?.phase === 'Running')) refusals.push('web pods still running after park');
    if (refusals.length === 0) refusals.push(...webAbsenceRefusals(after, { created, deploymentMustBeAbsent: false }));
    if (refusals.length === 0) {
      // Reconstruct verified observations of the parked generation: same route/API identity inputs, absent web control.
      const expected = {
        ...deps.buildExpected({ partition, capture, loaderReceipts: input.loaderReceipts, routeDocument: input.routeDocument }),
        routeIdentity: admittedRoute, webControl: 'not-applicable', webServing: null,
      };
      const gate = admitEdgeBarrier({ run: deps.run, probe: deps.probe, expected, convergence: convergenceOf(deps) });
      if (!gate.ok) refusals.push(...gate.refusals.map((r) => `edge barrier after park: ${r}`));
    }
    if (refusals.length > 0) return stopOutcome(deps, trace, [failure, ...refusals]);
    return { status: 'parked', ok: false, reasons: [failure], trace, deploymentCreated: true, serviceRetained: true };
  }

  if (cls.deployment === 'unknown' || cls.service === 'unknown') {
    return stopOutcome(deps, trace, [failure, `restore refused: unknown web projection (Deployment ${cls.deployment}, Service ${cls.service})`]);
  }
  if (obs.hpas.value?.items?.some((h) => h?.spec?.scaleTargetRef?.name === WEB_NAME)) {
    return stopOutcome(deps, trace, [failure, 'restore refused: foreign HPA targets game-web']);
  }
  if (cls.service === 'attempted') {
    note('restore-service', {});
    const res = patchVia(deps, 'service', obs.service.value, servicePatchTarget(capture.service));
    if (!res.ok) return stopOutcome(deps, trace, [failure, `Service restore refused: ${res.reason}`]);
  }
  if (cls.deployment === 'attempted') {
    note('restore-deployment', {});
    // Fresh guard: re-read the Deployment (a Service patch never changes it, but never reuse stale versions).
    const fresh = readKubectlJson(deps.run, ['-n', EDGE_NAMESPACE, 'get', 'deployment', WEB_NAME]);
    if (fresh.state !== 'present' || fresh.value.metadata.uid !== capture.deployment.uid) {
      return stopOutcome(deps, trace, [failure, 'restore refused: Deployment identity changed during restore']);
    }
    const res = patchVia(deps, 'deployment', fresh.value, deploymentPatchTarget(capture.deployment));
    if (!res.ok) return stopOutcome(deps, trace, [failure, `Deployment restore refused: ${res.reason}`]);
  }
  const waited = deps.waitRollout ? deps.waitRollout({ name: WEB_NAME }) : { ok: true };
  const bad = [];
  if (!waited?.ok) bad.push('restored web Deployment did not settle');
  bad.push(...verifyWebProjection({ deps, partition, capture, mode: 'prior' }));
  if (bad.length === 0) {
    // Same original route document and loader/expected identity inputs; the old generation's own web control.
    const expected = {
      ...deps.buildExpected({ partition, capture, loaderReceipts: input.loaderReceipts, routeDocument: input.routeDocument }),
      routeIdentity: admittedRoute, webControl: 'legacy', webServing: 'edge-sign-in',
    };
    const gate = admitEdgeBarrier({ run: deps.run, probe: deps.probe, expected, convergence: convergenceOf(deps) });
    if (!gate.ok) bad.push(...gate.refusals.map((r) => `public/terminal serving after restore: ${r}`));
  }
  if (bad.length > 0) return stopOutcome(deps, trace, [failure, ...bad]);
  try { deps.writeRecovery('restored.json', { failure, restored: publicCaptureReceipt(capture) }); } catch { /* retained */ }
  return { status: 'restored', ok: false, reasons: [failure], trace, restored: publicCaptureReceipt(capture) };
}

/**
 * Ordered, route-first, coherent web generation transaction (G1). Warm web Service, template and
 * replicas are only read before the barrier; the attempted effect is recorded before the first
 * web request; partial/unknown outcomes restore a known projection or STOP.
 * @param {{
 *   documents: object[], selectedFamilies: Set<string>, loaderReceipts: Record<string, {digest: string}>,
 *   routeDocument: object,
 * }} input
 * @param {object} deps injected: run, probe, inspectArtifact, assertLockHeld, writeRecovery, applyObject,
 *   createObject, patchObject, verifyApi, waitRollout, buildExpected, certifyCompatibility,
 *   imageMatches?, postSwitchVerify?
 */
export function runPreparedEdgeTransition(input, deps) {
  const trace = [];
  const note = (event, extra) => trace.push({ event, ...extra });
  const refused = (reasons, extra = {}) => ({ status: 'refused', ok: false, reasons, trace, ...extra });
  let partition; let capture; let plan; let created = null; let attempted = false;

  const required = ['run', 'assertLockHeld', 'writeRecovery', 'applyObject', 'createObject', 'patchObject', 'verifyApi', 'buildExpected', 'certifyCompatibility', 'inspectArtifact'];
  const missing = required.filter((k) => typeof deps?.[k] !== 'function');
  if (missing.length > 0) return refused([`dependencies missing: ${missing.join(',')}`]);

  // ---- before any effect: lock, partition, capture, compatibility, plan -----------------------
  try {
    deps.assertLockHeld();
    partition = partitionPreparedEdgeDocuments({
      documents: input.documents, selectedFamilies: input.selectedFamilies, loaderReceipts: input.loaderReceipts,
    });
    // Every attached route identity and same-name ownership is validated before ANY effect (no apply-then-discover).
    const preflight = preflightEdgeRoute({ run: deps.run, routeDocument: input.routeDocument });
    if (preflight.length > 0) return refused(preflight.map((r) => `pre-effect route validation: ${r}`));
    const cap = captureWebGeneration({ run: deps.run, partition, inspectArtifact: deps.inspectArtifact });
    if (!cap.ok) return refused(cap.refusals);
    capture = cap.capture;
    deps.writeRecovery('capture.json', capture);
    deps.writeRecovery('capture-public.json', publicCaptureReceipt(capture));
    const compatibility = deps.certifyCompatibility({ partition, capture, loaderReceipts: input.loaderReceipts });
    plan = planEdgeGeneration({ partition, capture, compatibility });
    if (!plan.ok) return refused(plan.refusals);
    for (const op of plan.beforeBarrier) {
      const webTarget = op.object?.metadata?.name === WEB_NAME;
      if (webTarget && !(op.op === 'create-owned-web-service' && capture.mode === 'cold')) {
        return refused(['plan refused: warm web write before the barrier']);
      }
    }
    note('captured', { mode: capture.mode });
  } catch (error) {
    return refused([`pre-effect refusal: ${error?.message ?? error}`]);
  }

  // ---- stage: namespace, selected API only, owned cold Service, then the additive route -------
  let barrier; let expected; let admittedRouteIdentity = null;
  try {
    for (const op of plan.beforeBarrier) {
      if (op.op === 'create-owned-web-service') {
        note('create-owned-web-service', {});
        const res = deps.createObject(op.object);
        if (res?.ok !== true) return refused([`cold web Service create refused: ${res?.reason ?? 'failed'}`]);
        const obs = readKubectlJson(deps.run, ['-n', EDGE_NAMESPACE, 'get', 'service', WEB_NAME]);
        const svc = obs.value;
        const want = op.object.spec ?? {};
        if (obs.state !== 'present' || !ownedByRelease(svc, WEB_NAME) ||
          !isDeepStrictEqual(svc.spec?.selector ?? null, want.selector ?? null) ||
          coverDifferences(want.ports ?? [], svc.spec?.ports ?? []).length > 0) {
          return refused(['created web Service is not the exact owned intended projection']);
        }
        created = { service: { uid: svc.metadata.uid, resourceVersion: svc.metadata.resourceVersion } };
        deps.writeRecovery('cold-created-service.json', created);
      } else {
        note(op.op, { name: op.object?.metadata?.name });
        const res = deps.applyObject(op.object);
        if (res?.ok !== true) return refused([`${op.op} ${op.object?.metadata?.name ?? ''} refused: ${res?.reason ?? 'failed'}`]);
      }
    }
    if (partition.api) {
      const api = deps.verifyApi({ partition, loaderReceipts: input.loaderReceipts });
      if (api?.ok !== true) return refused([`API generation not verified before the route: ${api?.reason ?? 'failed'}`]);
    }
    note('apply-route', {});
    const routeRes = deps.applyObject(input.routeDocument);
    if (routeRes?.ok !== true) return refused([`route apply refused: ${routeRes?.reason ?? 'failed'}`]);

    // ---- barrier and immediate custody/projection recheck (still zero warm web writes) ----------
    const built = deps.buildExpected({ partition, capture, loaderReceipts: input.loaderReceipts, routeDocument: input.routeDocument });
    const pre = webControlFor('pre');
    if (pre.refusals.length > 0) return refused(pre.refusals.map((r) => `web control: ${r}`), { webUntouched: webUntouched() });
    expected = { ...built, webControl: pre.webControl, webServing: pre.webServing };
    barrier = admitEdgeBarrier({ run: deps.run, probe: deps.probe, expected, convergence: convergenceOf(deps) });
    if (!barrier.ok) return refused(barrier.refusals.map((r) => `barrier: ${r}`), { webUntouched: webUntouched() });
    const edgeRe = recheckEdgeBarrier(barrier, { run: deps.run, probe: deps.probe, expected });
    if (!edgeRe.ok) return refused(edgeRe.refusals.map((r) => `barrier recheck: ${r}`), { webUntouched: webUntouched() });
    if (partition.api) {
      // Immediately before the switch: the API generation is re-proved from fresh rollout evidence.
      const apiRe = deps.verifyApi({ partition, loaderReceipts: input.loaderReceipts });
      if (apiRe?.ok !== true) return refused([`barrier recheck: API generation not verified: ${apiRe?.reason ?? 'failed'}`], { webUntouched: webUntouched() });
    }
    const idRoute = identityOf(barrier.snapshot);
    admittedRouteIdentity = { uid: idRoute.uid, generation: idRoute.generation };
    note('barrier-admitted', {});
  } catch (error) {
    return refused([`staging refusal: ${error?.message ?? error}`], { webUntouched: safe(webUntouched) });
  }

  /**
   * Which direct-web control applies. Cold pre-switch (or no web at all) marks the control NOT APPLICABLE only
   * after fresh verified absence; a normal selected web after the switch is the release-edge web.
   */
  function webControlFor(phase) {
    if (capture.mode === 'warm') {
      return phase === 'post' && partition.web
        ? { webControl: 'release-edge', webServing: 'full', refusals: [] }
        : { webControl: 'legacy', webServing: 'edge-sign-in', refusals: [] };
    }
    if (phase === 'post' && partition.web) return { webControl: 'release-edge', webServing: 'full', refusals: [] };
    const refusals = webAbsenceRefusals(observeWebObjects(deps.run), { created });
    return { webControl: 'not-applicable', webServing: null, refusals };
  }
  function webUntouched() {
    if (!capture) return false;
    if (capture.mode === 'cold') {
      const o = observeWebObjects(deps.run);
      return created ? coldCreatedRefusals(o, created).length === 0 : o.deployment.state === 'absent' && o.service.state === 'absent';
    }
    return recheckWebCapture({ run: deps.run, capture }).ok;
  }
  function safe(fn) { try { return fn(); } catch { return false; } }

  let versions = null;
  try {
    if (capture.mode === 'cold' && created) {
      const obsNow = observeWebObjects(deps.run);
      const re = [...coldCreatedRefusals(obsNow, created), ...webAbsenceRefusals(obsNow, { created })];
      if (re.length > 0) return refused([...new Set(re)].map((r) => `web recheck: ${r}`));
    } else {
      const re = recheckWebCapture({ run: deps.run, capture });
      if (!re.ok) return refused(re.refusals.map((r) => `web recheck: ${r}`));
      versions = re.versions;
    }
  } catch (error) {
    return refused([`web recheck refusal: ${error?.message ?? error}`]);
  }

  // ---- web effect: mark attempted BEFORE the first request -----------------------------------
  const cmp = plan.comparison;
  const changed = capture.mode === 'warm' && cmp
    ? { service: !cmp.service.equal, deployment: !(cmp.template.equal && cmp.replicas.equal) }
    : { service: false, deployment: false };
  const webOps = plan.afterBarrier.filter((op) => {
    if (op.op === 'patch-web-service') return changed.service;
    if (op.op === 'patch-web-deployment') return changed.deployment;
    return true;
  });
  const receipt = partition.web ? input.loaderReceipts.web : null;
  let failure = null;
  if (webOps.length > 0) {
    try {
      deps.writeRecovery('attempted-web-effect.json', {
        phase: 'attempted-web-effect', mode: capture.mode, ops: webOps.map((o) => o.op), capture: publicCaptureReceipt(capture),
      });
    } catch (error) {
      return refused([`attempted-effect record refused: ${error?.message ?? error}`]);
    }
    attempted = true;
    note('attempted-web-effect', { ops: webOps.map((o) => o.op) });
    try {
      for (const op of webOps) {
        if (op.op === 'patch-web-service') {
          const live = readKubectlJson(deps.run, ['-n', EDGE_NAMESPACE, 'get', 'service', WEB_NAME]);
          if (live.state !== 'present' || live.value.metadata.uid !== capture.service.uid || live.value.metadata.resourceVersion !== versions.service) {
            throw edgeRefusal('Service identity/version changed before patch');
          }
          const res = patchVia(deps, 'service', live.value, webServiceTarget(op.object));
          if (!res.ok) throw edgeRefusal(`Service patch failed: ${res.reason}`);
        } else if (op.op === 'patch-web-deployment') {
          const live = readKubectlJson(deps.run, ['-n', EDGE_NAMESPACE, 'get', 'deployment', WEB_NAME]);
          if (live.state !== 'present' || live.value.metadata.uid !== capture.deployment.uid || live.value.metadata.resourceVersion !== versions.deployment) {
            throw edgeRefusal('Deployment identity/version changed before patch');
          }
          const res = patchVia(deps, 'deployment', live.value, webDeploymentTarget(op.object));
          if (!res.ok) throw edgeRefusal(`Deployment patch failed: ${res.reason}`);
        } else if (op.op === 'create-owned-web-deployment') {
          const res = deps.createObject(op.object);
          if (res?.ok !== true) throw edgeRefusal(`Deployment create failed: ${res?.reason ?? 'unknown'}`);
        }
      }
    } catch (error) {
      failure = `web effect failed: ${error?.message ?? error}`;
    }
  }

  // ---- native post-switch verification (also the seam used by qualification) -----------------
  if (failure === null) {
    try {
      const bad = [];
      if (webOps.length > 0 || partition.web) {
        const waited = deps.waitRollout ? deps.waitRollout({ name: WEB_NAME }) : { ok: true };
        if (webOps.length > 0 && !waited?.ok) bad.push(`web rollout did not complete: ${waited?.reason ?? 'unknown'}`);
        if (capture.mode === 'warm') {
          bad.push(...verifyWebProjection({ deps, partition, capture, mode: 'intended', changed, receipt }));
        } else if (webOps.length > 0) {
          const obs = observeWebObjects(deps.run);
          const cls = obs.deployment.state === 'present' && obs.service.state === 'present'
            ? classifyWebProjection(capture, partition.web, obs) : { deployment: 'unknown', service: 'unknown' };
          if (cls.deployment !== 'attempted' || cls.service === 'unknown') bad.push('cold web projection is not the intended owned generation');
          else bad.push(...webCompletionRefusals(obs, obs.deployment.value.spec.replicas));
          if (bad.length === 0) {
            bad.push(...endpointImageRefusals({ obs, digests: [receipt.digest], receipt, imageMatches: deps.imageMatches, mainName: mainContainerNameOf(partition.web.deployment.spec.template) }));
          }
          if (bad.length === 0 && typeof deps.verifyWebRollout === 'function') {
            let res;
            try { res = deps.verifyWebRollout({ digest: receipt.digest, ref: receipt.runtimeRef ?? receipt.ref }); } catch (error) { res = { ok: false, reason: String(error?.message ?? error) }; }
            if (res?.ok !== true) bad.push(`web rollout evidence refused: ${res?.reason ?? 'failed'}`);
          }
        }
      }
      if (bad.length === 0 && !partition.web) {
        const same = recheckWebCapture({ run: deps.run, capture });
        if (!same.ok) bad.push(...same.refusals.map((r) => `web changed during API-only transition: ${r}`));
      }
      if (bad.length === 0 && partition.api) {
        const api = deps.verifyApi({ partition, loaderReceipts: input.loaderReceipts });
        if (api?.ok !== true) bad.push(`API generation verification failed: ${api?.reason ?? 'failed'}`);
      }
      if (bad.length === 0) {
        const post = webControlFor('post');
        bad.push(...post.refusals);
        const postExpected = { ...expected, routeIdentity: admittedRouteIdentity, webControl: post.webControl, webServing: post.webServing };
        const gate = post.refusals.length > 0 ? null : admitEdgeBarrier({ run: deps.run, probe: deps.probe, expected: postExpected, convergence: convergenceOf(deps) });
        if (gate && !gate.ok) bad.push(...gate.refusals.map((r) => `public/terminal serving: ${r}`));
      }
      if (bad.length === 0 && typeof deps.postSwitchVerify === 'function') {
        const post = deps.postSwitchVerify({ partition, capture, plan });
        if (post && post.ok === false) bad.push(`post-switch verification: ${(post.refusals ?? ['failed']).join('; ')}`);
      }
      if (bad.length > 0) failure = bad.join('; ');
    } catch (error) {
      failure = `post-switch verification threw: ${error?.message ?? error}`;
    }
  }

  if (failure === null) {
    try { deps.writeRecovery('completed.json', { capture: publicCaptureReceipt(capture), trace }); } catch { /* recovery retained either way */ }
    return { status: 'ok', ok: true, trace, capture: publicCaptureReceipt(capture), changed };
  }
  if (!attempted) {
    // No web request was made: API/route union stays; nothing web-side to restore.
    return refused([failure], { webUntouched: safe(webUntouched) });
  }
  note('failure', { failure });
  try {
    return restoreWebGeneration({ deps, input, partition, capture, created, admittedRoute: admittedRouteIdentity, trace, failure });
  } catch (error) {
    return stopOutcome(deps, trace, [failure, `restore threw: ${error?.message ?? error}`]);
  }
}

// ---------------------------------------------------------------------------------------------
// Native adapter (constructed only by the `run-prepared` CLI; never by unit tests).
// ---------------------------------------------------------------------------------------------

const SHA40 = /^[0-9a-f]{40}$/;
const SHA256 = /^sha256:[0-9a-f]{64}$/;
export const API_COMPAT_RECEIPT_SCHEMA = 'next-e1-20.api-compat-receipt.v1';

/**
 * B4 consumption seam. An owner-private compatibility receipt (from the existing qualification custody) is the
 * ONLY way a changed API-only candidate may replace the API under a serving release-edge web. This validates exact
 * identity against the selected loader input and issues nothing; absent/stale/mismatched evidence refuses.
 * `selected` = { candidateSourceSha, loaderReceipt: { digest, runtimeRef?|ref } }.
 * @returns {{ ok: boolean, refusals: string[] }}
 */
export function validateApiCompatibilityReceipt(receipt, selected) {
  const out = [];
  const loader = selected?.loaderReceipt;
  if (!receipt || typeof receipt !== 'object') return { ok: false, refusals: ['API compatibility receipt absent'] };
  if (!loader || !SHA256.test(loader.digest ?? '')) return { ok: false, refusals: ['selected API loader input missing'] };
  const sha = selected?.candidateSourceSha;
  const runtimeRef = loader.runtimeRef ?? loader.ref;
  if (!SHA40.test(sha ?? '')) out.push('selected candidate source SHA missing');
  if (receipt.schema !== API_COMPAT_RECEIPT_SCHEMA) out.push('receipt schema differs');
  if (receipt.ownerApproved !== true) out.push('receipt is not owner approved');
  if (receipt.candidate?.sourceSha !== sha) out.push('receipt candidate source SHA differs');
  if (typeof runtimeRef !== 'string' || !runtimeRef.includes('@sha256:') || receipt.candidate?.runtimeRef !== runtimeRef) out.push('receipt immutable runtime ref differs');
  if (receipt.candidate?.loaderDigest !== loader.digest) out.push('receipt loader digest differs');
  const g02 = receipt.g02;
  if (g02?.result !== 'PASS' || g02?.native !== true || !SHA256.test(g02?.evidenceDigest ?? '') || g02?.sourceSha !== sha) {
    out.push('receipt lacks native G02 PASS evidence for the candidate');
  }
  if (receipt.provenance?.artifactDigest !== loader.digest || receipt.provenance?.sourceSha !== sha) out.push('receipt artifact provenance differs');
  return { ok: out.length === 0, refusals: out };
}

export const API_COMPAT_RECEIPT_FILE = 'api-compat-receipt.json';
const RECEIPT_MAX_BYTES = 64 * 1024;

export function privateDirRefusals(dir, label, { lstat }) {
  let st;
  try { st = lstat(dir); } catch { return [`${label} is missing or unreadable`]; }
  const out = [];
  if (st.isSymbolicLink()) out.push(`${label} is a symlink`);
  else if (!st.isDirectory()) out.push(`${label} is not a directory`);
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) out.push(`${label} has a foreign owner`);
  if ((st.mode & 0o777) !== 0o700) out.push(`${label} mode is not 0700`);
  return out;
}

/**
 * Owner-private compatibility receipt custody, shared by install and qualification. Validates the fixed root, the
 * selected directory (the root or a direct child) and the file against owner, type, mode and symlink constraints.
 * Absent file is `{ok:true, receipt:null}` (the caller decides whether one is required). Issues nothing.
 */
export function loadApiCompatibilityReceipt({ dir, home = homedir(), lstat = lstatSync, readFile = readFileSync } = {}) {
  const root = join(home, ...EDGE_RECOVERY_ROOT_SEGMENTS);
  if (typeof dir !== 'string' || !isAbsolute(dir)) return { ok: false, receipt: null, refusals: ['receipt directory is not an absolute path'] };
  const target = resolve(dir);
  if (target !== root && dirname(target) !== root) return { ok: false, receipt: null, refusals: [`receipt directory must be ${root} or its direct child`] };
  const refusals = privateDirRefusals(root, 'receipt root', { lstat });
  if (target !== root) refusals.push(...privateDirRefusals(target, 'receipt directory', { lstat }));
  if (refusals.length > 0) return { ok: false, receipt: null, refusals };
  const file = join(target, API_COMPAT_RECEIPT_FILE);
  let st;
  try { st = lstat(file); } catch (error) {
    if (error?.code === 'ENOENT') return { ok: true, receipt: null, refusals: [] };
    return { ok: false, receipt: null, refusals: ['receipt file is unreadable'] };
  }
  if (st.isSymbolicLink() || !st.isFile()) return { ok: false, receipt: null, refusals: ['receipt file is not a regular file'] };
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return { ok: false, receipt: null, refusals: ['receipt file has a foreign owner'] };
  if ((st.mode & 0o777) !== 0o600) return { ok: false, receipt: null, refusals: ['receipt file mode is not 0600'] };
  if (st.size > RECEIPT_MAX_BYTES) return { ok: false, receipt: null, refusals: ['receipt file is too large'] };
  try { return { ok: true, receipt: JSON.parse(readFile(file, 'utf8')), refusals: [] }; } catch {
    return { ok: false, receipt: null, refusals: ['receipt file is not valid JSON'] };
  }
}

/**
 * Read-only fence used by install.sh under the edge lock before any migration, credential or deployment mutation.
 * Uses the same requirement function and receipt validator as the engine, which revalidates before its own effects.
 * @returns {{ok: boolean, refusals: string[], required: boolean}}
 */
export function preflightApiCompatibility({ deps, selectedFamilies, loaderReceipts, loadReceipt, candidateSourceSha }) {
  if (!selectedFamilies.has('api')) return { ok: true, refusals: [], required: false };
  const obs = observeWebObjects(deps.run);
  const unreadable = Object.entries(obs).filter(([, o]) => o.state === 'unreadable').map(([k]) => `web ${k} unreadable`);
  if (unreadable.length > 0) return { ok: false, refusals: unreadable, required: false };
  const hasDep = obs.deployment.state === 'present';
  const hasSvc = obs.service.state === 'present';
  let webMode; let webProfile;
  if (!hasDep && !hasSvc) webMode = 'cold';
  else if (hasDep && hasSvc) { webMode = 'warm'; webProfile = webServingProfile(obs.deployment.value?.spec?.template); }
  else return { ok: false, refusals: ['mixed warm state: only one of web Deployment and Service exists'], required: false };
  const apiGeneration = deps.apiGenerationState({ loaderReceipts });
  const need = apiCompatibilityRequirement({
    apiSelected: true, webSelected: selectedFamilies.has('web'), webMode, webProfile, apiGeneration,
  });
  if (need.refusals.length > 0) return { ok: false, refusals: need.refusals, required: false };
  if (!need.required) return { ok: true, refusals: [], required: false };
  const loaded = loadReceipt();
  if (!loaded.ok) return { ok: false, refusals: loaded.refusals.map((r) => `API replacement unavailable under serving web: ${r}`), required: true };
  const res = validateApiCompatibilityReceipt(loaded.receipt, { candidateSourceSha, loaderReceipt: loaderReceipts?.api });
  return res.ok ? { ok: true, refusals: [], required: true }
    : { ok: false, refusals: res.refusals.map((r) => `API replacement unavailable under serving web: ${r}`), required: true };
}

function assertRecoveryDir(dir, { home, lstat }) {
  const root = join(home, ...EDGE_RECOVERY_ROOT_SEGMENTS);
  if (typeof dir !== 'string' || !isAbsolute(dir) || dirname(resolve(dir)) !== root) {
    throw edgeRefusal(`recovery directory must be a direct child of ${root}`);
  }
  const st = lstat(dir);
  if (!st.isDirectory() || st.isSymbolicLink()) throw edgeRefusal('recovery directory is not a real directory');
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) throw edgeRefusal('recovery directory has a foreign owner');
  if ((st.mode & 0o777) !== 0o700) throw edgeRefusal('recovery directory mode is not 0700');
}

/**
 * @param {{
 *   recoveryDir: string, loaderReceiptsFile: string,
 *   exec?: Function, probe?: Function, verifyFd9?: Function, home?: string,
 *   writeFile?: Function, chmod?: Function, lstat?: Function,
 *   apiCompatibilityReceipt?: object, candidateSourceSha?: string, sleep?: Function, verifyApiGeneration?: Function,
 *   verifyApiRollout?: Function, inspectNode?: Function, acceptedIds?: Function,
 * }} options
 */
export function createReleaseEdgeDependencies(options) {
  const exec = options.exec ?? runPlatformCommand;
  const home = options.home ?? homedir();
  const lstat = options.lstat ?? lstatSync;
  const write = options.writeFile ?? writeFileSync;
  const chmod = options.chmod ?? chmodSync;
  if (options.readOnly !== true) assertRecoveryDir(options.recoveryDir, { home, lstat });
  const kubectl = (args, extra = {}) => exec('kubectl', ['--context', EDGE_CONTEXT, ...args], extra);
  // The engine's reads always pass through the fixed-context wrapper.
  const run = (command, args, extra) => {
    if (command !== 'kubectl' || args[0] !== '--context' || args[1] !== EDGE_CONTEXT) {
      throw edgeRefusal('adapter refuses any command other than kubectl on the fixed release context');
    }
    return exec(command, args, extra);
  };
  // Missing/failed native transport always refuses: the factory's probe throws, observeDataPlane records a failure.
  const probe = options.probe ?? createNativeEdgeProbe({ run });
  const outcome = (res) => ({ ok: res?.ok === true && res.status === 0, reason: String(res?.stderr ?? '').trim().slice(0, 300) });
  const objectJson = (doc) => ({ input: JSON.stringify(doc) });
  const lockScript = join(dirname(fileURLToPath(import.meta.url)), 'edge-route-lock.sh');

  return {
    run,
    probe,
    assertLockHeld() {
      const verify = options.verifyFd9 ?? (() => spawnSync('bash', [lockScript, '--verify-fd9'], {
        stdio: ['ignore', 'pipe', 'pipe', 'ignore', 'ignore', 'ignore', 'ignore', 'ignore', 'ignore', 9],
      }));
      const res = verify();
      if (!res || res.status !== 0) throw edgeRefusal('edge lock is not held on inherited FD 9');
    },
    writeRecovery(name, value) {
      if (!/^[a-z0-9][a-z0-9.-]*\.json$/.test(name)) throw edgeRefusal('invalid recovery file name');
      const file = join(options.recoveryDir, name);
      write(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
      chmod(file, 0o600);
    },
    applyObject: (doc) => outcome(kubectl(['apply', '-f', '-'], objectJson(doc))),
    createObject: (doc) => outcome(kubectl(['create', '-f', '-'], objectJson(doc))),
    patchObject: ({ kind, name, ops }) => {
      if (name !== WEB_NAME || !['service', 'deployment'].includes(kind)) throw edgeRefusal('adapter patches only the game-web Service/Deployment');
      return outcome(kubectl(['-n', EDGE_NAMESPACE, 'patch', kind, name, '--type=json', '-p', JSON.stringify(ops)]));
    },
    waitRollout: ({ name }) => outcome(kubectl(['-n', EDGE_NAMESPACE, 'rollout', 'status', `deployment/${name}`, '--timeout=300s'])),
    verifyApi({ loaderReceipts }) {
      try {
        if (options.verifyApiRollout) return options.verifyApiRollout({ loaderReceipts });
        verifySelectedReleaseRollouts({ selected: 'api', loaderReceiptsJsonPath: options.loaderReceiptsFile });
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: String(error?.message ?? error) };
      }
    },
    inspectArtifact({ ref, digest, node }) {
      try {
        const id = (options.inspectNode ?? ((r, n) => inspectKindImageOnNode('release', r, n)))(ref, node);
        return { ok: id != null && [id.targetDigest, id.manifestDigest, id.configId].includes(digest) };
      } catch { return { ok: false }; }
    },
    imageMatches({ imageID, digest, node, receipt }) {
      try {
        const accepted = (options.acceptedIds ?? ((ref) => collectAcceptedReleaseImageIds(ref, exec)))(receipt?.runtimeRef ?? receipt?.ref);
        return matchesRuntimeImageDigest({ profileId: 'release', node, observedDigest: digestFromPodImageId(imageID), expectedDigest: digest, acceptedIds: accepted });
      } catch { return false; }
    },
    sleep: options.sleep ?? ((ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }),
    verifyWebRollout({ digest, ref }) {
      try {
        const accepted = (options.acceptedIds ?? ((r) => collectAcceptedReleaseImageIds(r, exec)))(ref);
        if (!accepted.includes(digest)) return { ok: false, reason: 'web digest is not an accepted runtime identity' };
        (options.verifyRollout ?? verifyDeploymentRolloutExecution)(exec, EDGE_CONTEXT, EDGE_NAMESPACE, WEB_NAME, digest, accepted);
        return { ok: true };
      } catch (error) { return { ok: false, reason: String(error?.message ?? error).slice(0, 300) }; }
    },
    /**
     * Admitted API generation from rollout evidence (Deployment/ReplicaSet/Pod ownership, main named container,
     * runtime identity), never from a Deployment annotation alone. A selected API uses its loader receipt; a
     * web-only selection observes the existing API (no receipt exists; the live annotation is then verified
     * against the running pods and accepted runtime ids, and nothing is installed).
     */
    verifiedApiGeneration({ receipt }) {
      const need = (obs, what) => { if (obs.state !== 'present') throw edgeRefusal(`${what} ${obs.state}`); return obs.value; };
      const dep = need(readKubectlJson(run, ['-n', EDGE_NAMESPACE, 'get', 'deployment', 'game-api', '--ignore-not-found']), 'API Deployment');
      const svc = need(readKubectlJson(run, ['-n', EDGE_NAMESPACE, 'get', 'service', 'game-api', '--ignore-not-found']), 'API Service');
      const selector = svc.spec?.selector;
      const containerName = dep.spec?.template?.spec?.containers?.[0]?.name;
      const digest = receipt ? receipt.digest : dep.spec?.template?.metadata?.annotations?.[DEPLOYMENT_IMAGE_ID_ANNOTATION];
      const ref = receipt ? (receipt.runtimeRef ?? receipt.ref) : dep.spec?.template?.spec?.containers?.[0]?.image;
      if (!selector || !containerName || !digest || !ref) throw edgeRefusal('API selector, main container or expected digest missing');
      const accepted = (options.acceptedIds ?? ((r) => collectAcceptedReleaseImageIds(r, exec)))(ref);
      if (!accepted.includes(digest)) throw edgeRefusal('API digest is not an accepted runtime identity');
      (options.verifyRollout ?? verifyDeploymentRolloutExecution)(exec, EDGE_CONTEXT, EDGE_NAMESPACE, 'game-api', digest, accepted);
      const arg = Object.entries(selector).map(([k, v]) => `${k}=${v}`).join(',');
      const pods = need(readKubectlJson(run, ['-n', EDGE_NAMESPACE, 'get', 'pods', '-l', arg]), 'API pods');
      return {
        selector, digest, containerName, receipt: receipt ?? null,
        pods: (pods.items ?? []).filter((p) => typeof p.metadata?.deletionTimestamp !== 'string').map((p) => ({ uid: p.metadata.uid, name: p.metadata.name })),
      };
    },
    buildExpected({ partition, loaderReceipts, routeDocument }) {
      const need = (obs, what) => { if (obs.state !== 'present') throw edgeRefusal(`${what} ${obs.state}`); return obs.value; };
      need(readKubectlJson(run, ['-n', EDGE_NAMESPACE, 'get', 'gateways.gateway.networking.k8s.io', 'lab-edge', '--ignore-not-found']), 'Gateway lab-edge');
      const api = this.verifiedApiGeneration({ receipt: partition.api ? loaderReceipts?.api : null });
      const accepted = (options.acceptedIds ?? ((r) => collectAcceptedReleaseImageIds(r, exec)))(api.receipt ? (api.receipt.runtimeRef ?? api.receipt.ref) : null);
      return {
        routeDocument,
        controllerName: EDGE_CONTROLLER_NAME,
        apiService: { name: 'game-api', port: 3001, selector: api.selector },
        apiReceipt: api.receipt,
        admittedApiPods: api.pods.map((p) => ({ uid: p.uid, name: p.name, imageDigest: api.digest, containerName: api.containerName })),
        imageMatches: ({ imageID, digest, node }) => matchesRuntimeImageDigest({ profileId: 'release', node, observedDigest: digestFromPodImageId(imageID), expectedDigest: digest, acceptedIds: accepted }),
      };
    },
    // Fail closed. The empty-digest-set mechanism is gone: a changed API-only candidate needs a validated
    // owner-private compatibility receipt (B4); web-only needs the existing API verified by rollout evidence and
    // answering the direct v1 probe. A 401, an annotation or a compile result never certifies anything.
    /**
     * 'unchanged' only when the live game-api Deployment passes rollout evidence (ownership chain, main container,
     * running pod identity) against the candidate loader receipt; an annotation alone never counts.
     * 'changed' for any readable mismatch; 'absent' when no Deployment; 'unverified' when unreadable.
     */
    apiGenerationState({ loaderReceipts }) {
      const live = readKubectlJson(run, ['-n', EDGE_NAMESPACE, 'get', 'deployment', 'game-api', '--ignore-not-found']);
      if (live.state === 'absent') return 'absent';
      if (live.state !== 'present') return 'unverified';
      const receipt = loaderReceipts?.api;
      const ref = receipt?.runtimeRef ?? receipt?.ref;
      if (!receipt?.digest || !ref) return 'unverified';
      try {
        const accepted = (options.acceptedIds ?? ((r) => collectAcceptedReleaseImageIds(r, exec)))(ref);
        if (!accepted.includes(receipt.digest)) return 'changed';
        (options.verifyRollout ?? verifyDeploymentRolloutExecution)(exec, EDGE_CONTEXT, EDGE_NAMESPACE, 'game-api', receipt.digest, accepted);
        return 'unchanged';
      } catch { return 'changed'; }
    },
    certifyCompatibility({ partition, loaderReceipts }) {
      const apiGeneration = partition.api ? this.apiGenerationState({ loaderReceipts }) : null;
      let candidateApiCertified = false;
      if (partition.api) {
        candidateApiCertified = validateApiCompatibilityReceipt(options.apiCompatibilityReceipt, {
          candidateSourceSha: options.candidateSourceSha, loaderReceipt: loaderReceipts?.api,
        }).ok;
      }
      let existingApiCompatible = false;
      if (partition.web && !partition.api && typeof probe === 'function') {
        try {
          this.verifiedApiGeneration({ receipt: null });
          const r = probe({ target: 'direct-api', method: 'GET', path: DEFAULT_PROBE_PATHS.v1, headers: {} });
          existingApiCompatible = r?.status === 401 && lower(r.headers)[WEB_PROTOCOL_HEADER] === WEB_PROTOCOL_VALUE;
        } catch { existingApiCompatible = false; }
      }
      return { candidateApiCertified, existingApiCompatible, apiGeneration };
    },
  };
}

function sha256File(file) {
  return `sha256:${createHash('sha256').update(readFileSync(file)).digest('hex')}`;
}

/** CLI: run-prepared <edge.apply.yaml> <loader-receipts.json> <selected> <route.yaml> <recovery_dir> */
function candidateShaFrom(env) {
  const sha = env.OFFSCREEN_EDGE_CANDIDATE_SOURCE_SHA;
  return SHA40.test(sha ?? '') ? sha : null;
}

function apiReceiptLoader(env, overrides) {
  const home = overrides.home ?? homedir();
  const dir = env.OFFSCREEN_EDGE_API_COMPAT_DIR ?? join(home, ...EDGE_RECOVERY_ROOT_SEGMENTS);
  return () => loadApiCompatibilityReceipt({ dir, home, ...overrides.receiptIo });
}

function preflightCli(argv, env, overrides) {
  const [, receiptsFile, selected] = argv;
  if (argv.length !== 3 || !receiptsFile || !selected) {
    process.stderr.write('usage: edge-transition.mjs preflight-api-compat <loader-receipts.json> <selected>\n');
    return 2;
  }
  try {
    if (env.OFFSCREEN_EDGE_CONTEXT !== EDGE_CONTEXT) throw edgeRefusal(`explicit context ${EDGE_CONTEXT} is required`);
    if (env.OFFSCREEN_EDGE_RECEIPTS_SHA256 !== sha256File(receiptsFile)) throw edgeRefusal('OFFSCREEN_EDGE_RECEIPTS_SHA256 does not match the loader receipts');
    const selectedFamilies = parseReleaseImageSelection(selected);
    const loaderReceipts = parseLoaderReceiptMap(JSON.parse(readFileSync(receiptsFile, 'utf8')));
    const deps = (overrides.createDeps ?? createReleaseEdgeDependencies)({ readOnly: true, loaderReceiptsFile: receiptsFile, ...overrides.options });
    const result = preflightApiCompatibility({
      deps, selectedFamilies, loaderReceipts, loadReceipt: apiReceiptLoader(env, overrides), candidateSourceSha: candidateShaFrom(env),
    });
    process.stdout.write(`${JSON.stringify({ status: result.ok ? 'admitted' : 'refused', receiptRequired: result.required, reasons: result.refusals })}\n`);
    return result.ok ? 0 : 1;
  } catch (error) {
    process.stderr.write(`Refusing API compatibility preflight: ${error?.message ?? error}\n`);
    return 1;
  }
}

export function runPreparedCli(argv, env = process.env, overrides = {}) {
  if (argv[0] === 'preflight-api-compat') return preflightCli(argv, env, overrides);
  const [command, prepared, receiptsFile, selected, routeFile, recoveryDir] = argv;
  if (command !== 'run-prepared' || !prepared || !receiptsFile || !selected || !routeFile || !recoveryDir || argv.length !== 6) {
    process.stderr.write('usage: edge-transition.mjs run-prepared <edge.apply.yaml> <loader-receipts.json> <selected> <route.yaml> <recovery_dir>\n');
    return 2;
  }
  try {
    if (env.OFFSCREEN_EDGE_CONTEXT !== EDGE_CONTEXT) throw edgeRefusal(`explicit context ${EDGE_CONTEXT} is required`);
    const hashes = [
      ['OFFSCREEN_EDGE_PREPARED_SHA256', prepared], ['OFFSCREEN_EDGE_RECEIPTS_SHA256', receiptsFile], ['OFFSCREEN_EDGE_ROUTE_SHA256', routeFile],
    ];
    const observedHashes = {};
    for (const [name, file] of hashes) {
      const actual = sha256File(file);
      if (env[name] !== actual) throw edgeRefusal(`${name} does not match ${file}`);
      observedHashes[name] = actual;
    }
    const selectedFamilies = parseReleaseImageSelection(selected);
    const documents = parseWorkloadDocuments(readFileSync(prepared, 'utf8'));
    const loaderReceipts = parseLoaderReceiptMap(JSON.parse(readFileSync(receiptsFile, 'utf8')));
    const routeDocument = parseYaml(readFileSync(routeFile, 'utf8'));
    // The same owner-private receipt contract as qualification; absent evidence leaves the fence closed.
    const receiptLoad = selectedFamilies.has('api') ? apiReceiptLoader(env, overrides)() : { ok: true, receipt: null };
    if (!receiptLoad.ok) throw edgeRefusal(`API compatibility receipt custody: ${receiptLoad.refusals.join('; ')}`);
    const deps = (overrides.createDeps ?? createReleaseEdgeDependencies)({
      recoveryDir, loaderReceiptsFile: receiptsFile,
      apiCompatibilityReceipt: receiptLoad.receipt ?? undefined, candidateSourceSha: candidateShaFrom(env) ?? undefined, ...overrides.options,
    });
    deps.writeRecovery('input-hashes.json', observedHashes);
    const result = runPreparedEdgeTransition({ documents, selectedFamilies, loaderReceipts, routeDocument }, deps);
    process.stdout.write(`${JSON.stringify({ status: result.status, reasons: result.reasons ?? [], recoveryDir })}\n`);
    return result.ok ? 0 : result.status === 'stopped' ? 3 : 1;
  } catch (error) {
    process.stderr.write(`Refusing edge transition: ${error?.message ?? error}\n`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = runPreparedCli(process.argv.slice(2));
}
