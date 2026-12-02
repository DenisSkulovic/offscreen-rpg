import {
  WebOwnerInactive,
  type OwnerCapture,
  type OwnerFence,
  type OwnerRef,
} from './web-owner';

/**
 * Guarded protected browser transport (NEXT-E1 INTERFACES E / E1).
 *
 * - `webFetch`: ordinary capture-bound request. Never adopts a tag, never stores
 *   anything, never retries, never falls back to an unguarded path.
 * - `revalidateOwner`: observational expected-tag GET bootstrap, no effect.
 * - `runOwnerLifecycle`: the single document-local transition-only permit for
 *   cookie-changing actions (renew, sign-out, staff enter/exit).
 *
 * Wire names mirror apps/api/src/modules/auth/web-v1-protocol.ts.
 */
export const WEB_V1_PREFIX = '/api/web/v1';
export const WEB_V1_PROTOCOL_HEADER = 'X-Offscreen-Web-Protocol';
export const WEB_V1_OWNER_HEADER = 'X-Offscreen-Owner';
const WEB_V1_SSE_TAG_PARAM = 'ownerTag';

export const WEB_FETCH_DEFAULT_TIMEOUT_MS = 10_000;
export const WEB_LIFECYCLE_TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 8 * 1024 * 1024;

/* ---------------------------------- errors --------------------------------- */

export class WebOwnerChanged extends Error {
  readonly code = 'web_owner_changed';
  constructor() {
    super('Private owner changed');
    this.name = 'WebOwnerChanged';
  }
}

export class WebOwnerDenied extends Error {
  readonly code = 'web_owner_denied';
  constructor() {
    super('Private owner is no longer authorized');
    this.name = 'WebOwnerDenied';
  }
}

/** Missing/invalid marker, absent/foreign owner header, protocol refusal. Owner is suspended. */
export class WebProtocolError extends Error {
  readonly code = 'web_protocol_error';
  constructor(message = 'Guarded web protocol response was not valid') {
    super(message);
    this.name = 'WebProtocolError';
  }
}

/** Network, timeout or marked 503. Owner is suspended; nothing was retried. */
export class WebTransportUnavailable extends Error {
  readonly code = 'web_transport_unavailable';
  readonly cause_: 'timeout' | 'network' | 'unavailable';
  constructor(cause: 'timeout' | 'network' | 'unavailable') {
    super('Guarded web request unavailable');
    this.name = 'WebTransportUnavailable';
    this.cause_ = cause;
  }
}

export class WebLifecycleBusy extends Error {
  readonly code = 'web_lifecycle_busy';
  constructor() {
    super('Another owner lifecycle action is in flight');
    this.name = 'WebLifecycleBusy';
  }
}

/**
 * Lifecycle did not succeed. `settled` true: a complete response arrived, so
 * native cookie effects are complete and an observational retry may resume the
 * same ref. `settled` false: outcome uncertain, owners stay disabled until a
 * deliberate full-document rebootstrap.
 */
export class WebLifecycleFailed extends Error {
  readonly code = 'web_lifecycle_failed';
  readonly settled: boolean;
  constructor(settled: boolean) {
    super(settled ? 'Lifecycle action failed' : 'Lifecycle outcome uncertain');
    this.name = 'WebLifecycleFailed';
    this.settled = settled;
  }
}

/* ------------------------------ provider hooks ----------------------------- */

export type LifecycleKind = 'renew' | 'sign-out' | 'staff-enter' | 'staff-exit';
export type OwnerEndReason = 'changed' | 'denied';

/**
 * Provider-owned hooks (T03). Registered per fence; this is not a current-principal
 * global. The transport never navigates, schedules or renews by itself.
 */
export interface OwnerTransportCoordinator {
  /** Document-local mounted fences (including the registering one). */
  mountedFences(): readonly OwnerFence[];
  /** After the transport retired `fence`: safe entry / neutral denied subtree. */
  ownerEnded(fence: OwnerFence, reason: OwnerEndReason): void;
  /** Hard safe navigation for a successful explicit transition. */
  navigate(destination: string): void;
  /** Start/settled channel hints; contain only the kind, never tags or tokens. */
  lifecycleHint?(kind: LifecycleKind, phase: 'start' | 'settled'): void;
}

const coordinators = new WeakMap<OwnerFence, OwnerTransportCoordinator>();

export function registerOwnerCoordinator(
  fence: OwnerFence,
  coordinator: OwnerTransportCoordinator,
): () => void {
  coordinators.set(fence, coordinator);
  return () => {
    if (coordinators.get(fence) === coordinator) coordinators.delete(fence);
  };
}

function endOwner(fence: OwnerFence, reason: OwnerEndReason): void {
  fence.retire();
  try {
    coordinators.get(fence)?.ownerEnded(fence, reason);
  } catch {
    // Presentation failure must not unretire or leak the owner.
  }
}

/**
 * Narrow D08 fixture entry to the existing coordinator notifier. Asserts the capture is
 * current and player-purpose, then ends the owner exactly like webFetch does. No registry,
 * callback or navigation of its own.
 */
export function endD08Owner(
  capture: OwnerCapture,
  reason: OwnerEndReason,
): void {
  capture.fence.assertCurrent(capture);
  if (capture.ref.purpose !== 'player') throw new WebOwnerInactive();
  endOwner(capture.fence, reason);
}

/** Fences whose cookie outcome is unknown: never resumed in this document. */
const cookieUncertain = new WeakSet<OwnerFence>();

export function isOwnerCookieUncertain(fence: OwnerFence): boolean {
  return cookieUncertain.has(fence);
}

/* ------------------------------ route admission ---------------------------- */

type RouteRow = readonly [method: 'GET' | 'POST' | 'PUT', template: string, purpose: 'player' | 'staff'];

/** Ordinary rows of the exact alias map (bootstrap/lifecycle/stream are separate paths). */
const ORDINARY_ROUTES: readonly RouteRow[] = [
  ['GET', '/stories', 'player'],
  ['GET', '/stories/:id', 'player'],
  ['GET', '/stories/:id/settings', 'player'],
  ['GET', '/stories/:id/history', 'player'],
  ['GET', '/stories/:id/scenes/:sequence', 'player'],
  ['GET', '/stories/:id/resolutions/:operationId/receipt', 'player'],
  ['GET', '/stories/launch/:operationId', 'player'],
  ['PUT', '/stories/launch/:operationId', 'player'],
  ['GET', '/stories/presets/catalogue', 'player'],
  ['GET', '/stories/presets', 'player'],
  ['PUT', '/stories/presets/:presetId', 'player'],
  ['PUT', '/stories/:id/start', 'player'],
  ['PUT', '/stories/:id/forks/:forkId', 'player'],
  ['PUT', '/stories/:id/resolutions/:operationId', 'player'],
  ['PUT', '/stories/:id/controls/:operationId', 'player'],
  ['PUT', '/stories/:id/retries/:retryId', 'player'],
  ['PUT', '/stories/:id/settings/:operationId', 'player'],
  ['PUT', '/stories/:id/actions/:operationId', 'player'],
  ['PUT', '/stories/:id/activity-controls/:operationId', 'player'],
  ['PUT', '/stories/:id/action-execution-controls/:operationId', 'player'],
  ['PUT', '/stories/:id/accepted-plan-controls/:operationId', 'player'],
  ['GET', '/drafts', 'player'],
  ['GET', '/drafts/:id', 'player'],
  ['GET', '/drafts/:draftId/openings/latest', 'player'],
  ['GET', '/drafts/:draftId/openings/catalogue', 'player'],
  ['PUT', '/drafts/:id', 'player'],
  ['PUT', '/drafts/:draftId/openings/:id', 'player'],
  ['GET', '/storytellers', 'player'],
  ['GET', '/terminal-auth/pairings/:id/consent', 'player'],
  ['POST', '/terminal-auth/pairings/:id/approve', 'player'],
  ['GET', '/admin/players', 'staff'],
  ['GET', '/admin/players/:playerId', 'staff'],
  ['GET', '/admin/players/:playerId/campaigns', 'staff'],
  ['GET', '/admin/campaigns/:campaignId/operations', 'staff'],
  ['GET', '/admin/operations/:operationId', 'staff'],
  ['GET', '/admin/usage/status', 'staff'],
  ['GET', '/admin/staff/:staffId/access', 'staff'],
  ['GET', '/admin/audit', 'staff'],
  ['GET', '/admin/cases', 'staff'],
  ['GET', '/admin/cases/:caseId/campaigns/:campaignId/situation', 'staff'],
  ['POST', '/admin/cases', 'staff'],
  ['PUT', '/stories/:id/chamber', 'player'],
  ['PUT', '/stories/:id/responses/:operationId', 'player'],
  ['GET', '/chamber-tools/stories/:id', 'player'],
  ['GET', '/chamber-tools/qa/cases', 'player'],
  ['GET', '/chamber-tools/qa/runs', 'player'],
  ['GET', '/chamber-tools/qa/runs/:runId', 'player'],
  ['GET', '/chamber-tools/qa/runs/:runId/evidence', 'player'],
  ['PUT', '/chamber-tools/qa/runs/:runId', 'player'],
  ['PUT', '/chamber-tools/qa/runs/:runId/stages/:stageId', 'player'],
  ['PUT', '/chamber-tools/qa/runs/:runId/finalization', 'player'],
  ['GET', '/chamber-tools/lab/commands', 'player'],
  ['GET', '/chamber-tools/lab/scenarios', 'player'],
  ['GET', '/chamber-tools/lab/runs/:runId', 'player'],
  ['PUT', '/chamber-tools/lab/runs', 'player'],
  ['PUT', '/chamber-tools/lab/runs/:runId/commands/:commandId', 'player'],
  ['PUT', '/chamber-tools/lab/runs/:runId/replay/:operationId', 'player'],
];

const SAFE_RAW_SEGMENT = /^[A-Za-z0-9._~%-]+$/;
// eslint-disable-next-line no-control-regex
const FORBIDDEN_DECODED = /[\u0000-\u001f\u007f%\\/]/;

function isSafeDynamicSegment(raw: string): boolean {
  if (raw.length === 0 || !SAFE_RAW_SEGMENT.test(raw)) return false;
  if (raw === '.' || raw === '..') return false;
  if (!raw.includes('%')) return true;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return false;
  }
  return decoded.length > 0 && !FORBIDDEN_DECODED.test(decoded) && !decoded.includes('.');
}

function admitOrdinary(
  method: string,
  canonicalPath: string,
  purpose: OwnerRef['purpose'],
): string {
  const queryAt = canonicalPath.indexOf('?');
  const path = queryAt === -1 ? canonicalPath : canonicalPath.slice(0, queryAt);
  const query = queryAt === -1 ? '' : canonicalPath.slice(queryAt + 1);
  if (canonicalPath.includes('#')) throw new TypeError('webFetch path must not contain a fragment');
  if (query && new URLSearchParams(query).has(WEB_V1_SSE_TAG_PARAM)) {
    throw new TypeError('webFetch never carries an owner tag in the URL');
  }
  const raw = path.split('/');
  if (raw[0] !== '' || raw.length < 2) throw new TypeError('webFetch path must be canonical');
  const segments = raw.slice(1);
  for (const row of ORDINARY_ROUTES) {
    if (row[0] !== method) continue;
    const template = row[1].split('/').slice(1);
    if (template.length !== segments.length) continue;
    const matches = template.every((t, i) =>
      t.startsWith(':') ? isSafeDynamicSegment(segments[i]!) : t === segments[i],
    );
    if (!matches) continue;
    if (row[2] !== purpose) throw new TypeError('webFetch route purpose does not match owner');
    return `${WEB_V1_PREFIX}${canonicalPath}`;
  }
  throw new TypeError('webFetch route is not an admitted ordinary guarded route');
}

/* ------------------------------ raw exchange ------------------------------- */

type RawResponse = Readonly<{
  status: number;
  statusText: string;
  headers: Headers;
  bytes: Uint8Array;
}>;

type RawResult =
  | Readonly<{ ok: true; response: RawResponse }>
  | Readonly<{ ok: false; cause: 'timeout' | 'network' | 'aborted'; headersSeen: boolean }>;

type RawRequest = Readonly<{
  url: string;
  method: string;
  headers: Headers;
  body?: BodyInit | null | undefined;
  timeoutMs: number;
  /** External abort sources (caller signal, owner suspension). */
  signals: readonly AbortSignal[];
  /** Extra abort hook registrar (owner cancellation). Returns unregister. */
  attachAbort?: (abort: () => void) => () => void;
  /** May throw (e.g. WebOwnerInactive) once headers are in. */
  onHeaders?: (response: Response) => void;
}>;

async function rawExchange(req: RawRequest): Promise<RawResult> {
  const controller = new AbortController();
  let timedOut = false;
  let external = false;
  const abortExternal = () => {
    external = true;
    controller.abort();
  };
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, req.timeoutMs);
  const listeners: Array<() => void> = [];
  for (const signal of req.signals) {
    if (signal.aborted) {
      clearTimeout(timer);
      return { ok: false, cause: 'aborted', headersSeen: false };
    }
    signal.addEventListener('abort', abortExternal, { once: true });
    listeners.push(() => signal.removeEventListener('abort', abortExternal));
  }
  const detach = req.attachAbort?.(abortExternal);
  let headersSeen = false;
  const fail = (): RawResult => ({
    ok: false,
    cause: timedOut ? 'timeout' : external ? 'aborted' : 'network',
    headersSeen,
  });
  try {
    let response: Response;
    try {
      response = await fetch(req.url, {
        method: req.method,
        headers: req.headers,
        ...(req.body != null ? { body: req.body } : {}),
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch {
      return fail();
    }
    headersSeen = true;
    try {
      req.onHeaders?.(response);
    } catch (error) {
      void response.body?.cancel().catch(() => {});
      throw error;
    }
    let buffer: ArrayBuffer;
    try {
      buffer = await response.arrayBuffer();
    } catch {
      return fail();
    }
    if (buffer.byteLength > MAX_BODY_BYTES) return { ok: false, cause: 'network', headersSeen };
    return {
      ok: true,
      response: {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
        bytes: new Uint8Array(buffer),
      },
    };
  } finally {
    clearTimeout(timer);
    detach?.();
    for (const off of listeners) off();
  }
}

/* ------------------------------ classification ----------------------------- */

type Outcome =
  | 'success' // marked 2xx, exactly one matching owner tag
  | 'domain' // marked ordinary non-owner error; surfaced to the caller
  | 'changed' // authoritative owner change or foreign replacement tag
  | 'denied' // 401
  | 'unavailable' // marked 503
  | 'protocol'; // unmarked / malformed / refusal / missing tag / redirect

const PROTOCOL_REFUSAL_CODES = new Set(['web_malformed', 'web_not_found', 'web_owner_required']);

function bodyCode(bytes: Uint8Array): string | undefined {
  if (bytes.byteLength === 0) return undefined;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (parsed && typeof parsed === 'object' && 'code' in parsed) {
      const code = (parsed as { code: unknown }).code;
      return typeof code === 'string' ? code : undefined;
    }
  } catch {
    // not JSON
  }
  return undefined;
}

type OwnerHeader = Readonly<{ kind: 'absent' } | { kind: 'one'; value: string } | { kind: 'many' }>;

function ownerHeader(headers: Headers): OwnerHeader {
  const value = headers.get(WEB_V1_OWNER_HEADER);
  if (value === null) return { kind: 'absent' };
  if (value.includes(',') || value.trim() !== value || value.length === 0) return { kind: 'many' };
  return { kind: 'one', value };
}

function classify(raw: RawResponse, tag: string): Outcome {
  if (raw.headers.get(WEB_V1_PROTOCOL_HEADER) !== '1') return 'protocol';
  const { status } = raw;
  const owner = ownerHeader(raw.headers);
  if (status >= 200 && status < 300) {
    if (owner.kind !== 'one') return 'protocol';
    return owner.value === tag ? 'success' : 'changed';
  }
  if (status === 503) return 'unavailable';
  if (status < 400) return 'protocol';
  const code = bodyCode(raw.bytes);
  if (status === 409 && code === 'web_owner_changed') return 'changed';
  if (status === 401) return 'denied';
  if (status === 428) return 'protocol';
  if ((status === 400 || status === 404) && code && PROTOCOL_REFUSAL_CODES.has(code)) {
    return 'protocol';
  }
  // Never let a replacement tag ride on an ordinary error.
  if (owner.kind === 'many') return 'protocol';
  if (owner.kind === 'one' && owner.value !== tag) return 'changed';
  return 'domain';
}

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

function rebuild(raw: RawResponse): Response {
  return new Response(NULL_BODY_STATUSES.has(raw.status) ? null : (raw.bytes as unknown as BodyInit), {
    status: raw.status,
    statusText: raw.statusText,
    headers: raw.headers,
  });
}

/* --------------------------------- webFetch -------------------------------- */

export type WebFetchInit = Readonly<{
  method?: 'GET' | 'POST' | 'PUT';
  headers?: HeadersInit;
  body?: BodyInit | null;
  signal?: AbortSignal;
  timeoutMs?: number;
}>;

/**
 * Ordinary capture-bound guarded fetch. `canonicalPath` is the suffix under
 * `/api/web/v1` (e.g. `/stories/abc`, optional query). Throws typed errors;
 * a returned Response is a marked, tag-validated, fully buffered response.
 */
export async function webFetch(
  capture: OwnerCapture,
  canonicalPath: string,
  init: WebFetchInit = {},
): Promise<Response> {
  const fence = capture.fence;
  const method = init.method ?? 'GET';
  const url = admitOrdinary(method, canonicalPath, capture.ref.purpose);
  if (method === 'GET' && init.body != null) throw new TypeError('GET must not carry a body');
  const headers = new Headers(init.headers);
  if (headers.has(WEB_V1_OWNER_HEADER)) {
    throw new TypeError('Owner header is set by the transport only');
  }
  headers.set(WEB_V1_OWNER_HEADER, capture.ref.tag);

  fence.assertCurrent(capture);
  const result = await rawExchange({
    url,
    method,
    headers,
    body: init.body,
    timeoutMs: init.timeoutMs ?? WEB_FETCH_DEFAULT_TIMEOUT_MS,
    signals: init.signal ? [init.signal] : [],
    attachAbort: (abort) => fence.onSuspend(abort),
    onHeaders: () => fence.assertCurrent(capture),
  });

  if (!result.ok) {
    fence.assertCurrent(capture);
    if (result.cause === 'aborted') throw new DOMException('Aborted', 'AbortError');
    fence.suspend();
    throw new WebTransportUnavailable(result.cause);
  }
  fence.assertCurrent(capture);
  const outcome = classify(result.response, capture.ref.tag);
  switch (outcome) {
    case 'success':
    case 'domain': {
      const response = rebuild(result.response);
      fence.assertCurrent(capture);
      return response;
    }
    case 'changed':
      endOwner(fence, 'changed');
      throw new WebOwnerChanged();
    case 'denied':
      endOwner(fence, 'denied');
      throw new WebOwnerDenied();
    case 'unavailable':
      fence.suspend();
      throw new WebTransportUnavailable('unavailable');
    default:
      fence.suspend();
      throw new WebProtocolError();
  }
}

/* ----------------------------- observation (E1) ---------------------------- */

export type RevalidationResult = 'same' | 'denied' | 'unavailable';

/**
 * Observational guarded bootstrap GET with the expected tag. Pure: it never
 * mutates a fence, never installs the response tag and never renews.
 * `denied` covers authoritative denial and owner change.
 */
export async function revalidateOwner(
  ref: OwnerRef,
  signal?: AbortSignal,
  timeoutMs: number = WEB_FETCH_DEFAULT_TIMEOUT_MS,
): Promise<RevalidationResult> {
  const headers = new Headers({ [WEB_V1_OWNER_HEADER]: ref.tag });
  const result = await rawExchange({
    url: `${WEB_V1_PREFIX}${ref.purpose === 'staff' ? '/admin/me' : '/me'}`,
    method: 'GET',
    headers,
    timeoutMs,
    signals: signal ? [signal] : [],
  });
  if (!result.ok) return 'unavailable';
  const outcome = classify(result.response, ref.tag);
  if (outcome === 'success') return 'same';
  if (outcome === 'changed' || outcome === 'denied') return 'denied';
  return 'unavailable';
}

/** Document-local lifecycle flight state. */
type Flight = {
  readonly id: number;
  readonly kind: LifecycleKind;
  readonly fence: OwnerFence;
  readonly originatingActivation: number;
  readonly affected: ReadonlyMap<OwnerFence, number>; // fence -> activation after our suspension
  promise: Promise<OwnerLifecycleResult>;
};

let activeFlight: Flight | null = null;
let flightSequence = 0;

export function isOwnerLifecycleActive(): boolean {
  return activeFlight !== null;
}

/**
 * Explicit observational retry/check for one fence: synchronously suspends,
 * observes with the expected tag, then resumes the same ref only on `same`.
 * Refused (unavailable) while a lifecycle flight runs, after one began during
 * the check, or when cookie effects are uncertain. Never starts renewal.
 */
export async function revalidateAndResume(
  fence: OwnerFence,
  signal?: AbortSignal,
): Promise<RevalidationResult> {
  if (fence.getState() === 'retired') return 'denied';
  if (activeFlight || cookieUncertain.has(fence)) return 'unavailable';
  fence.suspend();
  const epoch = flightSequence;
  const activation = fence.activation;
  const result = await revalidateOwner(fence.ref, signal);
  if (fence.getState() === 'retired') return 'denied';
  if (
    flightSequence !== epoch ||
    activeFlight ||
    cookieUncertain.has(fence) ||
    fence.getState() !== 'suspended' ||
    fence.activation !== activation
  ) {
    return 'unavailable';
  }
  if (result === 'same') {
    return fence.resumeSame(fence.ref.tag) ? 'same' : 'unavailable';
  }
  if (result === 'denied') endOwner(fence, 'denied');
  return result;
}

/* ------------------------------ lifecycle (E1) ----------------------------- */

export type FenceResumeOutcome = 'resumed' | 'retired' | 'suspended';

export type OwnerLifecycleResult =
  | Readonly<{
      kind: 'renewed';
      player: FenceResumeOutcome;
      staff: ReadonlyArray<Readonly<{ fence: OwnerFence; outcome: FenceResumeOutcome }>>;
    }>
  | Readonly<{
      kind: 'transitioned';
      transition: Exclude<LifecycleKind, 'renew'>;
      destination: string;
    }>;

const LIFECYCLE_ROUTES: Readonly<
  Record<LifecycleKind, Readonly<{ path: string; purpose: OwnerRef['purpose'] }>>
> = {
  renew: { path: '/session/refresh', purpose: 'player' },
  'sign-out': { path: '/session/sign-out', purpose: 'player' },
  'staff-enter': { path: '/admin/session/enter', purpose: 'player' },
  'staff-exit': { path: '/admin/session/exit', purpose: 'staff' },
};

const STAFF_TAG = /^v1\.staff\.[0-9a-f]{64}$/;
// eslint-disable-next-line no-control-regex
const SAFE_DESTINATION = /^\/(?!\/)[^\\\u0000-\u001f\u007f]*$/;

function resolveDestination(kind: LifecycleKind, destination: string | undefined): string {
  if (kind === 'renew') return '';
  const value = destination ?? (kind === 'sign-out' ? '/' : undefined);
  if (value === undefined || !SAFE_DESTINATION.test(value)) {
    throw new TypeError('Lifecycle transition requires a safe same-origin destination');
  }
  return value;
}

function isJsonObject(bytes: Uint8Array): boolean {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return !!parsed && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

/**
 * The single document-local cookie-changing permit. Must be called with an
 * admitted active capture; it synchronously suspends affected fences, sends
 * exactly one guarded POST with the original tag, and never replays. A
 * concurrent `renew` for the same fence joins the flight; anything else while
 * a flight runs throws WebLifecycleBusy.
 */
export function runOwnerLifecycle(
  capture: OwnerCapture,
  kind: LifecycleKind,
  destination?: string,
): Promise<OwnerLifecycleResult> {
  const fence = capture.fence;
  if (activeFlight) {
    if (activeFlight.kind === 'renew' && kind === 'renew' && activeFlight.fence === fence) {
      return activeFlight.promise;
    }
    return Promise.reject(new WebLifecycleBusy());
  }
  const route = LIFECYCLE_ROUTES[kind];
  let target = '';
  try {
    if (capture.ref.purpose !== route.purpose) {
      throw new TypeError('Lifecycle kind does not match owner purpose');
    }
    target = resolveDestination(kind, destination);
    fence.assertCurrent(capture);
  } catch (error) {
    return Promise.reject(error);
  }
  const coordinator = coordinators.get(fence);
  if (!coordinator) {
    return Promise.reject(new Error('No owner coordinator registered for lifecycle action'));
  }

  // Affected fences, frozen at begin.
  const mounted = coordinator.mountedFences().filter((f) => f.getState() !== 'retired');
  const staffMounted = mounted.filter((f) => f.ref.purpose === 'staff');
  const wanted = new Set<OwnerFence>([fence]);
  for (const f of staffMounted) wanted.add(f);

  // Synchronous suspension before any await.
  const affected = new Map<OwnerFence, number>();
  for (const f of wanted) {
    f.suspend();
    affected.set(f, f.activation);
  }

  const flight: Flight = {
    id: (flightSequence += 1),
    kind,
    fence,
    originatingActivation: capture.activation,
    affected,
    promise: undefined as unknown as Promise<OwnerLifecycleResult>,
  };
  activeFlight = flight;
  flight.promise = executeFlight(flight, coordinator, route.path, target, capture.ref).finally(
    () => {
      if (activeFlight === flight) activeFlight = null;
      try {
        coordinator.lifecycleHint?.(kind, 'settled');
      } catch {
        // hints are advisory
      }
    },
  );
  try {
    coordinator.lifecycleHint?.(kind, 'start');
  } catch {
    // hints are advisory
  }
  return flight.promise;
}

function permitLive(flight: Flight): boolean {
  return activeFlight === flight && flight.fence.getState() !== 'retired';
}

function markUncertain(flight: Flight): void {
  for (const f of flight.affected.keys()) cookieUncertain.add(f);
}

/** Which affected fences does authoritative base denial retire? */
function retireOnDenial(flight: Flight, reason: OwnerEndReason): void {
  for (const f of flight.affected.keys()) {
    if (flight.kind === 'staff-exit' && f.ref.purpose !== 'staff') continue;
    endOwner(f, reason);
  }
}

async function executeFlight(
  flight: Flight,
  coordinator: OwnerTransportCoordinator,
  path: string,
  destination: string,
  ref: OwnerRef,
): Promise<OwnerLifecycleResult> {
  const result = await rawExchange({
    url: `${WEB_V1_PREFIX}${path}`,
    method: 'POST',
    headers: new Headers({ [WEB_V1_OWNER_HEADER]: ref.tag }),
    timeoutMs: WEB_LIFECYCLE_TIMEOUT_MS,
    signals: [], // own deadline only; unmount/StrictMode never aborts
  });

  if (!result.ok) {
    // Late Set-Cookie may still be possible: stay disabled until rebootstrap.
    markUncertain(flight);
    if (!permitLive(flight)) throw new WebOwnerInactive();
    throw new WebLifecycleFailed(false);
  }
  if (!permitLive(flight)) throw new WebOwnerInactive();

  const raw = result.response;
  const isEnter = flight.kind === 'staff-enter';
  let outcome: Outcome;
  if (isEnter && raw.headers.get(WEB_V1_PROTOCOL_HEADER) === '1' && raw.status >= 200 && raw.status < 300) {
    const owner = ownerHeader(raw.headers);
    // Enter success carries the new staff tag: validated, never adopted or stored.
    outcome = owner.kind === 'one' && STAFF_TAG.test(owner.value) ? 'success' : 'protocol';
  } else {
    outcome = classify(raw, ref.tag);
  }

  if (outcome === 'changed' || outcome === 'denied') {
    retireOnDenial(flight, outcome);
    throw outcome === 'changed' ? new WebOwnerChanged() : new WebOwnerDenied();
  }
  if (outcome !== 'success') {
    // Complete response: cookie effects settled; owners stay suspended, no replay.
    throw new WebLifecycleFailed(true);
  }
  if (flight.kind === 'renew' && !isJsonObject(raw.bytes)) {
    throw new WebLifecycleFailed(true);
  }

  if (flight.kind !== 'renew') {
    for (const f of flight.affected.keys()) {
      if (flight.kind === 'staff-exit' && f.ref.purpose !== 'staff') continue;
      f.retire();
    }
    coordinator.navigate(destination);
    return { kind: 'transitioned', transition: flight.kind, destination };
  }
  return settleRenewal(flight);
}

/** Renew success: fresh expected-tag checks per fence; resume only same refs. */
async function settleRenewal(flight: Flight): Promise<OwnerLifecycleResult> {
  const apply = (f: OwnerFence, check: RevalidationResult): FenceResumeOutcome => {
    if (f.getState() === 'retired') return 'retired';
    if (check === 'denied') {
      endOwner(f, 'denied');
      return 'retired';
    }
    if (
      check === 'same' &&
      permitLive(flight) &&
      f.getState() === 'suspended' &&
      f.activation === flight.affected.get(f) &&
      f.resumeSame(f.ref.tag)
    ) {
      return 'resumed';
    }
    return 'suspended';
  };

  const fences = [...flight.affected.keys()];
  const player = flight.fence;
  const staff = fences.filter((f) => f !== player);
  const checks = new Map<OwnerFence, Promise<RevalidationResult>>();
  for (const f of fences) checks.set(f, revalidateOwner(f.ref));

  const playerCheck = await checks.get(player)!;
  if (!permitLive(flight)) throw new WebOwnerInactive();
  const playerOutcome = apply(player, playerCheck);

  const staffResults: Array<{ fence: OwnerFence; outcome: FenceResumeOutcome }> = [];
  for (const f of staff) {
    const check = await checks.get(f)!;
    if (playerOutcome === 'retired') {
      // Base changed/denied retires both; never resume staff under it.
      if (f.getState() !== 'retired') endOwner(f, 'denied');
      staffResults.push({ fence: f, outcome: 'retired' });
    } else {
      staffResults.push({ fence: f, outcome: apply(f, check) });
    }
  }
  return { kind: 'renewed', player: playerOutcome, staff: staffResults };
}
