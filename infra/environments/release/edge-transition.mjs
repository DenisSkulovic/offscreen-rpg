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
import { isDeepStrictEqual } from 'node:util';

export const EDGE_CONTEXT = 'kind-offscreen-release';
export const EDGE_NAMESPACE = 'lab-edge';
export const EDGE_ROUTE_NAME = 'game-edge-routes';
export const EDGE_MARKER_HEADER = 'x-offscreen-edge-route';
export const EDGE_MARKER_VALUE = 'game-api-e1';
export const WEB_PROTOCOL_HEADER = 'x-offscreen-web-protocol';
export const WEB_PROTOCOL_VALUE = '1';

export const DEFAULT_PROBE_PATHS = Object.freeze({
  terminal: '/api/terminal-auth/consent',
  v1: '/api/web/v1/session',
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

/** Defaults-insensitive projection of an HTTPRoute for exact comparison. */
function projectRoute(route) {
  const spec = route?.spec ?? {};
  const parents = (spec.parentRefs ?? []).map((p) => ({
    name: p.name,
    namespace: p.namespace ?? route?.metadata?.namespace,
    sectionName: p.sectionName ?? null,
  }));
  const rules = (spec.rules ?? []).map((rule) => ({
    matches: (rule.matches ?? []).map((m) => ({
      type: m.path?.type ?? 'PathPrefix',
      value: m.path?.value ?? '/',
      extra: Object.keys(m).filter((k) => k !== 'path'),
    })),
    filters: rule.filters ?? [],
    backends: (rule.backendRefs ?? []).map((b) => ({
      name: b.name,
      port: b.port,
      namespace: b.namespace ?? route?.metadata?.namespace,
      kind: b.kind ?? 'Service',
      filters: b.filters ?? [],
    })),
  }));
  return { hostnames: spec.hostnames ?? [], parents, rules };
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
  if (!selector || Object.keys(selector).length === 0) refusals.push('expected API selector missing');
  if (!Array.isArray(expected.admittedApiPods) || expected.admittedApiPods.length === 0) {
    refusals.push('admitted API pod evidence missing');
  }
  for (const [key, obs] of Object.entries(snapshot)) {
    if (obs.state === 'unreadable') refusals.push(`${key} unreadable: ${obs.reason}`);
  }
  if (snapshot.routes.state === 'absent') refusals.push('HTTPRoute list absent');
  if (snapshot.gateway.state === 'absent') refusals.push(`Gateway ${gatewayName} absent`);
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
  const allowed = expected.allowedForeignRoutes ?? [];
  for (const other of routes) {
    if (other === live) continue;
    const id = `${other?.metadata?.namespace}/${other?.metadata?.name}`;
    if (!attachesToGateway(other, gatewayName, listener)) continue;
    if (allowed.some((a) => a.namespace === other.metadata.namespace && a.name === other.metadata.name)) continue;
    const otherPaths = (other.spec?.rules ?? []).flatMap((r) => (r.matches ?? []).map((m) => m.path?.value ?? '/'));
    const mine = want.rules.flatMap((r) => r.matches.map((m) => m.value));
    if (otherPaths.length === 0 || otherPaths.some((p) => mine.some((q) => pathsOverlap(p, q)))) {
      refusals.push(`foreign route ${id} overlaps attached listener`);
    }
  }

  // Gateway listener and programmed state, current generation.
  const gw = snapshot.gateway.value;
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
    if (parent.controllerName !== controller) refusals.push('route parent controller is not the intended controller');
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
      const digests = (pod.status?.containerStatuses ?? []).map((c) => c.imageID ?? '');
      if (!digests.some((id) => id.endsWith(adm.imageDigest) && adm.imageDigest)) {
        refusals.push(`pod ${ref.uid} image differs from admitted digest`);
      }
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
 */
export function observeDataPlane(probe, paths = DEFAULT_PROBE_PATHS) {
  const spoof = { [EDGE_MARKER_HEADER]: EDGE_MARKER_VALUE, [WEB_PROTOCOL_HEADER]: WEB_PROTOCOL_VALUE };
  const go = (target, path, headers = {}) => {
    try {
      const r = probe({ target, method: 'GET', path, headers });
      return { status: r?.status ?? null, headers: lower(r?.headers), error: null };
    } catch (error) {
      return { status: null, headers: {}, error: String(error?.message ?? error) };
    }
  };
  return {
    paths,
    directApiTerminal: go('direct-api', paths.terminal),
    directWebTerminal: go('direct-web', paths.terminal, spoof),
    edgeTerminal: go('edge', paths.terminal),
    directApiV1: go('direct-api', paths.v1),
    directWebV1: go('direct-web', paths.v1, spoof),
    edgeV1: go('edge', paths.v1),
    edgeUnknown: go('edge', paths.unknown, spoof),
    edgeNearTerminal: go('edge', paths.nearTerminal, spoof),
    edgeNearV1: go('edge', paths.nearV1, spoof),
  };
}

const markerOk = (r) => r.headers[EDGE_MARKER_HEADER] === EDGE_MARKER_VALUE;
const markerAbsent = (r) => !(EDGE_MARKER_HEADER in r.headers);
const protocolOk = (r) => r.headers[WEB_PROTOCOL_HEADER] === WEB_PROTOCOL_VALUE;

/** @param {ReturnType<typeof observeDataPlane>} d */
export function evaluateDataPlane(d) {
  const refusals = [];
  for (const [key, r] of Object.entries(d)) {
    if (key === 'paths') continue;
    if (r.error || typeof r.status !== 'number') refusals.push(`${key} probe failed`);
  }
  if (refusals.length > 0) return refusals;
  // Terminal consent: direct API 401, edge 401 + marker, old web carries no marker (even with spoofed request header).
  if (d.directApiTerminal.status !== 401) refusals.push('direct API terminal status is not 401');
  if (!markerAbsent(d.directApiTerminal)) refusals.push('direct API terminal already carries marker');
  if (d.edgeTerminal.status !== 401) refusals.push('edge terminal status is not 401');
  if (!markerOk(d.edgeTerminal)) refusals.push('edge terminal lacks exact marker');
  if (d.edgeTerminal.status !== d.directApiTerminal.status) refusals.push('edge terminal status differs from direct API');
  if (!markerAbsent(d.directWebTerminal)) refusals.push('old web terminal carries marker');
  // v1: protocol header only the API emits, plus marker only through the edge route.
  if (d.directApiV1.status !== 401 || !protocolOk(d.directApiV1)) refusals.push('direct API v1 is not 401 with protocol');
  if (!markerAbsent(d.directApiV1)) refusals.push('direct API v1 already carries marker');
  if (d.edgeV1.status !== 401) refusals.push('edge v1 status is not 401');
  if (!markerOk(d.edgeV1)) refusals.push('edge v1 lacks exact marker');
  if (!protocolOk(d.edgeV1)) refusals.push('edge v1 lacks protocol (not served by intended workload)');
  if (!markerAbsent(d.directWebV1) || protocolOk(d.directWebV1)) refusals.push('old web v1 carries marker or protocol');
  // Unknown and near-prefix paths never carry the marker, spoofed request header notwithstanding.
  for (const key of ['edgeUnknown', 'edgeNearTerminal', 'edgeNearV1']) {
    if (!markerAbsent(d[key])) refusals.push(`${key} carries marker`);
  }
  return refusals;
}

/**
 * Full gate: route/endpoint facts AND data-plane barrier. Any failure refuses; no status-only success.
 * @param {{run: Function, probe: Function, expected: object}} input
 */
export function admitEdgeBarrier({ run, probe, expected }) {
  const snapshot = observeEdgeState(run, expected);
  const refusals = evaluateEdgeState(snapshot, expected);
  let dataPlane = null;
  if (typeof probe !== 'function') {
    refusals.push('data-plane probe provider missing');
  } else {
    dataPlane = observeDataPlane(probe, expected.probePaths ?? DEFAULT_PROBE_PATHS);
    refusals.push(...evaluateDataPlane(dataPlane));
  }
  return { ok: refusals.length === 0, refusals, snapshot, dataPlane };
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
